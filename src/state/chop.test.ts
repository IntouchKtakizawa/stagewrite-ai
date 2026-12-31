import { describe, expect, it } from 'vitest';
import { patternNotes } from '../audio/patterns';
import type { AudioClip } from './daw';
import { chopOver } from './chop';
import { addTrack, newProject, newTrack } from './project';
import { chopPatterns } from './slices';

const pads = Array.from({ length: 16 }, (_, i) => ({ note: 36 + i, start: i / 16 }));
/** Eight seconds at 120: four bars, a hit on every beat. */
const patterns = () => chopPatterns('Break', pads, 8, 120, { num: 4, den: 4 });
const clip = (x: Partial<AudioClip>) => ({ id: 'c', asset: 'a', trackId: 'audio', name: 'Break', start: 1920, offset: 0, length: 8, loopLength: 0, mute: false, ...x }) as AudioClip;
const chop = (x: Partial<AudioClip>) => {
  const c = clip(x), t = { ...newTrack('piano', 'Break chops'), id: 't' }, p = { ...addTrack(newProject(), t), clips: [c] }, done = chopOver(p, 't', patterns(), c, 8, 7680)!;
  return { done, hits: patternNotes(done).map((n) => [n.pitch - 36, n.tick]).sort((a, b) => a[1] - b[1]) };
};

describe('a recording that is cut into pads', () => {
  it('is muted, and its cuts play from where it began', () => {
    const { done, hits } = chop({});
    expect(done.clips[0].mute).toBe(true);
    expect(hits).toEqual(pads.map((_, i) => [i, 1920 + i * 480]));
  });
  it('plays only the part that was kept', () => {
    const { hits } = chop({ offset: 2, length: 3 });
    expect(hits).toEqual([4, 5, 6, 7, 8, 9].map((i, k) => [i, 1920 + k * 480]));
  });
  it('goes round as long as a loop did', () => {
    const { hits } = chop({ offset: 1, loopLength: 2, length: 5 });
    expect(hits.map(([i]) => i)).toEqual([2, 3, 4, 5, 2, 3, 4, 5, 2, 3]);
    expect(hits.map(([, t]) => t)).toEqual(hits.map((_, k) => 1920 + k * 480));
  });
  it('is left alone when nothing would play in its place', () => {
    const p = newProject();
    expect(chopOver(p, 't', [], clip({}), 8, 7680)).toBeNull();
  });
});
