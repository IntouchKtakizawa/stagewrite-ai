import { describe, expect, it } from 'vitest';
import { fitLoop, lengthAfter, resample } from './resample';

const RATE = 48000, cents = (a: number, b = 1) => Math.abs(1200 * Math.log2(a / b));
const sine = (hz: number, n: number, phase = 0.3) => Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / RATE + phase));
/** dB between a tone of `hz` and everything else in `x`, and the level of that tone. */
function clean(x: Float32Array, hz: number, from = 2000, to = x.length - 2000) {
  const w = (2 * Math.PI * hz) / RATE;
  let ss = 0, cc = 0, sc = 0, xs = 0, xc = 0;
  for (let i = from; i < to; i++) { const s = Math.sin(w * i), c = Math.cos(w * i); ss += s * s; cc += c * c; sc += s * c; xs += x[i] * s; xc += x[i] * c; }
  const det = ss * cc - sc * sc, a = (xs * cc - xc * sc) / det, b = (xc * ss - xs * sc) / det;
  let tone = 0, rest = 0;
  for (let i = from; i < to; i++) { const y = a * Math.sin(w * i) + b * Math.cos(w * i); tone += y * y; rest += (x[i] - y) ** 2; }
  return { snr: 10 * Math.log10(tone / rest), level: Math.hypot(a, b) };
}
/** What browsers do. */
const straight = (x: Float32Array, ratio: number) => Float32Array.from({ length: Math.floor((x.length - 2) / ratio) }, (_, m) => { const t = m * ratio, i = Math.floor(t); return x[i] + (x[i + 1] - x[i]) * (t - i); });

describe('moving a recording to another pitch', () => {
  for (const semitones of [-12, -3, -1, 0.07, 1, 2, 7, 12]) for (const hz of [110, 1000, 4000, 8000, 14000]) {
    const ratio = 2 ** (semitones / 12), after = hz * ratio;
    if (after > 17000) continue;
    it(`keeps a tone of ${hz} Hz clean over ${semitones} semitones`, () => {
      const r = clean(resample([sine(hz, 24000)], ratio).channels[0], after);
      expect(r.snr).toBeGreaterThan(80);
      expect(Math.abs(20 * Math.log10(r.level / 0.5))).toBeLessThan(0.1);
    });
  }
  it('is far cleaner than straight lines between samples', () => {
    const ratio = 2 ** (1 / 12), x = sine(8000, 24000);
    expect(clean(straight(x, ratio), 8000 * ratio).snr).toBeLessThan(30);
    expect(clean(resample([x], ratio).channels[0], 8000 * ratio).snr).toBeGreaterThan(80);
  });
  it('leaves out what would fold back when it goes up', () => {
    const y = resample([sine(15000, 24000)], 2).channels[0];
    expect(Math.max(...y.subarray(100, y.length - 100).map(Math.abs))).toBeLessThan(0.5e-4);
  });
  it('keeps the sides apart and a steady level steady', () => {
    const [l, r] = resample([new Float32Array(9000).fill(0.25), sine(500, 9000)], 1.0905).channels;
    expect(l).toHaveLength(r.length);
    for (let i = 100; i < l.length - 100; i++) expect(Math.abs(l[i] - 0.25)).toBeLessThan(1e-6);
    expect(clean(r, 500 * 1.0905, 200, r.length - 200).snr).toBeGreaterThan(80);
  });
  it('begins where the recording begins, and lasts as long as it should', () => {
    for (const ratio of [0.5, 0.94, 1.06, 2]) {
      const click = new Float32Array(1000); click[400] = 1;
      const y = resample([click], ratio).channels[0];
      expect(y).toHaveLength(lengthAfter(1000, ratio));
      expect(Math.abs(y.indexOf(Math.max(...y)) - 400 / ratio)).toBeLessThanOrEqual(1);
    }
  });
  it('copes with nothing, with one sample, and with less than the filter is long', () => {
    expect(resample([new Float32Array(0)], 1.1).channels[0]).toHaveLength(0);
    for (const n of [1, 5]) { const y = resample([new Float32Array(n).fill(1)], 1.1).channels[0]; expect(y).toHaveLength(Math.ceil(n / 1.1)); expect(y.every(Number.isFinite)).toBe(true); }
  });
  it('fades out where it is cut short, and only there', () => {
    const x = [new Float32Array(20000).fill(0.5)], y = resample(x, 1.06, { length: 5000, fade: 960 }).channels[0];
    expect(y).toHaveLength(5000);
    expect(y[4999]).toBe(0);
    expect(y[4000]).toBeCloseTo(0.5, 3);
    expect(resample(x, 1.06, { length: 50000, fade: 960 }).channels[0].at(-40)).toBeCloseTo(0.5, 3);
  });
});

describe('loops', () => {
  it('fit whole samples without moving the pitch by half a cent', () => {
    for (const round of [64, 200.3, 1731, 9600, 48000.7]) for (const ratio of [0.5, 0.97, 1, 1.0595, 2]) {
      const f = fitLoop(round, ratio);
      expect(Number.isInteger(f.length)).toBe(true);
      expect(cents(f.ratio, ratio)).toBeLessThan(0.5);
      expect(f.length * f.ratio).toBeCloseTo(f.rounds * round, 6);
    }
  });
  // A loop of whole periods, once between whole samples and once not.
  for (const [name, hz, periods] of [['whole', 480, 60], ['broken', 441.7, 37]] as const) for (const semitones of [-2, 0, 1, 7]) it(`go round without a seam: ${name}, ${semitones} semitones`, () => {
    const from = 3000.25 - (name === 'whole' ? 0.25 : 0), to = from + (periods * RATE) / hz, x = sine(hz, Math.ceil(to) + 700), ratio = 2 ** (semitones / 12);
    // What is behind the loop must not be heard in it.
    x.fill(0.9, Math.ceil(to));
    const { channels: [y], loop } = resample([x], ratio, { loop: [from, to], length: 100 });
    const [a, b] = loop!, heard = new Float32Array(40000);
    for (let i = 0; i < heard.length; i++) heard[i] = y[i < b ? i : a + ((i - a) % (b - a))];
    expect(y.length).toBeGreaterThan(b);
    expect(y[b]).toBeCloseTo(y[a], 4);
    expect(clean(heard, hz * fitLoop(to - from, ratio).ratio).snr).toBeGreaterThan(75);
  });
});
