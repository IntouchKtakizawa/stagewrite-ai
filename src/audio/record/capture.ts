// Runs in the audio thread. Hands over what comes in, stamped with the audio clock, so that a recording
// can be placed to the sample however busy the page is.
interface Scope { registerProcessor(name: string, ctor: unknown): void; currentFrame: number }
declare const AudioWorkletProcessor: { new (): { port: MessagePort } };
const scope = globalThis as unknown as Scope;

const BLOCK = 2048;
export interface CaptureBlock { frame: number; channels: Float32Array[]; peak: number; keep: boolean }

class Capture extends AudioWorkletProcessor {
  private buf: Float32Array[] = [];
  private at = 0;
  private frame = 0;
  /** The frame after the last one heard. */
  private next = 0;
  private keep = false;
  private peak = 0;
  private open = true;
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<'keep' | 'flush' | 'close'>) => {
      if (e.data === 'keep') { this.send(); this.keep = true; }
      else if (e.data === 'flush') { this.send(); this.keep = false; this.port.postMessage('flushed'); }
      else this.open = false;
    };
  }
  private send() {
    if (this.at) {
      const channels = this.keep ? this.buf.map((b) => b.slice(0, this.at)) : [];
      this.port.postMessage({ frame: this.frame, channels, peak: this.peak, keep: this.keep } satisfies CaptureBlock, channels.map((c) => c.buffer));
    }
    this.at = 0; this.peak = 0;
  }
  process([input]: Float32Array[][]): boolean {
    if (!input?.length) return this.open;
    if (this.buf.length !== input.length) { this.send(); this.buf = input.map(() => new Float32Array(BLOCK)); }
    // Chrome sometimes gives the number of the block before once more, and then jumps by two. Taken at its word,
    // that would lay one block over another and leave a hole after it.
    const n = input[0].length, now = Math.max(scope.currentFrame, this.next);
    this.next = now + n;
    if (!this.at) this.frame = now;
    for (let c = 0; c < input.length; c++) {
      const x = input[c];
      this.buf[c].set(x, this.at);
      for (let i = 0; i < n; i++) { const a = Math.abs(x[i]); if (a > this.peak) this.peak = a; }
    }
    this.at += n;
    if (this.at >= BLOCK) this.send();
    return this.open;
  }
}
scope.registerProcessor('sw-capture', Capture);
