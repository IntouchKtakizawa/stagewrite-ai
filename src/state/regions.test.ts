import { describe, expect, it } from 'vitest';
import { barTicks, COMMON_TIME } from '../music/timing';
import { slipClips } from './clips';
import { newClip, type AudioClip } from './daw';
import { emptyProject, emptySection, newTrack, type Project } from './project';
import { closeGap, copyRegions, covered, crossOverlaps, duplicateRegions, moveRegions, pasteRegions, regionsOf, removeRegions } from './regions';

// At 120 a bar is two seconds.
const BAR = barTicks(COMMON_TIME);
const clip = (id: string, bar: number, seconds: number, more: Partial<AudioClip> = {}) => newClip({ id, trackId: 'v', name: id, asset: 'x', start: bar * BAR, length: seconds, ...more });
const block = (id: string, bar: number, bars: number, trackId = 'k') => ({ id, trackId, patternId: 'x', start: bar * BAR, length: bars * BAR });
const song = (over: Partial<Project> = {}): Project => ({
  ...emptyProject(), bpm: 120, sections: [{ ...emptySection('A', 16), id: 'A' }],
  tracks: [{ ...newTrack('piano', 'Voice'), id: 'v', kind: 'audio' }, { ...newTrack('piano', 'Voice 2'), id: 'w', kind: 'audio' }, { ...newTrack('piano', 'Kit'), id: 'k', kind: 'drum' }],
  patterns: [{ id: 'x', name: 'Beat', steps: 32, swing: 0, humanize: 0, lanes: [{ note: 36, steps: [{ at: 0, vel: 100, prob: 1 }] }] }], ...over,
});
const at = (p: Project, track = 'v') => regionsOf(p).filter((r) => r.trackId === track).map((r) => [r.start / BAR, +(r.end / BAR).toFixed(3)]).sort((a, b) => a[0] - b[0]);
const ids = (...x: string[]) => new Set(x);

describe('moving and copying together', () => {
  const p = song({ clips: [clip('a', 1, 2), clip('b', 3, 2, { trackId: 'w' })], blocks: [block('c', 2, 2)] });
  it('keeps recordings and drum blocks as far apart as they were, and stops at the start', () => {
    const q = moveRegions(p, ids('a', 'b', 'c'), -4 * BAR);
    expect([at(q), at(q, 'w'), at(q, 'k')]).toEqual([[[0, 1]], [[2, 3]], [[1, 3]]]);
  });
  it('takes them to other tracks', () => { const q = moveRegions(p, ids('a'), 0, new Map([['v', 'w']])); expect(at(q, 'w')).toEqual([[1, 2], [3, 4]]); expect(at(q)).toEqual([]); });
  it('duplicates right after the last of them, as regions of their own', () => {
    const { project: q, ids: made } = duplicateRegions(p, ids('a', 'b', 'c'));
    expect([at(q), at(q, 'w'), at(q, 'k')]).toEqual([[[1, 2], [4, 5]], [[3, 4], [6, 7]], [[2, 4], [5, 7]]]);
    expect(made).toHaveLength(3); expect(new Set(regionsOf(q).map((r) => r.id)).size).toBe(6);
  });
  it('removes both kinds', () => expect(regionsOf(removeRegions(p, ids('a', 'c'))).map((r) => r.id)).toEqual(['b']));
  it('lets a block that is covered go on after the one that was put there, where its pattern was', () => {
    const q = moveRegions(song({ blocks: [block('long', 0, 5), block('short', 8, 1)] }), ids('short'), -7 * BAR);
    expect([...q.blocks].sort((a, b) => a.start - b.start).map((b) => [b.start / BAR, b.length / BAR, (b.lead ?? 0) / BAR])).toEqual([[0, 1, 0], [1, 1, 0], [2, 3, 0]]);
    const odd = moveRegions(song({ blocks: [block('long', 0, 5), block('short', 8, 1)] }), ids('short'), -6 * BAR);
    expect(odd.blocks.find((b) => b.start === 3 * BAR)?.lead).toBe(BAR);
  });
});

