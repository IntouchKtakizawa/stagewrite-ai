// The hits of a recording: what was found by listening, with what the user put in, moved and took away on top.
// Times are seconds of the file as it was recorded, so stretching, trimming and turning round leave them right.
// Nothing here changes a sound.
import { fileTime, heardTime } from './clipTiming';
import { DAW_LIMITS, type AudioClip, type Hit } from './daw';
import type { Project } from './project';

/** Two hits nearer to each other than this are one, in seconds. */
export const SAME_HIT = 0.02;
const near = (list: readonly Hit[], at: number, not?: Hit) => list.some((h) => h !== not && Math.abs(h.at - at) < SAME_HIT);
const inOrder = (list: Hit[]) => list.sort((a, b) => a.at - b.at).slice(0, DAW_LIMITS.hits);
const round = (at: number) => Math.max(0, Math.round(at * 1e6) / 1e6);

export interface HeardHit { /** Its place in `clip.hits`. */ index: number; at: number; heard: number; hand: boolean }
/** The hits a clip plays, in the order they are heard. */
export function hitsIn(c: AudioClip, seconds: number): HeardHit[] {
  const end = c.offset + (c.loopLength || c.length);
  return (c.hits ?? []).flatMap((h, index) => {
    const heard = heardTime(seconds, c, c.reverse ? seconds - h.at : h.at);
    return h.off || h.at > seconds || heard < c.offset - 0.001 || heard >= end ? [] : [{ index, at: h.at, heard, hand: !!h.hand }];
  }).sort((a, b) => a.heard - b.heard);
}

const set = (p: Project, id: string, f: (hits: readonly Hit[], c: AudioClip) => readonly Hit[] | undefined): Project => {
  const c = p.clips.find((x) => x.id === id), next = c && f(c.hits ?? [], c);
  if (!c || !next || next === c.hits) return p;
  const { hits: _was, ...rest } = c;
  return { ...p, clips: p.clips.map((x) => (x === c ? (next.length ? { ...rest, hits: [...next] } : rest) : x)) };
};
/** Put in what was found, and keep every correction that was made by hand. */
export const foundHits = (p: Project, id: string, found: readonly number[]): Project => set(p, id, (hits) => {
  const kept = hits.filter((h) => h.hand || h.off);
  return inOrder([...kept, ...found.map((at) => ({ at: round(at) })).filter((h) => !near(kept, h.at))]);
});
export const addHit = (p: Project, id: string, seconds: number, heard: number): Project => set(p, id, (hits, c) => {
  const src = fileTime(seconds, c, heard), at = round(c.reverse ? seconds - src : src), left = hits.filter((h) => !(h.off && Math.abs(h.at - at) < SAME_HIT));
  return near(left, at) ? undefined : inOrder([...left, { at, hand: true }]);
});
export const removeHit = (p: Project, id: string, index: number): Project => set(p, id, (hits) => (hits[index] ? hits.flatMap((h, i): Hit[] => (i !== index ? [h] : h.hand ? [] : [{ at: h.at, off: true }])) : undefined));
/** Move a hit. The place it was found at stays taken away, or looking again would find it there. */
export const moveHit = (p: Project, id: string, seconds: number, index: number, heard: number): Project => set(p, id, (hits, c) => {
  const h = hits[index], src = fileTime(seconds, c, heard), at = round(Math.min(seconds, c.reverse ? seconds - src : src));
  if (!h || at === h.at || near(hits.filter((x) => !x.off), at, h)) return undefined;
  return inOrder([...hits.filter((x) => x !== h && !(x.off && Math.abs(x.at - at) < 1e-6)), ...(h.hand ? [] : [{ at: h.at, off: true as const }]), { at, hand: true }]);
});
/** Forget all hits, with the corrections. */
export const clearHits = (p: Project, id: string): Project => set(p, id, () => []);
