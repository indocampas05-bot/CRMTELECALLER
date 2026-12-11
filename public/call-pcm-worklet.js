
// Two mono input buses: headset mic (left), selected Windows playback (right).
class CallPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Int16Array(4096);
    this.pos = 0;
    this.stopped = false;
    this.paused = false;
    this.muted = false;
    this.port.onmessage = e => {
      if (e.data?.control) { this.paused=!!e.data.paused; this.muted=!!e.data.muted; return; }
      if (e.data === 'stop') {
        this.stopped = true;
        this.flush();
        this.port.postMessage({done:true});
      }
    };
  }
  flush() {
    if (!this.pos) return;
    const data = this.buf.slice(0,this.pos);
    this.port.postMessage({pcm:data}, [data.buffer]);
    this.pos = 0;
  }
  process(inputs, outputs) {
    if (this.stopped) return false;
    if (this.paused) return true;
    const mic=inputs[0]?.[0], remote=inputs[1]?.[0];
    const count=outputs[0]?.[0]?.length || 128;
    const quantize = v => Math.round(Math.max(-1, Math.min(1, v || 0)) * 32767);
    for (let i=0;i<count;i++) {
      this.buf[this.pos++]=quantize(this.muted ? 0 : mic?.[i]);
      this.buf[this.pos++]=quantize(remote?.[i]);
      if (this.pos===this.buf.length) this.flush();
    }
    return true; // output remains silent
  }
}
registerProcessor('call-pcm', CallPcmProcessor);