describe('copy and paste', () => {
  const p = song({ clips: [clip('a', 1, 2), clip('b', 3, 2, { trackId: 'w', takes: 'g' })], blocks: [block('c', 2, 2)] });
  it('puts everything at the playhead, on the tracks it came from when the selected one does not fit', () => {
    const { project: q } = pasteRegions(p, copyRegions(p, ids('a', 'b', 'c'))!, 8 * BAR, 'k');
    expect([at(q), at(q, 'w'), at(q, 'k')]).toEqual([[[1, 2], [8, 9]], [[3, 4], [10, 11]], [[2, 4], [9, 11]]]);
    expect(q.clips.filter((c) => c.takes)).toHaveLength(1);
  });
  it('puts one track on the selected track', () => { const { project: q } = pasteRegions(p, copyRegions(p, ids('a'))!, 5 * BAR, 'w'); expect(at(q, 'w')).toEqual([[3, 4], [5, 6]]); });
  it('goes back to its own tracks when one of them is selected', () => {
    const three = song({ tracks: ['v', 'w', 'u'].map((id) => ({ ...newTrack('piano', id), id, kind: 'audio' as const })), clips: [clip('a', 0, 2), clip('b', 0, 2, { trackId: 'w' })] });
    const { project: q } = pasteRegions(three, copyRegions(three, ids('a', 'b'))!, 4 * BAR, 'w');
    expect([at(q), at(q, 'w'), at(q, 'u')]).toEqual([[[0, 1], [4, 5]], [[0, 1], [4, 5]], []]);
  });
  it('brings tracks and patterns along into another song', () => {
    const other = { ...emptyProject(), bpm: 120 }, { project: q, ids: made } = pasteRegions(other, copyRegions(p, ids('a', 'c'))!, 0);
    expect(q.tracks.map((t) => [t.name, t.kind])).toEqual([['Voice', 'audio'], ['Kit', 'drum']]);
    expect(q.patterns.map((x) => x.name)).toEqual(['Beat']);
    expect(made).toHaveLength(2);
    expect([...q.clips, ...q.blocks].every((r) => q.tracks.some((t) => t.id === r.trackId))).toBe(true);
  });
});

describe('closing the gap', () => {
  it('leaves what lies between two chosen regions, and moves only that track', () => {
    const p = song({ clips: [clip('a', 0, 2), clip('b', 1, 2), clip('c', 2, 2), clip('d', 4, 2), clip('o', 4, 2, { trackId: 'w' })], markers: [{ id: 'm', tick: 4 * BAR, name: 'M' }] });
    const q = closeGap(p, ids('a', 'c'));
    expect(q.clips.filter((c) => c.trackId === 'v').map((c) => [c.id, c.start / BAR]).sort()).toEqual([['b', 0], ['d', 2]]);
    expect(at(q, 'w')).toEqual([[4, 5]]); expect(q.markers).toEqual(p.markers);
    expect(covered(p, ids('a', 'b', 'd'))).toEqual([{ start: 0, end: 2 * BAR }, { start: 4 * BAR, end: 5 * BAR }]);
  });
  it('leaves a region whole that lies over the one that is deleted, and no sliver of odd lengths', () => {
    const p = song({ clips: [clip('a', 0, 4), clip('b', 1.5, 4), clip('c', 4, 2)] }), q = closeGap(p, ids('a'));
    expect(q.clips.map((c) => [c.id, c.start / BAR, c.length]).sort()).toEqual([['b', 0, 4], ['c', 2.5, 2]]);
    for (const seconds of [1.2341, 1.2345, 1.2349]) expect(closeGap(song({ clips: [clip('a', 0, seconds), clip('c', 4, 2)] }), ids('a')).clips.map((c) => c.id)).toEqual(['c']);
  });
  it('takes the automation of the track along and leaves that of others', () => {
    const lane = (id: string, channel: string) => ({ id, channel, target: 'volume', on: true, points: [{ id: `${id}1`, tick: 0, value: 0.2, curve: 'hold' as const }, { id: `${id}2`, tick: 4 * BAR, value: 0.9, curve: 'hold' as const }] });
    const p = song({ clips: [clip('a', 1, 2), clip('d', 4, 2)], automation: [lane('l', 'v'), lane('n', 'w')] }), q = closeGap(p, ids('a'));
    expect(q.automation[0].points.map((x) => [x.tick / BAR, x.value])).toContainEqual([3, 0.9]);
    expect(q.automation[1]).toBe(p.automation[1]);
  });
});

