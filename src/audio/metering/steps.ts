// Loudness, true peak and correlation while the song plays. The audio thread adds up tenths of a second
// (`StepMeter`), and the page works the readings out of them (`LoudnessRun`), with the same filters and
// gates that measure a finished song.
import { gated, kWeighting, loudnessRange, PeakReader, STEP_SECONDS, toLufs } from '../fx/loudness';

/** What a tenth of a second of sound comes down to. */
export interface Step {
  /** Mean square after the loudness filters, both sides added. */
  power: number;
  /** Highest point of the wave, also between the samples. */
  peak: number;
  /** Mean square of each side as it is, and of one side times the other. */
  ll: number; rr: number; lr: number;
}

export class StepMeter {
  private readonly size: number;
  private readonly filters: ReturnType<typeof kWeighting>;
  private readonly peaks = [new PeakReader(), new PeakReader()];
  private filled = 0; private power = 0; private ll = 0; private rr = 0; private lr = 0; private top = 0;
  private readonly done: (s: Step) => void;

  constructor(sampleRate: number, done: (s: Step) => void) { this.size = Math.round(STEP_SECONDS * sampleRate); this.filters = kWeighting(sampleRate); this.done = done; }

  process(left: Float32Array, right: Float32Array) {
    const [shelf, cut] = this.filters;
    this.top = this.peaks[1].read(right, this.peaks[0].read(left, this.top));
    for (let i = 0; i < left.length; i++) {
      const l = left[i], r = right[i], a = cut.left(shelf.left(l)), b = cut.right(shelf.right(r));
      this.power += a * a + b * b; this.ll += l * l; this.rr += r * r; this.lr += l * r;
      if (++this.filled < this.size) continue;
      const n = this.size;
      this.done({ power: this.power / n, peak: this.top, ll: this.ll / n, rr: this.rr / n, lr: this.lr / n });
      this.filled = this.power = this.ll = this.rr = this.lr = this.top = 0;
    }
  }
}

export interface Reading {
  /** The last 400 ms, the last three seconds, and everything since the start, in LUFS. -Infinity until there is enough. */
  momentary: number; shortTerm: number; integrated: number;
  /** Highest of each since the start. */
  momentaryMax: number; shortTermMax: number;
  /** Distance between the quiet and the loud passages, in LU. */
  range: number;
  /** Highest since the start, in dB below full scale. */
  truePeak: number;
  /** 1 when both sides are the same, 0 when they have nothing in common, -1 when they cancel in mono. Null in silence. */
  correlation: number | null;
  lowest: number | null;
}

/** A list of numbers that grows without being copied for every one. */
class Growing {
  private data = new Float64Array(1024);
  private n = 0;
  add(v: number) { if (this.n === this.data.length) { const d = new Float64Array(this.n * 2); d.set(this.data); this.data = d; } this.data[this.n++] = v; }
  get all() { return this.data.subarray(0, this.n); }
}

const MOMENT = 4, SHORT = 30;
/** -70 LUFS, under which the standard leaves everything out. */
const SILENCE = 10 ** ((-70 + 0.691) / 10);

export class LoudnessRun {
  private steps: Step[] = [];
  private moments = new Growing(); private shorts = new Growing();
  private momentMax = 0; private shortMax = 0; private top = 0;
  private lowest: number | null = null;

  add(s: Step) {
    this.steps.push(s);
    if (this.steps.length > SHORT) this.steps.shift();
    this.top = Math.max(this.top, s.peak);
    const m = this.over(MOMENT), t = this.over(SHORT), c = this.correlation();
    this.momentMax = Math.max(this.momentMax, m); this.shortMax = Math.max(this.shortMax, t);
    // Silence is left out of both anyway, so a page that stays open does not fill up with it.
    if (m > SILENCE) this.moments.add(m);
    if (t > SILENCE) this.shorts.add(t);
    if (c !== null) this.lowest = Math.min(this.lowest ?? 1, c);
  }
  /** Mean power of the last steps, or 0 until there are that many. */
  private over(n: number) { const { steps } = this; if (steps.length < n) return 0; let sum = 0; for (let i = steps.length - n; i < steps.length; i++) sum += steps[i].power; return sum / n; }
  private correlation(): number | null {
    let ll = 0, rr = 0, lr = 0;
    for (const s of this.steps.slice(-MOMENT)) { ll += s.ll; rr += s.rr; lr += s.lr; }
    if (this.steps.length < MOMENT || ll + rr < MOMENT * SILENCE) return null;
    // Sound on one side only has nothing to be compared with.
    return ll && rr ? Math.max(-1, Math.min(1, lr / Math.sqrt(ll * rr))) : 0;
  }
  read(): Reading {
    return {
      momentary: toLufs(this.over(MOMENT)), shortTerm: toLufs(this.over(SHORT)), integrated: gated(this.moments.all),
      momentaryMax: toLufs(this.momentMax), shortTermMax: toLufs(this.shortMax), range: loudnessRange(this.shorts.all),
      truePeak: this.top > 0 ? 20 * Math.log10(this.top) : -Infinity, correlation: this.correlation(), lowest: this.lowest,
    };
  }
}
