import { describe, expect, it, vi } from 'vitest';
import { dB, finite, hiss, levelAt, make, peak, rms, run, SR, tone } from '../testing';
import { fillParams, type Params } from '../types';
import { idleControls, midiHz, sing } from './testVoices';
import { vocoderFx } from './vocoder';

vi.setConfig({ testTimeout: 120_000 });
const voice = (o: Partial<Parameters<typeof sing>[1]> = {}) => sing(SR, { seconds: 1.5, vowel: 'aMale', pitch: () => 45, level: 0.3, ...o });
/** Through the vocoder with another channel as the carrier. */
const keyed = (params: Params, x: Float32Array, key: Float32Array, keyR = key) => {
  const k = vocoderFx.create(SR), p = fillParams(vocoderFx.params, params), l = new Float32Array(x.length), r = new Float32Array(x.length);
  for (let i = 0; i + 128 <= x.length; i += 128) k.process(x.subarray(i, i + 128), x.subarray(i, i + 128), l.subarray(i, i + 128), r.subarray(i, i + 128), 128, p, key.subarray(i, i + 128), keyR.subarray(i, i + 128));
  return { l, r };
};
/** Strength of a stretch of the spectrum, in dB, from every few hertz. */
const between = (x: Float32Array, from: number, to: number, by = 5) => { let s = 0; for (let hz = Math.ceil(from / by) * by; hz < to; hz += by) s += levelAt(x, hz, 0.5, 1.4) ** 2; return 10 * Math.log10(s + 1e-20); };
const plain = { noise: 0, detune: 0, sibilance: 0, wave: 0 };

describe('the built-in synthesiser', () => {
  it('plays the note it is told, whatever is sung', () => {
    const y = run(vocoderFx, { ...plain, play: 1, key: 9, octave: 3 }, voice({ pitch: () => 51.5 })).l, f = midiHz(57);
    for (const k of [1, 2, 3]) expect(dB(levelAt(y, k * f, 0.5, 1.4) / levelAt(y, k * midiHz(51.5), 0.5, 1.4))).toBeGreaterThan(25);
  });
  it('takes the nearest choice where a line stands between two', () => {
    const at = (play: number, bands: number) => run(vocoderFx, { ...plain, play, bands, key: 9, octave: 3 }, voice()).l;
    expect(at(3.4, 1.6)).toEqual(at(3, 2));
    expect(peak(at(3.5, 1.5))).toBeGreaterThan(0.01);
  });
  it('plays every note of a chord', () => {
    const y = run(vocoderFx, { ...plain, play: 6, key: 9, octave: 3 }, voice()).l;
    // Third overtones of the four notes, where the vowel is strong, against a place between them.
    for (const st of [0, 3, 7, 10]) expect(dB(levelAt(y, 4 * midiHz(57 + st), 0.5, 1.4) / levelAt(y, 4 * midiHz(58.5), 0.5, 1.4)), `${st}`).toBeGreaterThan(15);
  });
  it('follows the pitch that is sung', () => {
    for (const note of [43, 52, 64]) { const y = run(vocoderFx, { ...plain, play: 0 }, voice({ pitch: () => note, vowel: note > 60 ? 'aFemale' : 'aMale' })).l, f = midiHz(note); expect(dB(levelAt(y, 4 * f, 0.6, 1.4) / levelAt(y, 4.5 * f, 0.6, 1.4)), `${note}`).toBeGreaterThan(25); }
  });
});

