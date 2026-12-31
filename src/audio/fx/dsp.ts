// Building blocks the effects share. Everything keeps its own state and allocates only when created.

export const dbToGain = (db: number) => 10 ** (db / 20);
export const gainToDb = (g: number) => (g > 1e-7 ? 20 * Math.log10(g) : -140);
/** Share of the way to go per sample so that about 63% is covered in `seconds`. */
export const glide = (seconds: number, sampleRate: number) => (seconds > 0 ? 1 - Math.exp(-1 / (seconds * sampleRate)) : 1);
/** Keeps values too small to hear from slowing the processor down. */
export const flush = (x: number) => (x > -1e-20 && x < 1e-20 ? 0 : x);

/** A number that moves to its target over a few milliseconds instead of jumping, which would click. */
export class Smooth {
  value = NaN;
  private rate: number;
  constructor(sampleRate: number, seconds = 0.01) { this.rate = glide(seconds, sampleRate); }
  next(target: number): number { this.value = Number.isNaN(this.value) || Math.abs(target - this.value) < 1e-7 ? target : this.value + (target - this.value) * this.rate; return this.value; }
}

/** Samples between new filter coefficients while something moves. */
export const CHUNK = 32;
/** A setting of a filter on its way to a new value, asked for once every CHUNK samples. Frequencies travel in equal steps of pitch. */
export class Knob {
  private s: Smooth; private log: boolean; private target = NaN; private there = false;
  constructor(sampleRate: number, log = false, seconds = 0.03) { this.s = new Smooth(sampleRate / CHUNK, seconds); this.log = log; }
  next(target: number): number {
    if (this.there && target === this.target) return target;
    this.target = target;
    const to = this.log ? Math.log(target) : target, v = this.s.next(to);
    this.there = v === to;
    return this.there ? target : this.log ? Math.exp(v) : v;
  }
  /** Start at the next value instead of moving to it. */
  jump() { this.s.value = NaN; this.there = false; }
}

export type FilterKind = 'lowpass' | 'highpass' | 'bandpass' | 'notch' | 'peak' | 'lowshelf' | 'highshelf' | 'allpass';

/** The usual second-order filter (Audio EQ Cookbook by R. Bristow-Johnson), one for each side. */
export class Biquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0;
  private l1 = 0; private l2 = 0; private r1 = 0; private r2 = 0;
  private kind = ''; private f = 0; private q = 0; private g = 0;
  private sampleRate: number;
  constructor(sampleRate: number) { this.sampleRate = sampleRate; }

  /** Cheap when nothing has changed, so it can be called for every block. */
  set(kind: FilterKind, hz: number, q = Math.SQRT1_2, db = 0) {
    if (kind === this.kind && hz === this.f && q === this.q && db === this.g) return;
    this.kind = kind; this.f = hz; this.q = q; this.g = db;
    const w = 2 * Math.PI * Math.min(0.49, Math.max(1e-5, hz / this.sampleRate)), c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (db / 40), s = 2 * Math.sqrt(A) * al;
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    switch (kind) {
      case 'lowpass': b0 = b2 = (1 - c) / 2; b1 = 1 - c; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'highpass': b0 = b2 = (1 + c) / 2; b1 = -1 - c; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'bandpass': b0 = al; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'notch': b0 = b2 = 1; b1 = a1 = -2 * c; a0 = 1 + al; a2 = 1 - al; break;
      case 'allpass': b0 = a2 = 1 - al; b1 = a1 = -2 * c; b2 = a0 = 1 + al; break;
      case 'peak': b0 = 1 + al * A; b1 = a1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; break;
      case 'lowshelf': b0 = A * (A + 1 - (A - 1) * c + s); b1 = 2 * A * (A - 1 - (A + 1) * c); b2 = A * (A + 1 - (A - 1) * c - s); a0 = A + 1 + (A - 1) * c + s; a1 = -2 * (A - 1 + (A + 1) * c); a2 = A + 1 + (A - 1) * c - s; break;
      case 'highshelf': b0 = A * (A + 1 + (A - 1) * c + s); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - s); a0 = A + 1 - (A - 1) * c + s; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - s; break;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }

  left(x: number): number { const y = this.b0 * x + this.l1; this.l1 = flush(this.b1 * x - this.a1 * y + this.l2); this.l2 = flush(this.b2 * x - this.a2 * y); return y; }
  right(x: number): number { const y = this.b0 * x + this.r1; this.r1 = flush(this.b1 * x - this.a1 * y + this.r2); this.r2 = flush(this.b2 * x - this.a2 * y); return y; }
  reset() { this.l1 = this.l2 = this.r1 = this.r2 = 0; }

  /** Gain at a frequency in dB, for drawing the curve. */
  response(hz: number): number {
    const w = (2 * Math.PI * hz) / this.sampleRate, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    const nr = this.b0 + this.b1 * c1 + this.b2 * c2, ni = this.b1 * s1 + this.b2 * s2, dr = 1 + this.a1 * c1 + this.a2 * c2, di = this.a1 * s1 + this.a2 * s2;
    return 10 * Math.log10(Math.max(1e-14, (nr * nr + ni * ni) / (dr * dr + di * di)));
  }
}

