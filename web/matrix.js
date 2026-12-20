const palette=['#307c70','#94702e','#7862a0','#477ba5','#a25a66','#518348'];
export function topicColor(index) {return palette[index%palette.length];}
export function timestamp(ms) {
  const seconds=Math.max(0,Math.floor(ms/1000));
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
function element(tag,className,label) {
  const el=document.createElement(tag);el.className=className;
  if(label!==undefined) el.textContent=label;
  return el;
}
export function drawMatrix(model, selected, onSelect, followNew) {
  const scroller=document.getElementById('scroll'), matrix=document.getElementById('matrix');
  const oldTop=scroller.scrollTop, oldLeft=scroller.scrollLeft;
  const priorFocus=matrix.contains(document.activeElement)?document.activeElement.dataset.key:null;
  const frag=document.createDocumentFragment();
  const axis=element('div','matrix-row axis'),head=element('div','axis-head','议题 ／ 分:秒');
  axis.append(head);frag.append(axis);
  // Measure the sticky label at the actual panel width. The canvas grows in fixed time blocks.
  const marker=document.createElement('div');marker.style.width='var(--label-width)';
  marker.style.position='absolute';marker.style.visibility='hidden';scroller.append(marker);
  const labelWidth=marker.getBoundingClientRect().width;marker.remove();
  const pad=16, visible=Math.max(125,scroller.clientWidth-labelWidth), compact=scroller.clientWidth<500;
  const tickMs=compact?15000:10000, blockMs=60000;
  const duration=Math.max(blockMs,Math.ceil((model.latest?.end || model.latest?.at || 0)/blockMs)*blockMs);
  const pixelsPerMs=Math.max(visible-2*pad,compact?150:280)/blockMs;
  const width=Math.max(visible,duration*pixelsPerMs+2*pad);
  matrix.style.setProperty('--plot-width',width+'px');
  matrix.style.setProperty('--tick-width',tickMs*pixelsPerMs+'px');
  matrix.style.setProperty('--pad',pad+'px');
  const scale=element('div','scale');axis.append(scale);
  for(let ms=0;ms<=duration;ms+=tickMs) {
    const tick=element('span','',timestamp(ms));
    tick.style.left=(pad+ms*pixelsPerMs)+'px';scale.append(tick);
  }
  let focusedDot, latestDot;
  for(const topic of model.topics) {
    const row=element('div','matrix-row');
    row.style.setProperty('--ink',topicColor(topic.index));
    const button=element('button','row-head'+(topic===model.current?' active':''));
    button.dataset.key=topic.id;button.title=topic.title;button.setAttribute('aria-label','查看议题 '+topic.title);
    button.append(element('i',''),element('span','',topic.title));
    button.onclick=()=>onSelect(topic.points.at(-1).id);
    const track=element('div','track'),lanes=[],dots=[];
    for(const point of topic.points) {
      const x=pad+point.at*pixelsPerMs;
      let lane=lanes.findIndex(last=>x-last>=26);
      if(lane<0) lane=lanes.length;
      lanes[lane]=x;
      const dot=element('button','dot'+(point.signaled?' signaled':''));
      dot.dataset.key=dot.dataset.id=point.id;dot.dataset.topic=topic.id;
      dot.dataset.at=point.at;dot.dataset.end=point.end;
      dot.title=timestamp(point.at)+' · '+point.title+(point.signaled?' · 讲者提示新问题':'');
      dot.setAttribute('aria-label',dot.title);dot.setAttribute('aria-pressed',String(selected?.id===point.id));
      dot.style.left=x+'px';dot.onclick=()=>onSelect(point.id);dots.push([dot,lane]);
      if(point.id===model.latest?.id) latestDot=dot;
    }
    const height=Math.max(compact?47:65,lanes.length*27+12);track.style.height=height+'px';
    for(const [dot,lane] of dots) {
      dot.style.top=(height/2+(lane-(lanes.length-1)/2)*27)+'px';track.append(dot);
    }
    row.append(button,track);frag.append(row);
  }
  matrix.replaceChildren(frag);
  document.getElementById('empty').hidden=Boolean(model.points.length);
  if(priorFocus) focusedDot=Array.from(matrix.querySelectorAll('[data-key]')).find(el=>el.dataset.key===priorFocus);
  focusedDot?.focus({preventScroll:true});
  scroller.scrollTop=oldTop;scroller.scrollLeft=oldLeft;
  if(followNew && latestDot) {
    const sr=scroller.getBoundingClientRect(),r=latestDot.getBoundingClientRect();
    if(r.right>sr.right-3) scroller.scrollLeft+=r.right-sr.right+12;
    if(r.left<sr.left+labelWidth) scroller.scrollLeft-=sr.left+labelWidth-r.left+12;
    if(r.bottom>sr.bottom-4) scroller.scrollTop+=r.bottom-sr.bottom+8;
    if(r.top<sr.top+32) scroller.scrollTop-=sr.top+32-r.top+8;
  }
}