describe('speech', () => {
  it('has the formants of the voice: every vowel comes out closest to itself', () => {
    const edges = [90, 400, 700, 1300, 2000, 3300, 5000], outline = (y: Float32Array) => { const v = edges.slice(1).map((to, i) => between(y, edges[i], to, 55)), mean = v.reduce((m, e) => m + e, 0) / v.length; return v.map((e) => e - mean); };
    const apart = (a: number[], b: number[]) => Math.sqrt(a.reduce((m, v, i) => m + (v - b[i]) ** 2, 0) / a.length), vowels = ['aMale', 'iMale', 'uMale'] as const, own = vowels.map((vowel) => outline(voice({ vowel }))), report: string[] = [];
    for (const bands of [0, 1, 2, 3]) {
      const said = vowels.map((vowel) => outline(run(vocoderFx, { ...plain, play: 1, key: 9, octave: 2, bands }, voice({ vowel })).l)), d = said.map((y) => own.map((x) => apart(y, x)));
      report.push(`${[8, 16, 24, 32][bands]} bands, dB from ah, ee and oo: ${d.map((v) => v.map((e) => e.toFixed(1)).join(' ')).join(' | ')}`);
      const bright = said.map((v) => v[4] - v[2]); report.push(`  2 to 3.3 kHz against 0.7 to 1.3 kHz: ${bright.map((v) => v.toFixed(0)).join(' ')} dB`);
      // The valleys between formants fill up where the bands are wide, so few bands make an ee duller, but still not an oo.
      if (bands > 1) d.forEach((v, i) => expect(v.indexOf(Math.min(...v)), report.join('\n')).toBe(i));
      else { expect(d[0].indexOf(Math.min(...d[0]))).toBe(0); expect(bright[1] - bright[2], report.join('\n')).toBeGreaterThan(bands ? 5 : 0); }
    }
    console.log(report.join('\n'));
  });
  it('follows the voice in time by attack and release', () => {
    const x = tone(440, 0.4, 1.5).map((v, i) => (i > SR * 0.3 && i < SR * 0.8 ? v : 0)), half = (p: Params, from: number, way: 1 | -1) => { const y = run(vocoderFx, { ...plain, play: 1, ...p }, x).l, full = rms(y, 0.6, 0.79); for (let t = from; t < 1.49; t += 0.002) if (way > 0 ? rms(y, t, t + 0.008) > full / 2 : rms(y, t, t + 0.008) < full / 2) return t - from; return 9; };
    const said = [half({ attack: 1 }, 0.3, 1), half({ attack: 100 }, 0.3, 1), half({ release: 10 }, 0.8, -1), half({ release: 400 }, 0.8, -1)]; console.log('half way after', said.map((v) => `${(v * 1000).toFixed(0)} ms`).join(', '));
    expect(said[0]).toBeLessThan(0.02); expect(said[1]).toBeGreaterThan(said[0] + 0.03); expect(said[2]).toBeLessThan(0.03); expect(said[3]).toBeGreaterThan(0.2);
  });
  it('moves the formants', () => {
    const top = (formants: number) => { const y = run(vocoderFx, { ...plain, noise: 100, play: 1, bands: 3, formants }, tone(1000, 0.3, 1.5)).l; let best = 0, at = 0; for (let hz = 300; hz < 3000; hz *= 1.06) { const v = between(y, hz / 1.06, hz * 1.06) - dB(Math.sqrt(hz)); if (!at || v > best) { best = v; at = hz; } } return at; };
    const [low, own, high] = [-12, 0, 12].map(top); console.log('a tone of 1 kHz is heard around', [low, own, high].map((v) => v.toFixed(0)).join(' '));
    expect(Math.abs(Math.log2(own / 1000))).toBeLessThan(0.25); expect(Math.log2(high / own)).toBeCloseTo(1, 0); expect(Math.log2(own / low)).toBeCloseTo(1, 0);
  });
  it('lets an s through as it is, and only that', () => {
    const s = hiss(1, 0.1).map((v, i, all) => v - (all[i - 1] ?? 0)), on = run(vocoderFx, { ...plain, play: 1, sibilance: 100 }, s).l, off = run(vocoderFx, { ...plain, play: 1, sibilance: 0 }, s).l;
    const like = (y: Float32Array) => { let a = 0, b = 0, c = 0; for (let i = SR / 2; i < SR; i++) { a += y[i] * s[i]; b += y[i] ** 2; c += s[i] ** 2; } return a / Math.sqrt(b * c); };
    expect(like(on)).toBeGreaterThan(0.5); expect(Math.abs(like(off))).toBeLessThan(0.1);
    const vowel = voice({ hiss: 0, breath: 0 }); expect(dB(rms(run(vocoderFx, { ...plain, play: 1, sibilance: 100 }, vowel).l.map((v, i) => v - run0[i]), 0.5, 1.4) / rms(vowel, 0.5, 1.4))).toBeLessThan(-40);
  });
  const run0 = run(vocoderFx, { ...plain, play: 1, sibilance: 0 }, voice({ hiss: 0, breath: 0 })).l;
});

