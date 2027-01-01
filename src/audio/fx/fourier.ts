// For effects that take a sound apart into its frequencies.

/** Fourier transform in place, for one size. Tables are made once and nothing is allocated afterwards. */
export class Fourier {
  private cos: Float64Array; private sin: Float64Array; private swap: Uint32Array; private size: number;
  constructor(size: number) {
    this.size = size;
    this.cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size));
    this.sin = Float64Array.from({ length: size / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / size));
    const bits = Math.log2(size);
    this.swap = Uint32Array.from({ length: size }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); return r; });
  }
  /** `way` -1 goes to frequencies, 1 back, without dividing by the size. */
  run(re: Float64Array, im: Float64Array, way: 1 | -1) {
    const { size, cos, sin, swap } = this;
    for (let i = 0; i < size; i++) { const j = swap[i]; if (j > i) { const a = re[i], b = im[i]; re[i] = re[j]; im[i] = im[j]; re[j] = a; im[j] = b; } }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let k = 0; k < half; k++) {
        const c = cos[k * step], s = way * sin[k * step];
        for (let i = k; i < size; i += 2 * half) { const j = i + half, a = re[j] * c - im[j] * s, b = re[j] * s + im[j] * c; re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b; }
      }
    }
  }
}
