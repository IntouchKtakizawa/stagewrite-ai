import { expect, it } from 'vitest';
import { heardTime } from './clipTiming';
import { newClip, type AudioClip } from './daw';
import { addHit, clearHits, foundHits, hitsIn, moveHit, removeHit } from './hits';
import { newProject, type Project } from './project';

const song = (c: Partial<AudioClip> = {}): Project => ({ ...newProject(), clips: [newClip({ id: 'c', trackId: 't', asset: 'a', name: 'x', start: 0, length: 4, ...c })] });
const at = (p: Project) => hitsIn(p.clips[0], 4).map((h) => h.heard);

it('keeps what was added, moved and taken away when it looks again', () => {
  let p = foundHits(song(), 'c', [0.5, 1, 1.5, 2]);
  p = addHit(p, 'c', 4, 3);
  p = moveHit(p, 'c', 4, 1, 1.1);
  p = removeHit(p, 'c', p.clips[0].hits!.findIndex((h) => h.at === 2));
  expect(at(p)).toEqual([0.5, 1.1, 1.5, 3]);
  // More of them at another sensitivity: only what nobody has decided on yet is new.
  p = foundHits(p, 'c', [0.25, 0.5, 1.003, 1.5, 2.001, 3.01]);
  expect(at(p)).toEqual([0.25, 0.5, 1.1, 1.5, 3]);
  expect(addHit(p, 'c', 4, 3.005)).toBe(p);
  // Put back where one was taken away.
  expect(at(addHit(p, 'c', 4, 2))).toEqual([0.25, 0.5, 1.1, 1.5, 2, 3]);
  expect(clearHits(p, 'c').clips[0]).not.toHaveProperty('hits');
});
it('stay on their moments when the clip is trimmed, stretched, turned round and warped', () => {
  const p = foundHits(song({ offset: 1, length: 5, stretch: 2, reverse: true, warp: [{ src: 1, dst: 1.2 }] }), 'c', [0.5, 2, 3.4, 3.9]), c = p.clips[0];
  at(p).forEach((t, i) => expect(t).toBeCloseTo(heardTime(4, c, [0.6, 2][i]), 9)); expect(at(p)).toHaveLength(2);
  const q = moveHit(p, 'c', 4, 1, heardTime(4, c, 2.5));
  expect(q.clips[0].hits).toContainEqual({ at: 1.5, hand: true });
});
