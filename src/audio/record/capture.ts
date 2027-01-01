// Runs in the audio thread. Hands over what comes in, stamped with the audio clock, so that a recording
// can be placed to the sample however busy the page is.
interface Scope { registerProcessor(name: string, ctor: unknown): void; currentFrame: number }
declare const AudioWorkletProcessor: { new (): { port: MessagePort } };
const scope = globalThis as unknown as Scope;

const BLOCK = 2048;
export interface CaptureBlock {
  frame: number;
  /** Every channel the device delivers, or none while nothing is kept. */
  channels: Float32Array[];
  /** Loudest sample of each channel, before any gain. */
  peaks: number[];
  /** All channels carry the very same sound, as when one microphone is given out twice. */
  same: boolean;
  keep: boolean;
}
export type CaptureOrder = 'keep' | 'flush' | 'close' | 'remember' | 'forget';

class Capture extends AudioWorkletProcessor {
  private buf: Float32Array[] = [];
  private at = 0;
  private frame = 0;
  /** The frame after the last one heard. */
  private next = 0;
  private keep = false;
  /** Hand the sound over although nobody records, for keeping what was just played. */
  private remember = false;
  private peaks: number[] = [];
  private same = true;
  private open = true;
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<CaptureOrder>) => {
      if (e.data === 'keep') { this.send(); this.keep = true; }
      else if (e.data === 'flush') { this.send(); this.keep = false; this.port.postMessage('flushed'); }
      else if (e.data === 'remember' || e.data === 'forget') this.remember = e.data === 'remember';
      else this.open = false;
    };
  }
  private send() {
    if (this.at) {
      const channels = this.keep || this.remember ? this.buf.map((b) => b.slice(0, this.at)) : [];
      this.port.postMessage({ frame: this.frame, channels, peaks: this.peaks, same: this.same && this.buf.length > 1 && this.peaks[0] > 0, keep: this.keep } satisfies CaptureBlock, channels.map((c) => c.buffer));
    }
    this.at = 0; this.peaks = this.buf.map(() => 0); this.same = true;
  }
  process([input]: Float32Array[][]): boolean {
    if (!input?.length) return this.open;
    if (this.buf.length !== input.length) { this.send(); this.buf = input.map(() => new Float32Array(BLOCK)); this.peaks = input.map(() => 0); }
    // Chrome sometimes gives the number of the block before once more, and then jumps by two. Taken at its word,
    // that would lay one block over another and leave a hole after it.
    const n = input[0].length, now = Math.max(scope.currentFrame, this.next);
    this.next = now + n;
    if (!this.at) this.frame = now;
    for (let c = 0; c < input.length; c++) {
      const x = input[c];
      this.buf[c].set(x, this.at);
      let top = this.peaks[c];
      for (let i = 0; i < n; i++) { const a = Math.abs(x[i]); if (a > top) top = a; if (x[i] !== input[0][i]) this.same = false; }
      this.peaks[c] = top;
    }
    this.at += n;
    if (this.at >= BLOCK) this.send();
    return this.open;
  }
}
scope.registerProcessor('sw-capture', Capture);
