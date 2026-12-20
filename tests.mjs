import assert from 'node:assert/strict';
import {groupDiscussion,createPinchTracker,rehearsalFrames,catchUp,briefLine} from './web/tree.js';
const point=(id,at,end,title,relation='detail')=>({kind:'point',id,at,end,title,text:title,relation});
const cue=at=>({kind:'topic',at});
const points=[point('a',100,280,'预约入口为什么难找？','main'),point('b',320,510,'先读访问记录'),
  point('c',620,820,'取消预约通知'),point('d',980,1190,'改期后旧链接'),
  point('e',1400,1550,'回到预约入口，先核对位置')];
const agenda=['预约入口','取消预约通知','改期后旧链接'];
const result=groupDiscussion([cue(900),points[4],cue(700),points[0],points[1],points[3],cue(710),points[2]],agenda);
assert.deepEqual(result.topics.map(t=>t.title),agenda);
assert.deepEqual(result.points.map(p=>[p.id,p.signaled]),[['a',false],['b',false],['c',true],['d',true],['e',false]]);
assert.equal(result.latest.topicTitle,'预约入口');
assert.deepEqual(catchUp(groupDiscussion([])).earlier,[]);
assert.equal(catchUp(groupDiscussion([points[0]])).context,null);
const firstTopic=catchUp(groupDiscussion(points.slice(0,2),agenda));
assert.equal(firstTopic.context.id,'a');
assert.equal(firstTopic.returning,false);
assert.equal(catchUp(result).returning,true);
assert.equal(catchUp(result).context.id,'b');
assert.deepEqual(catchUp(result).earlier.map(p=>p.id),['d','c']);
assert.equal(briefLine(undefined),'');
const proposal={title:'把按钮放在首页',text:'我们刚才讨论了好几轮，有人提出明天就把按钮放在首页，但这只是建议，大家还没决定。'};
assert.equal(briefLine(proposal),proposal.text);
const more=groupDiscussion([...points,point('f',1700,1810,'明天核对按钮位置')],agenda);
assert.equal(catchUp(more).context.id,'e');
assert.equal(catchUp(more).returning,false);
assert.equal(catchUp(more).earlier.length,2);
assert.equal(groupDiscussion([cue(100)],[]).topics.length,0);
assert.equal(groupDiscussion([...points,cue(2000)],agenda).pending,true);
const noAgenda=groupDiscussion([points[0],points[1],cue(600),points[2]]);
assert.equal(noAgenda.topics.length,2);
assert.equal(noAgenda.current.title,'取消预约通知');
assert.equal(groupDiscussion([points[0],point('next',500,600,'下一个问题，旧链接怎么处理？')]).topics.length,2);
function signal(travel=0,drop=false,returnToStart=false){
  const tracker=createPinchTracker(),actions=[];
  const frames=rehearsalFrames();
  for(let i=0;i<frames.length;i++){
    const {offset,hand}=frames[i];
    for(const p of hand) p.y+=i>=3 && !(returnToStart && i===5)?travel:0;
    const result=tracker(drop && i===3?null:hand,1000+offset,1);
    if(result.action)actions.push(result.action);
  }
  return actions;
}
assert.deepEqual(signal(),['topic']);
assert.deepEqual(signal(.1),[]);assert.deepEqual(signal(-.1),[]);
assert.deepEqual(signal(.1,false,true),[]);assert.deepEqual(signal(0,true),[]);
console.log('Topic grouping, repeat visits, time alignment, stationary pinch and cancellation passed.');
