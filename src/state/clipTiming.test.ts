import { describe, expect, it } from 'vitest';
import { shapedSeconds } from '../audio/clips/buffers';
import { tempoOf } from '../music/tempo';
import { addMarker, clearMarkers, cutSilence, fileTime, heardTime, moveMarker, quantiseClip, removeMarker, speedForTempo } from './clipTiming';
import { reverseClip, trimStart } from './clips';
import { newClip, type AudioClip } from './daw';
import { newProject, type Project } from './project';

const SECONDS = 4;
/** A song at 120 with one clip: a quarter note is 0.5 s and 480 ticks. */
const song = (c: Partial<AudioClip> = {}): Project => ({ ...newProject(), bpm: 120, tempo: [], clips: [newClip({ id: 'c', trackId: 't', asset: 'a'.repeat(32), name: 'x', start: 0, length: SECONDS, ...c })] });
const clip = (p: Project) => p.clips[0];

describe('where a moment of the file is heard', () => {
  const c = { stretch: 2, warp: [{ src: 1, dst: 1.5 }, { src: 2, dst: 2 }] };
  it('goes there and back', () => {
    expect(heardTime(SECONDS, c, 1)).toBeCloseTo(3); expect(heardTime(SECONDS, c, 2)).toBeCloseTo(4); expect(heardTime(SECONDS, c, 4)).toBeCloseTo(shapedSeconds(SECONDS, c));
    for (const t of [0, 0.4, 1, 1.7, 2, 3.3, 4]) expect(fileTime(SECONDS, c, heardTime(SECONDS, c, t))).toBeCloseTo(t, 9);
  });
});

describe('markers', () => {
  it('change nothing until they are moved, stay in order, and can be taken away', () => {
    const one = addMarker(song({ stretch: 2, length: 8 }), 'c', SECONDS, 4), two = addMarker(one, 'c', SECONDS, 6);
    expect(clip(two).warp).toEqual([{ src: 2, dst: 2 }, { src: 3, dst: 3 }]);
    expect(shapedSeconds(SECONDS, clip(two))).toBeCloseTo(8);
    expect(addMarker(two, 'c', SECONDS, 4.01)).toBe(two);
    const moved = moveMarker(two, 'c', 0, 5);
    expect(heardTime(SECONDS, clip(moved), 2)).toBeCloseTo(5); expect(heardTime(SECONDS, clip(moved), 3)).toBeCloseTo(6);
    expect(clip(moveMarker(two, 'c', 0, 99)).warp[0].dst).toBeLessThan(3);
    expect(clip(removeMarker(two, 'c', 0)).warp).toEqual([{ src: 3, dst: 3 }]);
  });
  it('leave the same sound in the clip when all go', () => {
    const p = song({ offset: 1.5, length: 0.5, warp: [{ src: 1, dst: 1.5 }, { src: 2, dst: 2 }] }), q = clip(clearMarkers(p, 'c', SECONDS));
    expect([q.offset, q.length, q.warp]).toEqual([1, 1, []]);
  });
  it('hold the same moments when the sound is played backwards', () => {
    const p = song({ warp: [{ src: 1, dst: 1.5 }, { src: 2, dst: 2 }] }), long = shapedSeconds(SECONDS, clip(p)), back = reverseClip(p, 'c', long);
    expect(shapedSeconds(SECONDS, clip(back))).toBeCloseTo(long);
    // A moment heard at t is now heard as long before the end.
    for (const t of [0.5, 1, 1.4, 2, 3]) expect(heardTime(SECONDS, clip(back), SECONDS - t)).toBeCloseTo(long - heardTime(SECONDS, clip(p), t));
    const again = reverseClip(back, 'c', long);
    for (const t of [0.5, 1, 1.4, 2, 3, 4]) expect(heardTime(SECONDS, clip(again), t)).toBeCloseTo(heardTime(SECONDS, clip(p), t));
  });
});

