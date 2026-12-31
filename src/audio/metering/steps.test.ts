// The live readings, against the values of EBU Tech 3341 and 3342 and against the measurement of finished sound.
import { describe, expect, it, vi } from 'vitest';
import { measureLoudness, PeakReader, truePeak } from '../fx/loudness';
import { LoudnessRun, StepMeter } from './steps';

vi.setConfig({ testTimeout: 120_000 });

const at = (db: number) => 10 ** (db / 20);
/** A tone in both channels that goes through these levels. */
function levels(parts: [db: number, seconds: number][], sr = 48000, hz = 1000) {
  const x = new Float32Array(Math.round(parts.reduce((n, p) => n + p[1], 0) * sr));
  let i = 0;
  for (const [db, s] of parts) for (const end = i + Math.round(s * sr); i < end; i++) x[i] = at(db) * Math.sin((2 * Math.PI * hz * i) / sr);
  return [x, x];
}
/** Through the meter in the blocks of the audio thread. */
function run([l, r]: Float32Array[], sr = 48000, see?: (m: LoudnessRun) => void) {
  const loud = new LoudnessRun(), meter = new StepMeter(sr, (s) => { loud.add(s); see?.(loud); });
  for (let i = 0; i + 128 <= l.length; i += 128) meter.process(l.subarray(i, i + 128), r.subarray(i, i + 128));
  return loud.read();
}
const near = (got: number, want: number, by = 0.1) => expect(Math.abs(got - want), `${got} against ${want}`).toBeLessThanOrEqual(by);

describe('EBU Tech 3341', () => {
  it.each([44100, 48000, 96000])('cases 1 and 2: all three read a steady tone at %i Hz', (sr) => {
    for (const db of [-23, -33]) { const m = run(levels([[db, 20]], sr), sr); near(m.momentary, db); near(m.shortTerm, db); near(m.integrated, db); near(m.truePeak, db); }
  });
  it('cases 3 to 5: the whole song leaves its quiet parts out', () => {
    near(run(levels([[-36, 10], [-23, 60], [-36, 10]])).integrated, -23);
    near(run(levels([[-72, 10], [-36, 10], [-23, 60], [-36, 10], [-72, 10]])).integrated, -23);
    near(run(levels([[-26, 20], [-20, 20.1], [-26, 20]])).integrated, -23);
  });
  it('case 9: short-term stays at -23 while the tone changes', () => {
    const seen: number[] = [];
    run(levels(Array.from({ length: 5 }, () => [[-20, 1.34], [-30, 1.66]] as [number, number][]).flat()), 48000, (m) => { const { shortTerm } = m.read(); if (Number.isFinite(shortTerm)) seen.push(shortTerm); });
    expect(seen.length).toBeGreaterThan(100); near(Math.min(...seen), -23); near(Math.max(...seen), -23);
  });
  it('case 12: momentary stays at -23 while the tone changes', () => {
    const seen: number[] = [];
    run(levels(Array.from({ length: 25 }, () => [[-20, 0.18], [-30, 0.22]] as [number, number][]).flat()), 48000, (m) => { const { momentary } = m.read(); if (Number.isFinite(momentary)) seen.push(momentary); });
    expect(seen.length).toBeGreaterThan(80); near(Math.min(...seen), -23); near(Math.max(...seen), -23);
  });
  it('cases 15 to 19: true peak of tones that miss the samples', () => {
    // Faded in, because a tone that starts in the middle of its wave does go higher there.
    const tone = (amp: number, part: number, phase: number) => { const x = Float32Array.from({ length: 48000 }, (_, i) => amp * Math.min(1, i / 2400) * Math.sin((2 * Math.PI * i) / part + (phase * Math.PI) / 180)); return [x, x]; };
    for (const [amp, part, phase, want] of [[0.5, 4, 0, -6], [0.5, 4, 45, -6], [0.5, 6, 60, -6], [0.5, 8, 67.5, -6], [1.41, 4, 45, 3]]) { const { truePeak: got } = run(tone(amp, part, phase)); expect(got).toBeGreaterThan(want - 0.4); expect(got).toBeLessThan(want + 0.2); }
  });
});

it('EBU Tech 3342: reads the range', () => {
  near(run(levels([[-20, 20], [-30, 20]])).range, 10, 1);
  near(run(levels([[-20, 20], [-15, 20]])).range, 5, 1);
  near(run(levels([[-40, 20], [-20, 20]])).range, 20, 1);
  near(run(levels([[-50, 20], [-35, 20], [-20, 20], [-35, 20], [-50, 20]])).range, 15, 1);
});

it('agrees with the measurement of the finished song', () => {
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 1073741824 - 1; };
  const l = new Float32Array(48000 * 12), r = l.map((_, i) => noise() * (0.05 + 0.4 * Math.abs(Math.sin(i / 90000))));
  for (let i = 0; i < l.length; i++) l[i] = 0.3 * r[i] + 0.2 * Math.sin(i / 11);
  const live = run([l, r]), whole = measureLoudness([l, r], 48000);
  near(live.integrated, whole.integrated, 1e-6); near(live.shortTermMax, whole.shortTermMax, 1e-6); near(live.momentaryMax, whole.momentaryMax, 1e-6); near(live.range, whole.range, 1e-6); near(live.truePeak, whole.truePeak, 1e-4);
});

it('finds the same true peak in pieces of any size', () => {
  const x = Float32Array.from({ length: 5000 }, (_, i) => Math.sin(i * 1.9) * Math.sin(i / 400)), padded = new Float32Array(5100);
  padded.set(x);
  for (const size of [1, 7, 128, 5100]) { const p = new PeakReader(); let top = 0; for (let i = 0; i < 5100; i += size) top = p.read(padded.subarray(i, i + size), top); expect(top).toBeCloseTo(truePeak([padded]), 6); }
});

describe('correlation', () => {
  const sine = (phase: number) => Float32Array.from({ length: 48000 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 1000 * i) / 48000 + phase)), none = new Float32Array(48000);
  it('is 1 for mono, -1 for a side upside down, 0 for a quarter turn', () => { near(run([sine(0), sine(0)]).correlation!, 1, 1e-6); near(run([sine(0), sine(Math.PI)]).correlation!, -1, 1e-6); near(run([sine(0), sine(Math.PI / 2)]).correlation!, 0, 1e-6); });
  it('is 0 for one side alone and nothing for silence', () => { expect(run([sine(0), none]).correlation).toBe(0); expect(run([none, none]).correlation).toBeNull(); expect(run([none, none]).lowest).toBeNull(); });
  it('keeps the lowest', () => { const l = sine(0), r = sine(0); for (let i = 0; i < 24000; i++) r[i] = -r[i]; const m = run([l, r]); near(m.correlation!, 1, 0.01); near(m.lowest!, -1, 0.01); });
});

it('has nothing to say before there is enough', () => { const m = run(levels([[-20, 0.2]])); expect([m.momentary, m.shortTerm, m.integrated]).toEqual([-Infinity, -Infinity, -Infinity]); expect(m.range).toBe(0); });
