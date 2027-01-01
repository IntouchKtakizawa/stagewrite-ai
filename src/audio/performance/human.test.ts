import { afterAll, beforeAll } from 'vitest';
import { BEHAVIOURS } from './behaviours';
import { countTakes, humanise as touch } from './human';
import { describe, expect, it } from 'vitest';
import type { Family } from '../library/types';
import { BAR, arrangement, everyBar, follows, mean, play, spread, type Setup, type Written } from './testSong';
import { performed, type PerformedNote } from './index';
import { phrases, gather } from './human';
import { EARLIEST } from './types';

const ms = (n: PerformedNote) => n.play!.shift * 1000;
const eighths = (bars: number, pitch = (i: number) => 60 + (i * 5) % 12): Written[] => Array.from({ length: bars * 8 }, (_, i) => ({ pitch: pitch(i), tick: i * 240, dur: 200 }));
// A family that adds nothing of its own, so that only what all share is measured.
// The shared touch by itself, without what any instrument adds to it.
const table = BEHAVIOURS as Record<string, (typeof BEHAVIOURS)['electronic']>, was = BEHAVIOURS.electronic;
beforeAll(() => { table.electronic = { id: 'electronic', params: [], presets: [], perform(part) { const notes = touch(part); countTakes(notes); return notes; } }; });
afterAll(() => { table.electronic = was; });
const line = (notes: readonly Written[], o: Setup = {}, family: Family = 'electronic') => play(family, notes, o);