describe('fitting to the beat', () => {
  const hits = [0, 0.55, 0.93, 1.61, 2.04];
  const heard = (p: Project, was: readonly number[]) => was.map((t) => heardTime(SECONDS, clip(p), t));
  it('puts hits on the grid and leaves both ends where they are', () => {
    const p = quantiseClip(song(), 'c', SECONDS, hits, 480);
    heard(p, hits).forEach((t, i) => expect(t).toBeCloseTo(i * 0.5));
    expect(shapedSeconds(SECONDS, clip(p))).toBeCloseTo(SECONDS); expect(clip(p).length).toBe(SECONDS);
  });
  it('goes part of the way', () => expect(heard(quantiseClip(song(), 'c', SECONDS, hits, 480, 0.5), [0.55])[0]).toBeCloseTo(0.525));
  it('follows the place in the song, trimming, speed and changes of tempo', () => {
    const p = { ...song({ start: 240, offset: 1, length: 4, stretch: 2 }), tempo: [{ id: 't', tick: 480, bpm: 60 }] } as Project;
    const q = quantiseClip(p, 'c', SECONDS, [1.7, 2.9], 480), tempo = tempoOf(p);
    for (const t of [1.7, 2.9]) {
      const tick = tempo.after(240, heardTime(SECONDS, clip(q), t / 2) - 1);
      expect(Math.abs(tick - Math.round(tick / 480) * 480)).toBeLessThan(0.01);
    }
    expect(heardTime(SECONDS, clip(q), 0.5)).toBeCloseTo(1); expect(heardTime(SECONDS, clip(q), 2.5)).toBeCloseTo(5);
  });
  it('can be done again', () => {
    const p = quantiseClip(song(), 'c', SECONDS, hits, 480, 0.5), q = quantiseClip(p, 'c', SECONDS, heard(p, hits), 480);
    heard(q, hits).forEach((t, i) => expect(t).toBeCloseTo(i * 0.5));
  });
  it('leaves two hits that want the same line apart', () => {
    const p = quantiseClip(song(), 'c', SECONDS, [0.9, 1.1], 480), [a, b] = heard(p, [0.9, 1.1]);
    expect(a).toBeCloseTo(1); expect(b).toBeGreaterThan(a);
  });
});

it('finds the speed for the tempo of the song', () => {
  expect(speedForTempo(song(), { start: 0 }, 90)).toBeCloseTo(0.75);
  expect(speedForTempo(song(), { start: 0 }, 5)).toBe(0.25);
});

describe('cutting silence', () => {
  it('leaves each sound where it was', () => {
    const r = cutSilence(song({ start: 480, offset: 0.5, length: 3, fadeIn: 0.1 }), 'c', [{ start: 0, end: 1 }, { start: 2, end: 9 }]);
    expect(r.project.clips.map((c) => [c.start, c.offset, c.length])).toEqual([[480, 0.5, 0.5], [480 + 1440, 2, 1.5]]);
    expect(r.project.clips[0].fadeIn).toBe(0.1); expect(new Set(r.ids).size).toBe(2);
  });
  it('does nothing without silence', () => { const p = song(); expect(cutSilence(p, 'c', [{ start: 0, end: SECONDS }]).project).toBe(p); });
});

it('keeps the sound in place however often the front is trimmed', () => {
  // At 104 BPM a millisecond is less than a tick.
  let p: Project = { ...song({ length: 3 }), bpm: 104 };
  const tempo = tempoOf(p), step = (by: number) => { const c = clip(p); p = trimStart(p, 'c', tempo.after(c.start, by)); };
  for (let i = 0; i < 200; i++) step(0.001);
  for (let i = 0; i < 50; i++) step(-0.0013);
  const c = clip(p);
  expect(c.offset).toBeGreaterThan(0.1); expect(Number.isInteger(c.start)).toBe(true);
  expect(tempo.seconds(c.start) - c.offset).toBeCloseTo(0, 6); expect(c.offset + c.length).toBeCloseTo(3, 6);
});