describe('crossfades where recordings overlap', () => {
  const p = song({ clips: [clip('a', 0, 4), clip('b', 4, 4)] });
  const fades = (q: Project) => q.clips.map((c) => [+c.fadeIn.toFixed(3), +c.fadeOut.toFixed(3)]);
  const move = (q: Project, by: number) => crossOverlaps(q, moveRegions(q, ids('b'), by));
  it('come with the overlap, follow it and go away with it', () => {
    const half = move(p, -2.5 * BAR); expect(fades(half)).toEqual([[0, 1], [1, 0]]);
    const less = move(half, BAR / 4); expect(fades(less)).toEqual([[0, 0.5], [0.5, 0]]);
    expect(fades(move(less, 2 * BAR))).toEqual([[0, 0], [0, 0]]);
  });
  it('leave fades alone that were made by hand, and overlaps that were there before', () => {
    const own = song({ clips: [clip('a', 0, 4, { fadeOut: 0.3 }), clip('b', 4, 4)] }); expect(fades(move(own, BAR))[0]).toEqual([0, 0.3]);
    const old = song({ clips: [clip('a', 0, 4), clip('b', 1, 4), clip('c', 8, 1)] }), q = moveRegions(old, ids('c'), BAR); expect(crossOverlaps(old, q)).toBe(q);
  });
  it('leave the fades of copies as they were in what was copied', () => {
    const own = song({ clips: [clip('a', 0, 4, { fadeOut: 0.3 }), clip('b', 1.5, 4, { fadeIn: 0.2 })] }), { project: q } = duplicateRegions(own, ids('a', 'b'), 8 * BAR);
    expect(fades(crossOverlaps(own, q)).slice(2)).toEqual([[0, 0.3], [0.2, 0]]);
  });
  it('are not made for muted ones, for takes of each other, or for one inside another', () => {
    for (const more of [{ mute: true }, { takes: 'g' }, { length: 0.5 }]) { const s = song({ clips: [clip('a', 0, 4, { takes: 'takes' in more ? 'g' : null }), clip('b', 4, 4, more)] }); expect(fades(move(s, -2.5 * BAR))).toEqual([[0, 0], [0, 0]]); }
  });
});

describe('slipping the sound', () => {
  const p = song({ clips: [clip('a', 1, 2, { offset: 1, warp: [{ src: 1, dst: 1.2 }] }), clip('b', 3, 1, { offset: 0.4 })] });
  it('changes nothing but where in the file it begins, for all together, and stops at the ends of the file', () => {
    const slip = (by: number) => slipClips(p, ids('a', 'b'), by, () => 4).clips.map((c) => +c.offset.toFixed(3));
    expect(slip(0.2)).toEqual([0.8, 0.2]); expect(slip(5)).toEqual([0.6, 0]); expect(slip(-9)).toEqual([2, 1.4]);
    const { offset: _was, ...rest } = p.clips[0], { offset: _is, ...now } = slipClips(p, ids('a'), 0.2, () => 4).clips[0]; expect(now).toEqual(rest);
  });
  it('counts one round of a loop, not all of them', () => { const l = song({ clips: [clip('a', 0, 20, { loopLength: 1, offset: 1 })] }); expect(slipClips(l, ids('a'), -9, () => 3).clips[0].offset).toBe(2); });
});
