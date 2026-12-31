// Checked against the values the standards themselves print, not against this code.
import { describe, expect, it, vi } from 'vitest';
import { gainToTarget, kWeighting, measureLoudness, truePeak } from './loudness';
import { dB, make, tone } from './testing';

vi.setConfig({ testTimeout: 120_000 });

const at = (db: number) => 10 ** (db / 20);
/** A 1 kHz tone in both channels that goes through these levels, as in EBU Tech 3341 and 3342. */
const levels = (parts: [db: number, seconds: number][], sr = 48000, hz = 1000) => { const x = new Float32Array(Math.round(parts.reduce((n, p) => n + p[1], 0) * sr)); let i = 0; for (const [db, s] of parts) for (const end = i + Math.round(s * sr); i < end; i++) x[i] = at(db) * Math.sin((2 * Math.PI * hz * i) / sr); return [x, x]; };

it('has the filters that BS.1770 prints for 48 kHz', () => {
  const [a, b] = kWeighting(48000);
  [[a.b0, 1.53512485958697], [a.b1, -2.69169618940638], [a.b2, 1.19839281085285], [a.a1, -1.69065929318241], [a.a2, 0.73248077421585], [b.b0, 1], [b.b1, -2], [b.b2, 1], [b.a1, -1.99004745483398], [b.a2, 0.99007225036621]].forEach(([got, want]) => expect(got).toBeCloseTo(want, 9));
});

describe('integrated loudness', () => {
  it.each([44100, 48000, 96000])('reads the reference tone of the standard at %i Hz', (sr) => {
    // BS.1770: a 997 Hz sine at full scale in one channel reads -3.01.
    const x = tone(997, 1, 5, sr), quiet = tone(997, at(-18), 5, sr), none = new Float32Array(x.length);
    expect(measureLoudness([x, none], sr).integrated).toBeCloseTo(-3.01, 1);
    expect(measureLoudness([quiet, quiet], sr).integrated).toBeCloseTo(-18, 1); expect(measureLoudness([quiet, none], sr).integrated).toBeCloseTo(-21.01, 1);
    expect(measureLoudness([quiet], sr).integrated).toBeCloseTo(-21.01, 1);
  });
  it('passes the gating tests of EBU Tech 3341', () => {
    const cases: [[number, number][], number][] = [[[[-23, 20]], -23], [[[-33, 20]], -33], [[[-36, 10], [-23, 60], [-36, 10]], -23], [[[-72, 10], [-36, 10], [-23, 60], [-36, 10], [-72, 10]], -23], [[[-26, 20], [-20, 20.1], [-26, 20]], -23]];
    for (const [parts, want] of cases) expect(Math.abs(measureLoudness(levels(parts), 48000).integrated - want)).toBeLessThan(0.1);
  });
  it('says so when there is nothing to hear', () => { const m = measureLoudness([new Float32Array(48000), new Float32Array(48000)], 48000); expect(m.integrated).toBe(-Infinity); expect(m.truePeak).toBe(-Infinity); expect(m.range).toBe(0); expect(measureLoudness([new Float32Array(0)], 48000).integrated).toBe(-Infinity); });
});

it('passes the range tests of EBU Tech 3342', () => {
  const cases: [[number, number][], number][] = [[[[-20, 20], [-30, 20]], 10], [[[-20, 20], [-15, 20]], 5], [[[-40, 20], [-20, 20]], 20], [[[-50, 20], [-35, 20], [-20, 20], [-35, 20], [-50, 20]], 15]];
  for (const [parts, want] of cases) expect(Math.abs(measureLoudness(levels(parts), 48000).range - want)).toBeLessThan(1);
});
it('gives short and momentary readings', () => { const m = measureLoudness(levels([[-23, 5], [-60, 5]]), 48000); expect(m.shortTermMax).toBeCloseTo(-23, 1); expect(m.momentaryMax).toBeCloseTo(-23, 1); expect(m.shortTerm.length).toBe(71); expect(m.momentary.length).toBe(97); });

describe('true peak', () => {
  it('finds peaks between the samples', () => {
    // EBU Tech 3341, tests 15 to 18: a quarter of the rate, where every sample can miss the peak by 3 dB.
    for (const deg of [0, 45, 60, 67.5]) { const x = make(0.2, (_, i) => 0.5 * Math.sin((Math.PI / 2) * i + (deg * Math.PI) / 180)).map((v, i, a) => v * Math.min(1, i / 2000, (a.length - i) / 2000)); const t = dB(truePeak([x])); expect(t).toBeLessThan(-6.02 + 0.2); expect(t).toBeGreaterThan(-6.02 - 0.4); }
  });
  it('is right up to 20 kHz and for a single sample', () => { for (const hz of [997, 5000, 15000, 19500]) { const x = tone(hz, 0.7, 0.3).map((v, i, a) => v * Math.min(1, i / 2000, (a.length - i) / 2000)); expect(Math.abs(dB(truePeak([x]) / 0.7))).toBeLessThan(0.5); } const one = new Float32Array(100); one[50] = 0.8; expect(truePeak([one])).toBeCloseTo(0.8, 5); });
});
it('says how much louder something can be made', () => { expect(gainToTarget({ integrated: -20, truePeak: -9 }, -14, -1)).toBe(6); expect(gainToTarget({ integrated: -20, truePeak: -3 }, -14, -1)).toBe(2); expect(gainToTarget({ integrated: -Infinity, truePeak: -Infinity }, -14, -1)).toBe(0); });
