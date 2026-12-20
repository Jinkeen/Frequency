class SpeechSegmenter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frames = [];
    this.size = 0;
    this.quiet = 0;
    this.voiced = 0;
    this.closed = false;
    this.port.onmessage = ({ data }) => {
      if (data === 'stop') {
        this.flush();
        this.closed = true;
        this.port.postMessage('end');
      }
    };
  }

  flush() {
    if (this.voiced > sampleRate * .08) {
      const pcm = new Float32Array(this.size);
      let offset = 0;
      for (const frame of this.frames) {
        pcm.set(frame, offset);
        offset += frame.length;
      }
      this.port.postMessage({pcm, start: this.startFrame / sampleRate}, [pcm.buffer]);
    }
    this.frames = [];
    this.size = this.quiet = this.voiced = 0;
  }

  process(inputs) {
    if (this.closed) return false;
    const frame = inputs[0]?.[0];
    if (!frame?.length) return true;
    let energy = 0;
    for (const value of frame) energy += value * value;
    const speaking = energy / frame.length > 0.00006;
    if (!this.frames.length) this.startFrame = currentFrame;
    this.frames.push(frame.slice());
    this.size += frame.length;
    if (speaking) {
      this.voiced += frame.length;
      this.quiet = 0;
    } else {
      this.quiet += frame.length;
    }
    if (!this.voiced && this.size > sampleRate * .2) {
      const removed = this.frames.shift().length;
      this.size -= removed;
      this.startFrame += removed;
    } else if (this.voiced) {
      // Keep brief in-word pauses together. A longer phrase may finish at a comma.
      const pause = this.voiced >= sampleRate * .8 ? .78 : 1;
      if (this.quiet >= sampleRate * pause || this.size >= sampleRate * 18) this.flush();
    }
    return true;
  }
}

registerProcessor('speech-segmenter', SpeechSegmenter);
