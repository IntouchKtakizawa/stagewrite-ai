// A filter that speaks: three resonances where a voice has them, moving from vowel to vowel.
// Plain arithmetic, so tests run it on arrays.

/**
 * The first three resonances of a voice in Hz, as measured on men by Peterson and Barney (1952),
 * for the vowels of father, bed, see, law and boot, and how loud each one is against the first.
 */
const TABLE = [
  { hz: [730, 1090, 2440], level: [1, 0.6, 0.12] },
  { hz: [530, 1840, 2480], level: [1, 0.32, 0.2] },
  { hz: [270, 2290, 3010], level: [1, 0.25, 0.2] },
  { hz: [570, 840, 2410], level: [1, 0.5, 0.06] },
  { hz: [300, 870, 2240], level: [1, 0.3, 0.04] },
];
/** The resonances are worked out anew every so many samples. */
const STEP = 16;
/** Narrow bands let little through; this brings a full sound back to about where it was. */
const MAKEUP = 2.6;

export class VowelFilter {
  private low = new Float64Array(6);
  private band = new Float64Array(6);
  private g = new Float64Array(3);
  private a1 = new Float64Array(3);
  private level = new Float64Array(3);
  private k = 0;
  private readonly rate: number;
  constructor(rate: number) { this.rate = rate; }

  private tune(vowel: number, size: number, edge: number) {
    const at = Math.min(4, Math.max(0, vowel)), i = Math.min(3, Math.floor(at)), x = at - i, a = TABLE[i], b = TABLE[i + 1];
    this.k = 1 / (4 + edge * 16);
    for (let f = 0; f < 3; f++) {
      // Between two vowels the pitch of a resonance moves in equal steps to the ear. A longer throat is deeper.
      const hz = Math.min(this.rate * 0.45, (a.hz[f] * (b.hz[f] / a.hz[f]) ** x) / size), g = Math.tan((Math.PI * hz) / this.rate);
      this.g[f] = g;
      this.a1[f] = 1 / (1 + g * (g + this.k));
      this.level[f] = (a.level[f] + (b.level[f] - a.level[f]) * x) * MAKEUP;
    }
  }

  /** From sample `from` up to `to`. The values are given for every sample: vowel 0..4, the rest as parts of one. */
  process(input: readonly Float32Array[], output: readonly Float32Array[], from: number, to: number, vowel: Float32Array, size: Float32Array, edge: Float32Array, mix: Float32Array) {
    for (let start = from; start < to; start += STEP) {
      const end = Math.min(to, start + STEP);
      this.tune(vowel[start], size[start] / 100, edge[start] / 100);
      for (let c = 0; c < output.length && c < 2; c++) {
        const x = input[Math.min(c, input.length - 1)], y = output[c];
        for (let n = start; n < end; n++) {
          const dry = x ? x[n] : 0, wet = mix[n] / 100;
          let sum = 0;
          for (let f = 0; f < 3; f++) {
            const s = f * 2 + c, g = this.g[f], v3 = dry - this.low[s], v1 = this.a1[f] * (this.band[s] + g * v3), v2 = this.low[s] + g * v1;
            this.band[s] = 2 * v1 - this.band[s]; this.low[s] = 2 * v2 - this.low[s];
            sum += v1 * this.k * this.level[f];
          }
          y[n] = dry + (sum - dry) * wet;
        }
      }
    }
  }
}
