import { describe, expect, it, vi } from 'vitest';
import { dB, finite, hiss, levelAt, make, peak, rms, run, SR, step, tone } from '../testing';
import { shifterFx } from './shifter';
import { idleControls, sing, VOWELS } from './testVoices';

vi.setConfig({ testTimeout: 120_000 });
const LATE = shifterFx.latency!(SR);
const up = (hz: number, st: number) => hz * 2 ** (st / 12);
/** The notes of a chord, each with four overtones. */
const chord = (notes: readonly number[], seconds: number) => make(seconds, (t) => notes.reduce((s, hz) => { for (let k = 1; k <= 4; k++) s += (0.1 / k) * Math.sin(2 * Math.PI * hz * k * t + k); return s; }, 0));
const TRIAD = [261.63, 329.63, 392];

describe('moving the pitch', () => {
  it('is an exact copy, as late as it says, when there is nothing to do', () => {
    for (const sr of [44100, 48000, 96000]) {
      const x = hiss(0.6, 0.3, 5, sr), y = hiss(0.6, 0.2, 6, sr), late = shifterFx.latency!(sr), o = run(shifterFx, {}, x, y, sr);
      for (const [a, b] of [[o.l, x], [o.r, y]]) expect(dB(peak(a.subarray(late).map((v, i) => v - b[i])))).toBeLessThan(-120);
      expect(peak(o.l.subarray(0, late - 1))).toBeLessThan(1e-6);
    }
  });

  it('puts one tone where it belongs, to a cent, at the same level, and little beside it', () => {
    const report: string[] = [];
    for (const hz of [110, 440, 1234.5]) for (const st of [-24, -12, -7, -0.5, 1, 7, 12, 24]) {
      const x = tone(hz, 0.3, 2), p = { pitch: Math.trunc(st), cents: (st % 1) * 100 }, y = run(shifterFx, p, x).l, want = up(hz, st);
      let best = 0, cents = 0;
      for (let c = -30; c <= 30; c++) { const l = levelAt(y, want * 2 ** (c / 1200), 0.5, 1.9); if (l > best) { best = l; cents = c; } }
      // All that is not the tone.
      let re = 0, im = 0; const i0 = SR / 2, n = Math.round(SR * 1.4); for (let i = 0; i < n; i++) { const w = 2 * Math.PI * want * (i / SR); re += y[i0 + i] * Math.cos(w); im += y[i0 + i] * Math.sin(w); }
      let rest = 0; for (let i = 0; i < n; i++) { const w = 2 * Math.PI * want * (i / SR); rest += (y[i0 + i] - (2 / n) * (re * Math.cos(w) + im * Math.sin(w))) ** 2; }
      const level = dB(best / 0.3), dirt = dB(Math.sqrt(rest / n) / (best / Math.SQRT2));
      report.push(`${hz} ${st}: ${cents} ct ${level.toFixed(2)} dB rest ${dirt.toFixed(0)}`);
      expect(Math.abs(cents), report.at(-1)).toBeLessThanOrEqual(1);
      expect(Math.abs(level), report.at(-1)).toBeLessThan(0.5); expect(dirt, report.at(-1)).toBeLessThan(-35);
    }
    console.log(report.join('\n'));
  });

  it('moves every note of a chord, and leaves nothing of the old one', () => {
    const report: string[] = [], x = chord(TRIAD, 2);
    for (const st of [-12, -5, 3, 7, 12]) {
      const y = run(shifterFx, { pitch: st, keep: 0 }, x).l;
      const is = TRIAD.map((hz) => dB(levelAt(y, up(hz, st), 0.5, 1.9) / levelAt(x, hz, 0.5, 1.9)));
      // Halfway between two notes there is nothing in a clean chord.
      const between = dB(levelAt(y, up(Math.sqrt(TRIAD[0] * TRIAD[1]), st), 0.5, 1.9) / levelAt(y, up(TRIAD[0], st), 0.5, 1.9));
      report.push(`${st}: ${is.map((v) => v.toFixed(1)).join(' ')} between ${between.toFixed(0)}`);
      for (const v of is) expect(Math.abs(v), report.at(-1)).toBeLessThan(1.5);
      expect(between, report.at(-1)).toBeLessThan(-30);
    }
    console.log(report.join('\n'));
  });

  it('keeps the image: what was on one side stays there', () => {
    const y = run(shifterFx, { pitch: 5, keep: 0 }, tone(300, 0.3, 1.5), tone(500, 0.3, 1.5)), at = (z: Float32Array, hz: number) => dB(levelAt(z, up(hz, 5), 0.5, 1.4));
    expect(at(y.l, 300) - at(y.r, 300)).toBeGreaterThan(30); expect(at(y.r, 500) - at(y.l, 500)).toBeGreaterThan(30);
  });

  it('keeps an attack at its moment', () => {
    // A decaying chord that starts in silence, and again while the last one still sounds.
    const x = make(1.6, (t) => [0.4, 1].reduce((s, a) => s + (t < a ? 0 : Math.exp(-(t - a) * 6) * 0.15 * (Math.sin(2 * Math.PI * 220 * (t - a)) + Math.sin(2 * Math.PI * 660 * (t - a)) + Math.sin(2 * Math.PI * 1760 * (t - a)))), 0)), report: string[] = [];
    for (const st of [-12, -5, 5, 12]) {
      const y = run(shifterFx, { pitch: st, keep: 0 }, x).l.subarray(LATE), rise = (z: Float32Array, a: number) => { const top = Math.max(...Array.from({ length: 30 }, (_, i) => rms(z, a + i * 0.002, a + i * 0.002 + 0.006))); for (let t = a - 0.08; ; t += 0.001) if (rms(z, t, t + 0.006) > top / 2) return t + 0.003 - a; };
      const early = dB(rms(y, 0.3, 0.38) / rms(y, 0.4, 0.44));
      report.push(`${st}: half way up at ${(rise(y, 0.4) * 1000).toFixed(0)} ms, in the sound itself ${(rise(x, 0.4) * 1000).toFixed(0)}; 20 to 100 ms before ${early.toFixed(0)} dB`);
      expect(Math.abs(rise(y, 0.4) - rise(x, 0.4)), report.at(-1)).toBeLessThan(0.012); expect(early, report.at(-1)).toBeLessThan(-20);
    }
    console.log(report.join('\n'));
  });
});

