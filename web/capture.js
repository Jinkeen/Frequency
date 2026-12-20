function wavFile(samples) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const write = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, 'RIFF');
  view.setUint32(4, bytes.byteLength - 8, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  }
  return bytes;
}

export async function startLocalCapture({ example, onText, onStatus, onError, onEnd, onStart }) {
  const context = new AudioContext({ sampleRate: 16000 });
  let stream, source, node;
  let pending = 0;
  let queue = Promise.resolve();
  let stopping = false;
  let failed = false;
  let audioOrigin = 0;
  const releaseMic = () => stream?.getTracks().forEach((track) => track.stop());
  function stop() {
    if (stopping) return;
    stopping = true;
    releaseMic();
    if (example) {
      source.onended = null;
      try { source.stop(); } catch {}
    }
    source.disconnect();
    node.port.postMessage('stop');
    onStatus('正在处理最后一段');
  }
  try {
    await context.resume();
    await context.audioWorklet.addModule('segmenter.js');
    if (example) {
      const response = await fetch('example.wav');
      if (!response.ok) throw new Error('示例录音读取失败');
      source = context.createBufferSource();
      source.buffer = await context.decodeAudioData(await response.arrayBuffer());
      source.connect(context.destination);
      source.onended = stop;
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
      source = context.createMediaStreamSource(stream);
      stream.getAudioTracks()[0].onended = stop;
    }
    node = new AudioWorkletNode(context, 'speech-segmenter', { channelCount: 1, channelCountMode: 'explicit' });
    source.connect(node);
    node.connect(context.destination);
    function fail(message) {
      if (failed) return;
      failed = true;
      stop();
      onError(message);
    }
    node.port.onmessage = ({ data }) => {
      if (data === 'end') {
        node.disconnect();
        void context.close();
        queue.finally(() => onEnd(failed));
        return;
      }
      if (failed) return;
      if (++pending > 5) {
        fail('本机转写速度跟不上讲话，听讲已暂停。');
        return;
      }
      onStatus('正在本机转写');
      queue = queue.then(async () => {
        if (failed) return;
        const response = await fetch('/api/transcribe', {
          method: 'POST', headers: { 'Content-Type': 'audio/wav' },
          body: wavFile(data.pcm), signal: AbortSignal.timeout(90000)
        });
        if (!response.ok) throw new Error('本机语音服务未能处理这一段。');
        const result = await response.json();
        for (const unit of result.units) {
          const at = audioOrigin + (data.start + unit.start) * 1000;
          // Punctuation timestamps can extend into silence. Trim that tail before attaching a pinch.
          const firstSample = Math.max(0, Math.floor(unit.start * 16000));
          let lastSample = Math.min(data.pcm.length, Math.ceil((unit.end + .08) * 16000));
          while (lastSample - firstSample > 160) {
            let energy = 0;
            for (let i = lastSample - 160; i < lastSample; i++) energy += data.pcm[i] ** 2;
            if (energy / 160 > .00006) break;
            lastSample -= 160;
          }
          const end = audioOrigin + (data.start + lastSample / 16000) * 1000;
          await onText(unit.text, at, Math.max(at, end));
        }
      }).catch((error) => fail(error.message)).finally(() => {
        pending--;
        if (!pending && !stopping) onStatus(example ? '正在播放录音' : '正在听讲');
      });
    };
    audioOrigin = performance.now() - context.currentTime * 1000;
    onStart(performance.now());
    if (example) source.start();
    return stop;
  } catch (error) {
    releaseMic();
    await context.close();
    throw error;
  }
}
