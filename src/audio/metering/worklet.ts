// Runs in the audio thread: reads the finished song and lets nothing out.
import { StepMeter } from './steps';

declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(options?: unknown); }

const BLOCK = 128, NONE = new Float32Array(BLOCK);
/** Every third sample is plenty to draw the stereo picture with, thirty times a second. */
const EVERY = 3, PAIRS = Math.round(sampleRate / 30 / EVERY);

registerProcessor('sw-master-meter', class extends AudioWorkletProcessor {
  private closed = false;
  private meter = new StepMeter(sampleRate, (s) => this.port.postMessage(s));
  private pairs = new Float32Array(PAIRS * 2);
  private n = 0; private skip = 0;
  constructor(options?: unknown) { super(options); this.port.onmessage = () => { this.closed = true; }; }
  process(inputs: Float32Array[][]): boolean {
    const left = inputs[0][0] ?? NONE, right = inputs[0][1] ?? left;
    this.meter.process(left, right);
    for (let i = this.skip; i < left.length; i += EVERY) {
      this.pairs[this.n * 2] = left[i]; this.pairs[this.n * 2 + 1] = right[i];
      if (++this.n === PAIRS) { this.port.postMessage(this.pairs); this.n = 0; }
    }
    this.skip = (this.skip + EVERY - (left.length % EVERY)) % EVERY;
    return !this.closed;
  }
});