describe('formants', () => {
  /** Where the strength of a vowel lies, from its harmonics, in hertz. */
  const centre = (x: Float32Array, f0: number, from: number, to: number) => { let s = 0, w = 0; for (let k = Math.ceil(from / f0); k * f0 < to; k++) { const l = levelAt(x, k * f0, 0.6, 1.8) ** 2; s += l * k * f0; w += l; } return s / w; };
  const note = 45, f0 = up(440, note - 69);
  // An "ee": its second and third formants stand alone between 2 and 3.5 kHz.
  const x = sing(SR, { seconds: 2, vowel: 'iMale', pitch: () => note, level: 0.3 });
  it('stay while the pitch moves, go with it when told, and move alone', () => {
    const own = centre(x, f0, 1700, 3200), report = [`own ${own.toFixed(0)}, second formant ${VOWELS.iMale[1][0]}`];
    for (const st of [-5, 5, 7]) { const c = centre(run(shifterFx, { pitch: st }, x).l, up(f0, st), 1700, 3200); report.push(`pitch ${st} kept ${c.toFixed(0)}`); expect(Math.abs(c / own - 1), report.at(-1)).toBeLessThan(0.05); }
    for (const st of [-5, 5]) { const c = centre(run(shifterFx, { pitch: st, keep: 0 }, x).l, up(f0, st), up(1700, st), up(3200, st)); report.push(`pitch ${st} moving ${c.toFixed(0)}`); expect(Math.abs(c / up(own, st) - 1), report.at(-1)).toBeLessThan(0.05); }
    for (const st of [-4, 4]) {
      const y = run(shifterFx, { formants: st }, x).l, c = centre(y, f0, up(1700, st), up(3200, st)); report.push(`formants ${st}: ${c.toFixed(0)}`);
      expect(Math.abs(c / up(own, st) - 1), report.at(-1)).toBeLessThan(0.07);
      // The note is the same.
      expect(levelAt(y, f0 * 2, 0.6, 1.8)).toBeGreaterThan(10 * levelAt(y, f0 * 2.5, 0.6, 1.8));
    }
    console.log(report.join('\n'));
  });
});

it('stays within bounds and finite with every control at its end, and at every rate', () => {
  const report: string[] = [];
  for (const sr of [44100, 96000]) for (const pitch of [-24, 24]) for (const formants of [-12, 12]) for (const keep of [0, 100]) {
    const x = hiss(0.6, 0.9, 3, sr), o = run(shifterFx, { pitch, formants, keep, cents: Math.sign(pitch) * 100 }, x, x, sr);
    report.push(peak(o.l, 0, Infinity, sr).toFixed(1));
    expect(finite(o.l)).toBe(true); expect(peak(o.l, 0, Infinity, sr)).toBeLessThan(12);
  }
  console.log('peaks of loud noise at the extremes', report.join(' '));
});
it('does not click while the pitch is turned', () => {
  const x = chord([110, 165], 2), y = run(shifterFx, (b) => ({ pitch: b < 200 ? 0 : b < 400 ? Math.round((b - 200) / 20) : 0, keep: 0 }), x).l;
  expect(step(y, 0.2, 2)).toBeLessThan(step(run(shifterFx, { pitch: 10, keep: 0 }, x).l, 0.3, 1.9) * 1.5);
});
it('has no control that does nothing', () => {
  expect(idleControls(shifterFx, SR, sing(SR, { seconds: 0.6, pitch: () => 50, level: 0.3 }), { keep: { pitch: 5 }, mix: { pitch: 5 } })).toEqual([]);
});
