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
  tap(delay: number): number { return this.buf[(this.at - delay) & this.mask]; }
  clear() { this.buf.fill(0); }
}
