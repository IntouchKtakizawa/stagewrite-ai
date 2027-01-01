import { describe, expect, it, vi } from 'vitest';
import { lower } from '../clips/buffers';
import { readCurve } from '../clips/tune';
import { Biquad } from '../fx/dsp';
import { noise, rmsDb, sing } from '../fx/kernels/testVoices';
import { findBreaths, type Voicing } from './breaths';
import { spectrum, rowOf } from './spectrum';

vi.setConfig({ testTimeout: 60_000 });
const SR = 48000;
/** Noise between two pitches that swells and dies away. */
function air(x: Float32Array, from: number, to: number, level: number, low: number, high: number, seed: number) {
  const a = new Biquad(SR), b = new Biquad(SR), r = noise(seed), n = Math.round((to - from) * SR), y = new Float32Array(n);
  a.set('highpass', low, 0.7); b.set('lowpass', high, 0.7);
  for (let i = 0; i < n; i++) y[i] = b.left(a.left(r())) * Math.sin((Math.PI * i) / n) ** 0.5;
  const g = 10 ** ((level - rmsDb(y)) / 20), at = Math.round(from * SR);
  for (let i = 0; i < n; i++) x[at + i] += y[i] * g;
}
const PHRASES = [[0.5, 1.7], [2.3, 3.4], [4.1, 5.2], [5.9, 7]], BREATHS = [[0.1, 0.42], [1.86, 2.2], [3.7, 4.02], [5.45, 5.8]];
const x = sing(SR, { seconds: 7.5, vowel: 'aFemale', breath: 0.08, hiss: 0.0015, level: 0.5, pitch: (t) => { const k = PHRASES.findIndex(([a, b]) => t >= a && t < b); return k < 0 ? null : 60 + k + 0.3 * Math.sin(2 * Math.PI * 5.5 * t); } });
BREATHS.forEach(([a, b], i) => air(x, a, b, -40 - i * 2, 500, 3800, 11 + i));
// An s at the end of a phrase and one before the next, a t, and a quiet f.
air(x, 1.7, 1.82, -26, 5500, 12000, 21); air(x, 5.24, 5.4, -36, 5500, 12000, 22); air(x, 3.42, 3.45, -30, 2000, 9000, 23);
const c = readCurve([x], SR), voicing: Voicing = { step: c.hop / SR, first: c.points[0].time, voiced: Uint8Array.from(c.points, (p) => (p.voiced ? 1 : 0)) };

describe('breaths', () => {
  const found = findBreaths(x, SR, voicing);
  it('are found between the phrases, and nothing else is', () => {
    console.log(found.map((b) => `${b.start.toFixed(2)} to ${b.end.toFixed(2)}`).join(', '));
    expect(found).toHaveLength(4);
    found.forEach((b, i) => { expect(Math.abs(b.start - BREATHS[i][0])).toBeLessThan(0.05); expect(Math.abs(b.end - BREATHS[i][1])).toBeLessThan(0.05); });
  });
  it('get quieter by what was asked, and the singing stays as it was', () => {
    const y = x.slice();
    lower(y, found.map((b) => ({ ...b, db: -10 })), SR);
    BREATHS.forEach(([a, b]) => expect(Math.abs(rmsDb(y, (a + 0.08) * SR | 0, (b - 0.08) * SR | 0) - rmsDb(x, (a + 0.08) * SR | 0, (b - 0.08) * SR | 0) + 10)).toBeLessThan(0.6));
    for (const [a, b] of PHRASES) for (let i = Math.round(a * SR); i < Math.round(b * SR); i++) if (y[i] !== x[i]) throw new Error(`changed at ${i / SR}`);
  });
  it('are not looked for where nobody sings', () => expect(findBreaths(x, SR, { ...voicing, voiced: new Uint8Array(voicing.voiced.length) })).toEqual([]));
});

it('draws a tone at its pitch and a click at its moment', () => {
  const y = new Float32Array(SR * 2); for (let i = 0; i < y.length; i++) y[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / SR);
  for (const [from, to] of [[0, SR * 2], [SR, SR + 9600]]) {
    const s = spectrum(y, SR, { from, to, columns: 40, rows: 200 }), col = s.cells.subarray(20 * 200, 21 * 200), top = col.indexOf(Math.max(...col));
    expect(Math.abs(top + 0.5 - rowOf(1000, 200))).toBeLessThan(2);
    // 6 dB below full, of a range of 84.
    expect(Math.abs(col[top] - 255 * (1 - 6 / 84))).toBeLessThan(8);
    expect(col[Math.round(rowOf(5000, 200))]).toBeLessThan(120);
  }
  const click = new Float32Array(SR); click[SR / 2] = 1;
  const s = spectrum(click, SR, { from: 0, to: SR, columns: 100, rows: 50 }), sums = Array.from({ length: 100 }, (_, i) => s.cells.subarray(i * 50, (i + 1) * 50).reduce((a, v) => a + v, 0));
  expect(Math.abs(sums.indexOf(Math.max(...sums)) - 50)).toBeLessThanOrEqual(2);
});