describe('another channel as the carrier', () => {
  const chord = make(1.5, (t) => [220, 277.18, 329.63].reduce((s, hz) => s + 0.1 * (2 * ((hz * t) % 1) - 1), 0));
  it('speaks instead of the synthesiser, and is heard only while there is a voice', () => {
    const x = voice({ pitch: (t) => (t < 0.9 ? 45 : null), hiss: 0, breath: 0 }), y = keyed(plain, x, chord).l;
    expect(dB(levelAt(y, 880, 0.3, 0.85) / levelAt(y, 4 * midiHz(50), 0.3, 0.85))).toBeGreaterThan(20);
    expect(dB(rms(y, 1.3, 1.45) / rms(y, 0.4, 0.8))).toBeLessThan(-40);
  });
  it('is silent while that channel is, at any setting of the noise', () => { expect(peak(keyed({ noise: 50, sibilance: 0 }, voice(), new Float32Array(SR * 1.5)).l)).toBe(0); });
  it('keeps its sides', () => { const y = keyed(plain, voice(), chord, new Float32Array(chord.length)); expect(rms(y.l, 0.5, 1.4)).toBeGreaterThan(0.01); expect(dB(rms(y.r, 0.5, 1.4) / rms(y.l, 0.5, 1.4))).toBeLessThan(-60); });
  it('is as loud for a quiet channel as for a loud one', () => { const a = rms(keyed(plain, voice(), chord).l, 0.5, 1.4), b = rms(keyed(plain, voice(), chord.map((v) => v * 0.1)).l, 0.5, 1.4); expect(Math.abs(dB(a / b))).toBeLessThan(1.5); });
});

it('is about as loud as the voice, with every preset', () => {
  const x = voice({ breath: 0.1 }), report = vocoderFx.presets!.map((s) => { const y = run(vocoderFx, s.params, x), by = dB(Math.hypot(rms(y.l, 0.4, 1.4), rms(y.r, 0.4, 1.4)) / Math.SQRT2 / rms(x, 0.4, 1.4)); return [s.name, by, Math.max(peak(y.l), peak(y.r))] as const; });
  console.log(report.map(([n, by, top]) => `${n}: ${by.toFixed(1)} dB, peak ${top.toFixed(2)}`).join('\n'));
  for (const [name, by, top] of report) { expect(Math.abs(by), name).toBeLessThan(4); expect(top, name).toBeLessThan(1); }
});
it('stays within bounds with everything at its end', () => {
  const report: string[] = [];
  for (const bands of [0, 3]) for (const tone of [-100, 100]) for (const play of [0, 6]) { const y = run(vocoderFx, { bands, tone, play, attack: 1, release: 1000, sibilance: 100, noise: 100, detune: 50, formants: 12, octave: 5 }, hiss(1, 1)).l; report.push(peak(y).toFixed(1)); expect(finite(y)).toBe(true); expect(peak(y)).toBeLessThan(14); }
  console.log('peaks of full noise at the extremes', report.join(' '));
});
it('has no control that does nothing', () => { expect(idleControls(vocoderFx, SR, voice({ seconds: 1, hiss: 0.1, breath: 0.2, pitch: (t) => (t % 0.4 < 0.3 ? 45 + 3 * t : null) }), { key: { play: 1 } })).toEqual([]); });
