// PCM16 AudioWorklet: downsample the AudioContext's native sample rate to
// a target rate (default 24kHz), convert Float32 mono to PCM16 little-endian,
// and post short chunks (default 40ms) to the main thread as transferable
// ArrayBuffers. Small frames keep end-to-end latency low without flooding
// the WebSocket (40ms @ 24kHz = 960 samples ≈ 1.9KB raw, ~2.6KB base64).
//
// Kept tiny and allocation-light: one resample buffer, one output buffer,
// no per-sample closures. Served as a static asset and loaded via
// audioContext.audioWorklet.addModule("/pcm16-worklet.js").

class PCM16Worklet extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetRate = opts.targetRate || 24000;
    this.inputRate = sampleRate;
    this.ratio = this.inputRate / this.targetRate;
    this.frameMs = opts.frameMs || 40;
    this.frameSize = Math.floor((this.targetRate * this.frameMs) / 1000);
    this.buffer = new Int16Array(this.frameSize);
    this.bufferFill = 0;
    this.resamplePos = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const ch = input[0];
    if (!ch) return true;

    // Linear-interpolation downsample. Good enough for speech; Whisper/gpt-4o
    // are robust to the mild aliasing compared to proper sinc resampling.
    let pos = this.resamplePos;
    const ratio = this.ratio;
    while (pos < ch.length) {
      const i0 = Math.floor(pos);
      const i1 = Math.min(i0 + 1, ch.length - 1);
      const frac = pos - i0;
      const sample = ch[i0] * (1 - frac) + ch[i1] * frac;
      // Clamp and convert to 16-bit PCM.
      const s = Math.max(-1, Math.min(1, sample));
      this.buffer[this.bufferFill++] = s < 0 ? s * 0x8000 : s * 0x7fff;

      if (this.bufferFill >= this.frameSize) {
        const out = new Int16Array(this.buffer);
        this.port.postMessage(out.buffer, [out.buffer]);
        this.bufferFill = 0;
      }
      pos += ratio;
    }
    // Carry the fractional "debt" into the next render quantum.
    this.resamplePos = pos - ch.length;
    return true;
  }
}

registerProcessor("pcm16-worklet", PCM16Worklet);
