import {groupDiscussion,createPinchTracker,rehearsalFrames,catchUp,briefLine} from './tree.js';
import {drawMatrix,timestamp,topicColor} from './matrix.js';
import {startLocalCapture} from './capture.js';
import {setupStage} from './stage.js';

const $=id=>document.getElementById(id);
const sampleAgenda=['预约入口','取消预约通知','改期后旧链接'];
const events=[];
let agenda=[], nextAgenda=[], historyId=null, phase='preview', stopAudio=null, clockOrigin=0;
let camera=null,cameraStarting=false,sequence=0,timers=[],engine='',lastId=null;
let statusMessage='',noticeUntil=0;
const showSampleMaterial=setupStage(render);

function status(message) {
  statusMessage=message;
  if(performance.now()>=noticeUntil) $('status').textContent=message;
}
function temporary(message) {
  noticeUntil=performance.now()+1700;$('status').textContent=message;
  setTimeout(()=>{if(performance.now()>=noticeUntil) $('status').textContent=statusMessage;},1750);
}
function recordCue(at,simulated=false) {
  if(!['listening','sample'].includes(phase)) return;
  events.push({kind:'topic',at:Math.max(0,at-clockOrigin)});
  temporary(simulated?'示例捏合 · 提示新问题':'已收到新问题提示');
  render();
}
function selectPoint(id) {
  historyId=id;render();
  $('review').scrollIntoView({block:'nearest'});
}
function spokenTitle(point) {
  if(!point) return '';
  if(point.title.length<=6 && point.text.length>point.title.length+6) {
    const clauses=point.text.split(/[，,。！？!?]/).filter(Boolean);
    if(clauses.length>1) return clauses.slice(-2).join('，');
  }
  return point.title;
}
function renderCatchUp(model) {
  const {earlier,context,returning}=catchUp(model);
  $('current-summary').textContent=briefLine(model.latest);
  $('context').hidden=!context || Boolean(historyId);
  $('context-label').textContent=returning?'上次提到':'上一句';
  $('context-line').textContent=briefLine(context);
  $('review').hidden=!historyId;
  $('recent').hidden=Boolean(historyId) || !earlier.length;
  const list=$('recent-list');
  // Reuse the list across consecutive utterances so a reader keeps their place.
  const key=JSON.stringify(earlier.map(p=>[p.id,p.topicId,p.topicTitle]));
  if(list.dataset.key===key) return;
  const colors=new Map(model.topics.map(t=>[t.id,topicColor(t.index)]));
  const previousTop=list.scrollTop;
  const items=earlier.map(point=>{
    const entry=document.createElement('li'),heading=document.createElement('h3');
    const label=document.createElement('span'),when=document.createElement('time');
    entry.style.setProperty('--ink',colors.get(point.topicId));
    label.textContent=point.topicTitle;when.textContent=timestamp(point.at);
    heading.append(label,when);
    const line=document.createElement('p');
    line.textContent=briefLine(point);
    entry.append(heading,line);
    return entry;
  });
  list.replaceChildren(...items);list.dataset.key=key;
  list.scrollTop=previousTop;
  $('recent-more').textContent=items.length>2?'共 '+items.length+' 项，向下滚动查看':'';
}
function render() {
  const model=groupDiscussion(events,agenda);
  const selected=model.points.find(p=>p.id===historyId) ?? model.latest;
  $('meta').textContent=model.points.length?model.topics.length+' 个议题 · '+model.points.length+' 段发言':'';
  $('current-title').textContent=model.current?.title ?? '等待第一个问题';
  $('current-label').textContent=phase==='ended'?'最后讨论的议题':'当前议题';
  renderCatchUp(model);
  $('live-time').textContent=model.latest?timestamp(model.latest.at):'';
  $('cue-status').hidden=!(model.pending && ['sample','listening','finishing'].includes(phase));
  $('cue-status').textContent='已提示新问题，等待对应发言';
  $('focus-label').textContent=historyId?'正在回看 · '+selected.topicTitle:'最新发言';
  $('when').textContent=selected?timestamp(selected.at):'';
  $('title').textContent=spokenTitle(selected) || '等待发言';
  const plain=value=>value.replace(/[\p{P}\s]/gu,'');
  const sameWords=selected && plain($('title').textContent)===plain(selected.text);
  $('title').hidden=Boolean(sameWords);
  $('quote').classList.toggle('standalone',Boolean(sameWords));
  $('quote').textContent=selected?.text ?? '';$('quote').hidden=!selected;
  $('follow').hidden=!historyId;$('engine').textContent=engine;
  drawMatrix(model,selected,selectPoint,!historyId && phase!=='preview' && lastId!==model.latest?.id);
  lastId=model.latest?.id;
}
function controls() {
  const busy=['starting','finishing'].includes(phase),running=['listening','sample'].includes(phase);
  $('listen').textContent=busy?'请稍候':running?'结束听讲':'开始听讲';
  $('listen').disabled=busy;$('sample').disabled=busy||running;
  $('agenda').hidden=busy||running;
}
function clearTimers() {timers.forEach(clearTimeout);timers=[];}
async function start(example) {
  const priorPhase=phase;phase='starting';controls();$('agenda').open=false;
  let failure='';
  try {
    const health=await (await fetch('/api/status')).json();
    if(!health.speech) throw Error('本地转写正在准备，请稍后重试');
    const cues=example?await (await fetch('cues.json')).json():[];
    stopAudio=await startLocalCapture({
      example,onStatus:status,onError:message=>{failure=message;status(message);},
      onStart(started) {
        clockOrigin=started;events.length=0;historyId=null;lastId=null;engine='';
        showSampleMaterial(example);
        agenda=example?sampleAgenda:[...nextAgenda];
        phase=example?'sample':'listening';noticeUntil=0;
        $('mode').textContent=example?'走查试讲 · 实时生成':'正在听讲';
        status(example?'正在播放走查录音':'正在听讲');controls();render();
        if(!camera) for(const cue of cues) {
          const tracker=createPinchTracker();
          for(const frame of rehearsalFrames()) {
            const ms=cue.at+frame.offset;
            timers.push(setTimeout(()=>{
              if(camera || phase!=='sample') return;
              if(tracker(frame.hand,started+ms,1).action) recordCue(started+ms,true);
            },ms));
          }
        }
      },
      async onText(text,at,end) {
        const model=groupDiscussion(events,agenda);
        const previous=[model.current?.title,model.latest?.title].filter(Boolean).join('，');
        const response=await fetch('/api/concept',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({text,previous}),signal:AbortSignal.timeout(80000)});
        if(!response.ok) throw Error('本机要点整理失败');
        const result=await response.json();
        if(!result.title) return;
        events.push({kind:'point',id:'n'+(++sequence),at:Math.max(0,at-clockOrigin),end:Math.max(0,end-clockOrigin),text,...result});
        engine=result.engine==='qwen'?'本机 Qwen':'原文摘录';render();
      },
      onEnd(){
        clearTimers();stopAudio=null;phase='ended';$('mode').textContent='本次讨论';controls();render();
        status(failure || (events.some(e=>e.kind==='point')?'讨论已结束，点选发言可以回看':'未识别到完整发言'));
      }
    });
  } catch(error) {
    phase=priorPhase;controls();
    status(error.name==='NotAllowedError'?'麦克风权限未开启，可播放试讲':error.message);
  }
}
$('listen').onclick=()=>{
  if(!stopAudio){void start(false);return;}
  phase='finishing';controls();clearTimers();stopAudio();
};
$('sample').onclick=()=>void start(true);
$('follow').onclick=()=>{historyId=null;lastId=null;render();$('recent-list').scrollTop=0;$('insights').scrollTop=0;};
$('save-agenda').onclick=()=>{
  nextAgenda=[...new Set($('agenda-input').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))];
  $('agenda').open=false;status(nextAgenda.length?'下次听讲将使用 '+nextAgenda.length+' 个议题':'下次听讲将自动识别议题');
};
window.addEventListener('resize',render);
function closeCamera() {
  if(!camera) return;
  cancelAnimationFrame(camera.frame); camera.stream.getTracks().forEach(t=>t.stop());
  camera.model.close(); camera=null;
  $('camera').querySelector('video').srcObject=null;
  $('camera').hidden=true; $('gesture').textContent='开启手势'; $('gesture').setAttribute('aria-pressed','false');
}
$('gesture').onclick=async()=>{
  if(camera){closeCamera();return;}
  if(cameraStarting) return;
  cameraStarting=true; $('gesture').disabled=true; $('camera').hidden=false;
  $('camera-status').textContent='正在开启摄像头';
  let stream, model;
  try {
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false});
    const {HandLandmarker}=await import('./hand/vision_bundle.mjs');
    const asset=name=>new URL('./hand/'+name,import.meta.url).href;
    model=await HandLandmarker.createFromOptions({wasmLoaderPath:asset('vision_wasm_internal.js'),wasmBinaryPath:asset('vision_wasm_internal.wasm')},{
      baseOptions:{modelAssetPath:asset('hand_landmarker.task'),delegate:'CPU'},runningMode:'VIDEO',numHands:1,
      minHandDetectionConfidence:.65,minHandPresenceConfidence:.65,minTrackingConfidence:.6});
    const video=$('camera').querySelector('video'); video.srcObject=stream; await video.play();
    const tracker=createPinchTracker(); camera={stream,model,frame:0}; let lastTime=-1,lastFrame=0;
    $('gesture').textContent='关闭手势'; $('gesture').setAttribute('aria-pressed','true');
    stream.getVideoTracks()[0].onended=()=>{closeCamera();temporary('摄像头已断开');};
    function tick(now) {
      if(!camera) return;
      if(video.readyState>=2 && video.currentTime!==lastTime && now-lastFrame>=60) {
        lastTime=video.currentTime; lastFrame=now;
        const hand=model.detectForVideo(video,now).landmarks[0];
        const result=tracker(hand,now,video.videoWidth/video.videoHeight);
        if(result.action) recordCue(now);
        $('camera-status').textContent=result.action?'已识别新问题手势':
          result.pending?'原位松开，提示新问题':hand?'已看到手 · 肩前捏合':'等待手进入画面';
      }
      camera.frame=requestAnimationFrame(tick);
    }
    camera.frame=requestAnimationFrame(tick);
  } catch(error) {
    stream?.getTracks().forEach(t=>t.stop()); model?.close();
    $('camera-status').textContent=error.name==='NotAllowedError'?'摄像头权限未开启':'摄像头不可用，可播放试讲体验示例手势';
  } finally {cameraStarting=false; $('gesture').disabled=false;}
};


try {
  const preview=await (await fetch('preview.json')).json();
  if(phase==='preview') {
    agenda=sampleAgenda;
    events.push(...preview);render();status('点选发言，查看当时的原话');
  }
} catch {render();status('可播放试讲，或直接开始听讲');}
