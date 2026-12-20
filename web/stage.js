// The native side panel already sits beside the live meeting tab.
export function setupStage(onLayoutChange) {
  const standalone = window.top === window.self;
  document.documentElement.dataset.view = standalone ? 'desk' : 'panel';
  if (!standalone) return () => {};

  const byId = id => document.getElementById(id);
  const stage = byId('share-stage'), video = byId('shared-video');
  const picker = byId('choose-source'), focus = byId('focus-share');
  const sourceStatus = byId('source-status'), insights = byId('insights');
  let stream = null;
  let useExample = true;
  stage.hidden = false;

  function paint() {
    video.hidden = !stream;
    byId('sample-document').hidden = Boolean(stream) || !useExample;
    byId('source-empty').hidden = Boolean(stream) || useExample;
    stage.classList.toggle('capturing', Boolean(stream));
    picker.textContent = stream ? '停止预览' : '选择共享源';
    sourceStatus.textContent = stream ? '本机预览 · ' + stream.getVideoTracks()[0].label
      : useExample ? '当前为示例文档' : '等待选择共享源';
  }
  function stop() {
    const previous = stream;
    stream = null;
    video.srcObject = null;
    previous?.getTracks().forEach(track => track.stop());
    paint();
  }
  picker.onclick = async () => {
    if (stream) { stop(); return; }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      sourceStatus.textContent = '当前浏览器无法预览共享源，请在 Chrome 中打开。';
      return;
    }
    picker.disabled = true;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true, audio: false, selfBrowserSurface: 'exclude'
      });
      const chosen = stream;
      chosen.getVideoTracks()[0].addEventListener('ended', () => {
        if (chosen === stream) stop();
      }, {once:true});
      video.srcObject = chosen;
      paint();
      await video.play();
    } catch (error) {
      stop();
      sourceStatus.textContent = error.name === 'NotAllowedError'
        ? '未选取共享源，可以重新选择。' : '无法显示这个来源，请重新选择。';
    } finally {
      picker.disabled = false;
    }
  };
  focus.onclick = () => {
    insights.hidden = !insights.hidden;
    byId('meeting-desk').classList.toggle('stage-only', insights.hidden);
    focus.textContent = insights.hidden ? '展开点阵' : '收起点阵';
    focus.setAttribute('aria-expanded', String(!insights.hidden));
    if (!insights.hidden) onLayoutChange();
  };
  window.addEventListener('pagehide', stop);
  paint();
  return example => { useExample = example; paint(); };
}