describe('the touch that all players share', () => {
  it('strays like a session player: some milliseconds, not evenly and not at random', () => {
    const all: number[] = [], far: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      // Without the groove, which comes back in every bar.
      const t = line(eighths(64), { seed, style: { params: { groove: 0 } } }).map(ms);
      const sd = spread(t);
      expect(sd).toBeGreaterThan(4.5); expect(sd).toBeLessThan(12);
      // Neighbours stray alike, and far ones do not.
      expect(follows(t)).toBeGreaterThan(0.15);
      far.push(follows(t, 40));
      expect(Math.max(...t.map(Math.abs))).toBeLessThan(35);
      all.push(mean(t));
    }
    expect(Math.abs(mean(far))).toBeLessThan(0.08);
    expect(Math.abs(mean(all))).toBeLessThan(2);
  });
  it('never jumps where a bar begins', () => {
    const t = line(eighths(400), { style: { params: { groove: 0 } } }).map(ms), steps = t.slice(1).map((x, i) => Math.abs(x - t[i]));
    const over = mean(steps.filter((_, i) => i % 8 === 7)), inside = mean(steps.filter((_, i) => i % 8 !== 7));
    expect(over).toBeLessThan(inside * 1.15);
  });
  it('is tighter on strong beats, in fast notes, and with a player who is', () => {
    const at = (style = {}) => line(eighths(300), { style: { params: { groove: 0, ...style } } }).map(ms), t = at();
    expect(spread(t.filter((_, i) => i % 8 === 0))).toBeLessThan(spread(t.filter((_, i) => i % 2 === 1)) * 0.85);
    const fast = line(Array.from({ length: 3200 }, (_, i) => ({ pitch: 60 + i % 7, tick: i * 60, dur: 50 })), { style: { params: { groove: 0 } } }).map(ms);
    expect(spread(fast.slice(1).map((x, i) => x - fast[i]))).toBeLessThan(spread(t.slice(1).map((x, i) => x - t[i])) * 0.8);
    const tight = spread(at({ tight: 100 })), loose = spread(at({ tight: 0 }));
    expect(tight).toBeGreaterThan(1); expect(tight).toBeLessThan(spread(t) * 0.6); expect(loose).toBeGreaterThan(spread(t) * 1.3);
  });
  it('leaves everything as written without a human touch, whatever the style says', () => {
    const notes = eighths(8);
    for (const o of [{ human: false, style: { preset: 'relaxed', params: { swing: 60 } } }, { style: { preset: 'quantized' } }, { sections: { s0: 0 } }] satisfies Setup[]) {
      const got = line(notes, o);
      expect(got.map((n) => [n.pitch, n.tick, n.dur, n.vel, n.play!.shift])).toEqual(notes.map((n) => [n.pitch, n.tick, n.dur, 0.65, 0]));
    }
    const some = line([{ pitch: 60, tick: 0 }, { pitch: 62, tick: 480, touch: { human: 0 } }]);
    expect(some[0].play!.shift).not.toBe(0); expect(some[1]).toMatchObject({ vel: 0.65, dur: 440, play: { shift: 0 } });
  });
  it('stresses the bar: the first beat most, then the third, the others and what lies between', () => {
    const v = line(eighths(400), { style: { params: { phrase: 0 } } }).map((n) => n.vel), on = (k: number) => mean(v.filter((_, i) => i % 8 === k));
    expect(on(0)).toBeGreaterThan(on(4)); expect(on(4)).toBeGreaterThan(on(2)); expect(on(2)).toBeGreaterThan(on(1));
    // No more than a few dB between the strongest and the weakest place.
    expect(on(0) / on(1)).toBeLessThan(1.2);
  });
  it('gives the accent of a beat to a note that is held over it', () => {
    const o: Setup = { style: { params: { phrase: 0, velocity: 0 } } };
    const held = line([{ pitch: 60, tick: 0, dur: 200 }, { pitch: 62, tick: 240, dur: 700 }], o)[1].vel, short = line([{ pitch: 60, tick: 0, dur: 200 }, { pitch: 62, tick: 240, dur: 200 }, { pitch: 62, tick: 480, dur: 400 }], o)[1].vel;
    expect(held).toBeGreaterThan(short * 1.05);
  });
  it('shapes a phrase: it rises and comes to rest', () => {
    const o: Setup = { style: { params: { accent: 0, velocity: 0 } } }, v = line(Array.from({ length: 12 }, (_, i) => ({ pitch: 60, tick: i * 240, dur: 200 })), o).map((n) => n.vel);
    expect(Math.max(...v)).toBe(Math.max(...v.slice(3, 8))); expect(v.at(-1)!).toBeLessThan(v[0]);
  });
  it('breathes at rests, at sections and after four bars of music without any', () => {
    const notes = eighths(12) as PerformedNote[], part = { segments: [{ sectionIndex: 0, sectionId: 'a', pass: 0, start: 0, length: 5 * BAR }, { sectionIndex: 1, sectionId: 'b', pass: 0, start: 5 * BAR, length: 7 * BAR }], metres: [{ tick: 0, ts: { num: 4, den: 4 } as const, bar: 0 }] };
    expect(phrases(part, gather(notes), 530).map((p) => p[0][0].tick / BAR)).toEqual([0, 4, 5, 9]);
  });
  it('does not run a note into the next one of its key', () => {
    const got = line(Array.from({ length: 200 }, (_, i) => ({ pitch: 60, tick: i * 240, dur: 238 })));
    for (const n of got) expect(n.dur).toBeLessThanOrEqual(240);
    expect(spread(got.map((n) => n.dur))).toBeGreaterThan(2);
  });
  it('swings further without reaching the next eighth, at the tempo of the place', () => {
    const late = (swing: number, bpm: number) => line(Array.from({ length: 8 }, (_, i) => ({ pitch: 60, tick: i * 120, dur: 100 })), { bpm, style: { params: { swing, timing: 0, groove: 0 } } }).map((n) => ms(n));
    const t = late(100, 120);
    expect(t[1]).toBeCloseTo(82.5, 0); expect(t[2]).toBeCloseTo(0, 5); expect(late(100, 60)[1]).toBeCloseTo(165, 0);
  });
  it('keeps every note inside what playback plans ahead', () => {
    for (const n of line(eighths(200), { style: { preset: 'live', params: { push: -30, human: 200 } } })) expect(n.play!.shift).toBeGreaterThanOrEqual(-EARLIEST);
  });
  it('is the same each time, and another one with another seed', () => {
    const notes = eighths(8);
    expect(line(notes)).toEqual(line(notes)); expect(line(notes, { seed: 8 })).not.toEqual(line(notes));
    // What comes later in the song changes nothing that came before it, but for the phrase it is part of.
    expect(line([...notes, ...eighths(4).map((n) => ({ ...n, tick: n.tick + 8 * BAR }))], { bars: 12 }).slice(0, 64)).toEqual(line(notes, { bars: 12 }));
  });
  it('performs eight minutes of ten busy tracks quickly', () => {
    const families: Family[] = ['piano', 'keys', 'organ', 'mallet', 'bell', 'harp', 'piano', 'keys', 'electronic', 'electronic'];
    const bars = 240, chords = Array.from({ length: bars }, (_, i) => [0, 9, 5, 7][i % 4]);
    const songs = families.map((f) => arrangement(f, everyBar(bars, [[48, 0, 1900], [60, 0, 900], [64, 0, 900], [67, 0, 900], ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [72 + (i * 2) % 7, i * 240, 220] as const)]), { chords }));
    performed(arrangement('piano', eighths(50)));
    const began = performance.now();
    for (const s of songs) performed(s);
    const took = performance.now() - began;
    // Ten times what it should take, because other programs may be running.
    expect(took).toBeLessThan(1500);
  });
});
