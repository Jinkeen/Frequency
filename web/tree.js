const switchTopic = /^(?:(?:我们|现在|好|那么|下面|接下来)[，,、\s]*)*(?:第[一二三四五六七八九十\d]+个?问题|另一个问题|换个问题|再看一个问题|下一个(?:议题|问题)|回到|再说说)/;
const revisit = /(?:回到|回过头|刚才提到的|再谈)/;
function clean(value) {
  return value.toLowerCase().replace(switchTopic, '').replace(/我们|一个|这个|那个|讨论|问题|为什么|怎么|如何|接下来/g,'').replace(/[^\p{L}\p{N}]/gu,'');
}
function grams(text) {
  const value = clean(text), result = new Set();
  for (let i=1; i<value.length; i++) result.add(value.slice(i-1,i+1));
  return result;
}
function confidence(label, text, words) {
  const term = clean(label);
  if (term.length >= 2 && clean(text).includes(term)) return 1;
  const target = grams(label);
  let hits = 0;
  for (const g of target) if (words.has(g)) hits++;
  return hits >= 2 ? hits / target.size : 0;
}
function issueTitle(point) {
  const spoken = point.text.replace(switchTopic,'').replace(/^[，,：:\s]+/,'').trim();
  const question = spoken.match(/^(.{2,30}?)[?？]/u);
  const title = question ? question[1] : point.title.replace(switchTopic,'').replace(/^[，,：:\s]+/,'').trim();
  return title || point.title;
}

// Join by the acoustic interval. A cue in silence belongs to the next utterance.
// A delayed transcript can therefore claim a cue that arrived earlier in the UI.
export function groupDiscussion(events, agenda = []) {
  const points = events.filter(e=>e.kind==='point').sort((a,b)=>a.at-b.at);
  const cues = events.filter(e=>e.kind==='topic').sort((a,b)=>a.at-b.at);
  const topics = [], items = [], rows = new Map();
  const labels = agenda.map((title,i)=>({id:'agenda-'+i,title}));
  let current = null, cueIndex = 0;
  for (const point of points) {
    const end = Math.max(point.at,point.end ?? point.at);
    const before = cueIndex;
    while (cueIndex<cues.length && cues[cueIndex].at<=end) cueIndex++;
    const signaled = cueIndex>before;
    const text = point.title+' '+point.text, words=grams(text);
    const candidates = [...labels,...topics.filter(t=>!t.id.startsWith('agenda-'))];
    const ranked = candidates.map(t=>({topic:t,score:confidence(t.title,text,words)})).sort((a,b)=>b.score-a.score);
    const best = ranked[0], decisive = best && best.score >= .65 && best.score-(ranked[1]?.score ?? 0)>=.12;
    const explicit = switchTopic.test(point.text);
    const question = /[？?]\s*$/.test(point.text);
    const isReturn = revisit.test(point.text) && best?.score>=.48 && best.score-(ranked[1]?.score ?? 0)>=.15;
    const newSubject = point.relation==='main' && !decisive && (question ||
      (!labels.length && point.engine==='qwen' && current?.points.length>=2 &&
       confidence(current.points.at(-1).title,text,words)<.18));
    let target=current;
    if (isReturn || (decisive && (best.topic.id.startsWith('agenda-') || (!signaled && !explicit)))) {
      target=best.topic;
    } else if (!current || signaled || explicit || newSubject) {
      target={id:'issue-'+point.id,title:issueTitle(point)};
    }
    if (!rows.has(target.id)) {
      const row={id:target.id,title:target.title,index:topics.length,points:[]};
      rows.set(row.id,row);topics.push(row);
    }
    current=rows.get(target.id);
    const item={...point,topicId:current.id,topicTitle:current.title,signaled};
    current.points.push(item);items.push(item);
  }
  return {topics,points:items,current,latest:items.at(-1),pending:cueIndex<cues.length};
}

// The point timestamps, not the arrival order of recognition results, set the order.
export function catchUp({topics,points,current,latest}) {
  const earlier=topics.filter(t=>t!==current).map(t=>t.points.at(-1)).sort((a,b)=>b.at-a.at);
  const prior=current?.points.at(-2);
  const returning=Boolean(prior && prior!==points.at(-2));
  const context=prior && prior.text!==latest.text ? prior : null;
  return {earlier,context,returning};
}

export function briefLine(point) {
  if(!point) return '';
  const text=point.text.trim(), title=point.title.trim();
  if(text.length<=34 || title.length<6 || title===point.topicTitle) return text;
  // Avoid turning tentative or negative speech into a positive conclusion.
  const qualifiers=text.match(/暂时|暂未|可能|建议|考虑|试试|还没|尚未|是否|能否|不|未|没|[?？]/g) ?? [];
  return qualifiers.every(word=>title.includes(word)) ? title : text;
}

export function createPinchTracker() {
  let hold=null, previous=0, armed=false, openSince=null;
  function reset() {hold=null;armed=false;openSince=null;}
  return (hand,now,aspect=4/3)=>{
    if (!hand || now-previous>280) reset();
    previous=now;
    if (!hand || hand.length!==21) return {};
    const distance=(i,j)=>Math.hypot((hand[i].x-hand[j].x)*aspect,hand[i].y-hand[j].y);
    const width=distance(5,17), gap=distance(4,8)/width;
    const x=(hand[5].x+hand[17].x)/2, y=(hand[5].y+hand[17].y)/2;
    if (width<.045 || x<.06 || x>.94 || y<.1 || y>.93) {reset();return {};}
    if (!armed) {
      if (gap>.52) { openSince??=now; if(now-openSince>=100) armed=true; }
      else openSince=null;
      return {};
    }
    if (!hold && gap<.30 && y>=.2 && y<=.82 && Math.abs(x-.5)>.07) hold={x,y,width,at:now};
    if (!hold) return {};
    const travel=Math.hypot((x-hold.x)*aspect,y-hold.y)/hold.width;
    if (travel>.45 || now-hold.at>=3000) {reset();return {};}
    if (gap<.52) return {pending:true};
    const action=now-hold.at>=160?'topic':null;
    reset();return {action};
  };
}

export function rehearsalFrames() {
  return [[-480,.8],[-350,.8],[-280,.16],[-170,.16],[-65,.16],[0,.8]].map(([offset,gap])=>{
    const hand=Array.from({length:21},()=>({x:.72,y:.50}));
    hand[5].x-=.05;hand[17].x+=.05;hand[8].x+=.1*gap;
    return {offset,hand};
  });
}
