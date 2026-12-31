// Runs a piece of an effect at two or four times the sample rate. Bending a wave makes overtones, and
// those above half the sample rate fold back as tones that are out of tune. At a higher rate there is
// room for them, and they are filtered out on the way back down.

/** Modified Bessel function, for the Kaiser window. */
const bessel = (x: number) => { let sum = 1, term = 1; for (let k = 1; k < 40; k++) { term *= (x / (2 * k)) ** 2; sum += term; } return sum; };

/**
 * Half-band low-pass of 4k-1 taps. Every second tap is zero except the middle one, so it costs a quarter
 * of an ordinary one. Only the taps that are not zero are kept, without the middle, which is 0.5.
 */
function halfband(k: number, beta: number): Float64Array {
  const middle = 2 * k - 1, taps = new Float64Array(2 * k);
  for (let i = 0; i < taps.length; i++) { const x = 2 * i - middle; taps[i] = (Math.sin((Math.PI * x) / 2) / (Math.PI * x)) * (bessel(beta * Math.sqrt(1 - (x / (middle + 1)) ** 2)) / bessel(beta)); }
  // The two halves must weigh the same, or a constant would come out rippled at the higher rate.
  const sum = taps.reduce((a, b) => a + b, 0);
  return taps.map((t) => (t * 0.5) / sum);
}

/** From one rate to twice that and back. Together they are late by `2k - 1` samples of the lower rate. */
class Stage {
  private taps: Float64Array; private len: number; private half: number;
  private up: Float64Array; private even: Float64Array; private odd: Float64Array;
  constructor(k: number, beta: number, block: number) {
    this.taps = halfband(k, beta); this.len = this.taps.length; this.half = k;
    this.up = new Float64Array(this.len - 1 + block); this.even = new Float64Array(this.len - 1 + block); this.odd = new Float64Array(this.half + block);
  }
  raise(x: Float64Array, y: Float64Array, n: number) {
    const { up, taps, len, half } = this, last = len - 1;
    for (let i = 0; i < n; i++) up[last + i] = x[i];
    for (let i = 0; i < n; i++) {
      let s = 0;
      // The filter is symmetric, so pairs of samples share a tap.
      for (let j = 0, a = i, b = i + last; j < half; j++, a++, b--) s += taps[j] * (up[a] + up[b]);
      y[2 * i] = 2 * s;
      y[2 * i + 1] = up[last + i - half + 1];
    }
    up.copyWithin(0, n, n + last);
  }
  lower(y: Float64Array, x: Float64Array, n: number) {
    const { even, odd, taps, len, half } = this, last = len - 1;
    for (let i = 0; i < n; i++) { even[last + i] = y[2 * i]; odd[half + i] = y[2 * i + 1]; }
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0, a = i, b = i + last; j < half; j++, a++, b--) s += taps[j] * (even[a] + even[b]);
      x[i] = s + 0.5 * odd[i];
    }
    even.copyWithin(0, n, n + last); odd.copyWithin(0, n, n + half);
  }
}

const BLOCK = 128;
/** The first stage must be steep: it separates 20 kHz from what would fold back onto it. */
const STEEP = 28, SHORT = 7;

/** Samples by which sound comes back late. */
export const oversampleLatency = (times: 2 | 4) => 2 * STEEP - 1 + (times === 4 ? SHORT : 0);

/** One channel. `raise` fills `data` with `n * times` samples; work on them there, then `lower` them. */
export class Oversampler {
  readonly data: Float64Array;
  private times: 2 | 4;
  private base = new Float64Array(BLOCK); private mid = new Float64Array(BLOCK * 2);
  private outer = new Stage(STEEP, 8, BLOCK); private inner = new Stage(SHORT, 8, BLOCK * 2);
  private held = 0;
  /** Holds twice the rate back, so that it is as late as four times the rate. */
  private pad: Float64Array | null; private at = 0;
  constructor(times: 2 | 4, lateAs: 2 | 4 = times) { this.times = times; this.data = new Float64Array(BLOCK * times); this.pad = lateAs > times ? new Float64Array(SHORT) : null; }
  raise(x: Float32Array | Float64Array, n: number) {
    const { base, mid, data } = this;
    for (let i = 0; i < n; i++) base[i] = x[i];
    if (this.times === 2) { this.outer.raise(base, data, n); return; }
    this.outer.raise(base, mid, n);
    // The short stage is late by an odd number of samples at twice the rate. One more makes that whole samples.
    const next = mid[2 * n - 1];
    for (let i = 2 * n - 1; i > 0; i--) mid[i] = mid[i - 1];
    mid[0] = this.held; this.held = next;
    this.inner.raise(mid, data, n * 2);
  }
  lower(y: Float32Array | Float64Array, n: number) {
    const { base, mid, data } = this;
    if (this.times === 2) this.outer.lower(data, base, n);
    else { this.inner.lower(data, mid, n * 2); this.outer.lower(mid, base, n); }
    const { pad } = this;
    if (pad) for (let i = 0; i < n; i++) { const v = pad[this.at]; pad[this.at] = base[i]; base[i] = v; this.at = (this.at + 1) % pad.length; }
    for (let i = 0; i < n; i++) y[i] = base[i];
  }
}