/** A delay line that can be read between samples. */
export class DelayLine {
  private buf: Float32Array; private at = 0; private mask: number;
  constructor(maxSamples: number) { const size = 2 ** Math.ceil(Math.log2(Math.max(8, maxSamples + 4))); this.buf = new Float32Array(size); this.mask = size - 1; }
  write(x: number) { this.at = (this.at + 1) & this.mask; this.buf[this.at] = flush(x); }
  /** `delay` 0 is the sample written last. */
  read(delay: number): number { const i = Math.floor(delay), f = delay - i, a = this.buf[(this.at - i) & this.mask], b = this.buf[(this.at - i - 1) & this.mask]; return a + (b - a) * f; }
  /** Like `read`, along a curve through four samples. Moving delays sound dull without it. `delay` is at least 1. */
  curve(delay: number): number {
    const i = Math.floor(delay), f = delay - i, { buf, mask } = this, k = this.at - i;
    const a = buf[(k + 1) & mask], b = buf[k & mask], c = buf[(k - 1) & mask], d = buf[(k - 2) & mask], s = (c - a) / 2, t = b - c, v = s + t, w = v + t + (d - b) / 2;
    return (((w * f - v - w) * f + s) * f) + b;
  }
  tap(delay: number): number { return this.buf[(this.at - delay) & this.mask]; }
  clear() { this.buf.fill(0); }
}

/** Goes round and round, 0..1. Both sides read the same one at different places, so they stay together. */
export class Phase {
  value = 0;
  private sampleRate: number;
  constructor(sampleRate: number, start = 0) { this.sampleRate = sampleRate; this.value = start; }
  /** Moves on and gives where it was. */
  next(hz: number, samples = 1): number { const v = this.value; this.value += (hz * samples) / this.sampleRate; this.value -= Math.floor(this.value); return v; }
}
export const sine = (phase: number) => Math.sin(2 * Math.PI * phase);

/** Hiss that is the same every time, so an export can be repeated exactly. */
export class Noise {
  private seed: number;
  constructor(seed: number) { this.seed = seed | 1; }
  /** 0..1 */
  next(): number { this.seed ^= this.seed << 13; this.seed ^= this.seed >>> 17; this.seed ^= this.seed << 5; return (this.seed >>> 0) / 4294967296; }
}

/** Splits both sides at a frequency, 24 dB an octave (Linkwitz-Riley). Low and high together are as loud as before at every frequency, only turned in phase, just as an allpass filter with a Q of 0.707 turns it. */
export class Crossover {
  lowL = 0; lowR = 0; highL = 0; highR = 0;
  private lp: Biquad[]; private hp: Biquad[];
  constructor(sampleRate: number) { this.lp = [new Biquad(sampleRate), new Biquad(sampleRate)]; this.hp = [new Biquad(sampleRate), new Biquad(sampleRate)]; }
  set(hz: number) { for (const f of this.lp) f.set('lowpass', hz); for (const f of this.hp) f.set('highpass', hz); }
  split(l: number, r: number) {
    this.lowL = this.lp[1].left(this.lp[0].left(l)); this.lowR = this.lp[1].right(this.lp[0].right(r));
    this.highL = this.hp[1].left(this.hp[0].left(l)); this.highR = this.hp[1].right(this.hp[0].right(r));
  }
}
