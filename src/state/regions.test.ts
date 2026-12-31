import { describe, expect, it } from 'vitest';
import { barTicks, COMMON_TIME } from '../music/timing';
import { clipEnd, slipClips } from './clips';
import { newClip, type AudioClip } from './daw';
import { emptyProject, emptySection, newTrack, type Project } from './project';
import { stamped } from './format';
import { cutTime, insertTime } from './ripple';
import { parseProject } from './schema';
import { choosePart, isPiece, isWaiting, lanesOf } from './takes';
import { canJoin, clearRegions, closeGap, copyRegions, covered, crossOverlaps, duplicateRegions, joinRegions, moveRegions, pasteRegions, regionsOf, removeRegions } from './regions';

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

describe('passages with takes', () => {
  // Bars 2 to 6 are heard. The first take is longer on both sides, and the second one is as long as what is heard.
  const plain = song({ clips: [clip('early', 1, 12, { takes: 'g', mute: true }), clip('other', 2, 8, { takes: 'g', mute: true }), clip('main', 2, 8, { takes: 'g' }), clip('next', 7, 2)] });
  /** Main in bar 2, the early take in bars 3 and 4, main again in bar 5. */
  const comp = choosePart(plain, 'early', 3 * BAR, 5 * BAR);
  const parts = (p: Project) => p.clips.filter(isPiece).sort((a, b) => a.start - b.start), part = (n: number) => parts(comp)[n].id;
  const everyPart = ids(...parts(comp).map((c) => c.id));
  /** What is heard on the track: which take, and from which bar to which. */
  const heard = (p: Project) => { const all = p.clips.filter((c) => !c.mute && c.trackId === 'v').sort((a, b) => a.start - b.start); return all.map((c, i) => [c.name, +(c.start / BAR).toFixed(3), +(Math.min(clipEnd(p, c), all[i + 1]?.takes === c.takes && c.takes ? all[i + 1].start : Infinity) / BAR).toFixed(3)]); };
  /** Never two at once, beyond the short fade of a joint, no part without its take, no take that shows without being heard, and it can be saved and opened. */
  const sane = (p: Project, rests = false) => {
    const all = p.clips.filter((c) => !c.mute).sort((a, b) => a.start - b.start);
    all.forEach((c, i) => { for (const n of all.slice(i + 1)) if (n.trackId === c.trackId) expect(clipEnd(p, c) - n.start).toBeLessThan(9); });
    for (const c of p.clips.filter(isPiece)) expect(lanesOf(p, c.takes).some((l) => l.take === c.take)).toBe(true);
    const seen = new Set(regionsOf(p).map((r) => r.id));
    if (!rests) expect(p.clips.filter((c) => isWaiting(c) && seen.has(c.id))).toEqual([]);
    expect(parseProject(JSON.parse(JSON.stringify(stamped(p))))!.clips).toEqual(p.clips);
  };
  it('starts from what these tests say', () => { expect(heard(comp)).toEqual([['main', 2, 3], ['early', 3, 5], ['main', 5, 6], ['next', 7, 8]]); sane(comp); });

  it('move whole, to another track too, and stop where their earliest take is at the start', () => {
    for (const [p, id] of [[plain, 'main'], [comp, part(1)]] as const) {
      const q = moveRegions(p, ids(id), -9 * BAR, new Map([['v', 'w']])), own = q.clips.filter((c) => c.takes);
      expect(own.map((c) => c.start)).toEqual(p.clips.filter((c) => c.takes).map((c) => c.start - BAR));
      expect(new Set(own.map((c) => `${c.trackId} ${c.takes}`)).size).toBe(1); sane(q);
    }
  });
  it('go over into another recording at their ends, but their own joints stay', () => {
    const wide = moveRegions(comp, ids('next'), -1.5 * BAR), q = crossOverlaps(comp, wide), fade = (p: Project) => parts(p).map((c) => [c.fadeIn, c.fadeOut].map((x) => +x.toFixed(3)));
    expect(fade(q)).toEqual([[0, 0.008], [0.008, 0.008], [0.008, 1]]); expect(q.clips.find((c) => c.id === 'next')!.fadeIn).toBeCloseTo(1, 3);
    // Over a joint there is no end to fade at.
    const over = moveRegions(comp, ids('next'), -2.5 * BAR); expect(fade(crossOverlaps(comp, over))).toEqual(fade(comp));
    expect(crossOverlaps(comp, moveRegions(comp, ids(part(0)), BAR / 2)).clips.filter(isPiece).map((c) => c.fadeOut)).toEqual(parts(comp).map((c) => c.fadeOut));
  });
  it('let another take be heard when what is heard is deleted, and leave the other parts when one is', () => {
    expect(heard(removeRegions(plain, ids('main')))).toEqual([['other', 2, 6], ['next', 7, 8]]);
    expect(heard(removeRegions(comp, everyPart))[0][0]).toBe('main');
    const q = removeRegions(comp, ids(part(1))); expect(heard(q).map((h) => [h[0], h[1]])).toEqual([['main', 2], ['main', 5], ['next', 7]]); expect(clipEnd(q, parts(q)[0]) / BAR).toBeCloseTo(3, 1);
    expect(lanesOf(q, 'g')).toHaveLength(3);
  });
  it('are copied as what is heard, behind all of the passage', () => {
    const { project: q, ids: made } = duplicateRegions(plain, ids('main')), copy = q.clips.find((c) => c.id === made[0])!;
    expect(copy).toMatchObject({ takes: null, start: 6 * BAR, mute: false });
    const { project: one, ids: [id] } = duplicateRegions({ ...comp, clips: comp.clips.filter((c) => c.id !== 'next') }, ids(part(0))), c = one.clips.find((x) => x.id === id)!;
    expect(c).toMatchObject({ takes: null, start: 6 * BAR }); expect([c.take, c.piece]).toEqual([undefined, undefined]); sane(one);
    const all = duplicateRegions(comp, everyPart, 10 * BAR); expect(heard(all.project).slice(4).map((h) => [h[0], h[1]])).toEqual([['main', 12], ['early', 13], ['main', 15]]); sane(all.project);
    expect(all.project.clips.slice(0, comp.clips.length)).toEqual(comp.clips);
  });
  it('are pasted as what is heard, or with all of their takes when they were cut', () => {
    const copied = pasteRegions(comp, copyRegions(comp, everyPart)!, 10 * BAR); expect(copied.project.clips.slice(comp.clips.length).every((c) => c.takes === null && !c.piece)).toBe(true); expect(copied.ids).toHaveLength(3); sane(copied.project);
    const left = clearRegions(comp, everyPart); expect(left.clips.map((c) => c.id)).toEqual(['next']);
    const board = copyRegions(comp, everyPart, true)!, back = pasteRegions(left, board, board.from), again = pasteRegions(back.project, board, 12 * BAR);
    expect(heard(back.project)).toEqual(heard(comp)); expect(back.ids).toHaveLength(3); sane(back.project);
    expect(new Set(again.project.clips.map((c) => c.takes)).size).toBe(3); expect(lanesOf(again.project, again.project.clips.at(-1)!.takes)).toHaveLength(3); sane(again.project);
    // At the start of the song there has to be room for the take that begins before what is heard.
    const first = pasteRegions(left, board, 0).project; expect(heard(first)[0]).toEqual(['main', 1, 2]); expect(Math.min(...first.clips.map((c) => c.start))).toBe(0); sane(first);
    // One part that is cut leaves the others and their takes.
    expect(copyRegions(comp, ids(part(1)), true)!.clips).toMatchObject([{ takes: null }]); expect(lanesOf(clearRegions(comp, ids(part(1))), 'g')).toHaveLength(3);
  });
  it('close up around a part, and go with all of their takes when they are chosen whole', () => {
    const close = (p: Project, ...x: string[]) => { const q = closeGap(p, ids(...x)); sane(q); return heard(q); };
    expect(close(comp, part(0))).toEqual([['early', 2, 4], ['main', 4, 5], ['next', 6, 7]]);
    expect(close(comp, part(1))).toEqual([['main', 2, expect.closeTo(3, 1)], ['main', 3, 4], ['next', 5, 6]]);
    expect(close(comp, part(2))).toEqual([['main', 2, 3], ['early', 3, expect.closeTo(5, 1)], ['next', 6, 7]]);
    expect(close(plain, 'main')).toEqual([['next', 3, 4]]); expect(close(comp, ...everyPart)).toEqual([['next', 3, 4]]);
  });
  it('take the time of a part out of the song without the next one', () => {
    const q = covered(comp, ids(part(1))).reduceRight((x, s) => cutTime(x, s.start, s.end), clearRegions(comp, ids(part(1))));
    expect(heard(q).map((h) => [h[0], h[1]])).toEqual([['main', 2], ['main', 3], ['next', 5]]); sane(q);
  });
  it('keep every part when time is cut or put in, also a hair beside a joint', () => {
    for (const p of [plain, comp]) for (const at of [2, 2.5, 3, 4, 5, 5.5, 6]) for (const off of [0, 4, -4]) {
      const from = at * BAR + off, seconds = (q: Project) => q.clips.filter((c) => !c.mute).reduce((n, c) => n + c.length, 0);
      // Nothing goes when room is made, so there a take that was only cut off can stay behind, muted.
      const wide = insertTime(p, from, BAR); sane(wide, true); expect(Math.abs(seconds(wide) - seconds(p))).toBeLessThan(0.02);
      const less = cutTime(p, from, from + BAR); sane(less);
      const gone = Math.max(0, Math.min(from + BAR, 6 * BAR) - from) + Math.max(0, from + BAR - 7 * BAR); expect(Math.abs(seconds(p) - seconds(less) - gone / 960)).toBeLessThan(0.03);
    }
  });
  it('give one more take when their parts are joined, and nothing sounds twice', () => {
    const own = parts(comp), made = (start: number, seconds: number) => clip('made', start / BAR, seconds, { asset: 'made' });
    const all = joinRegions(comp, own, made(own[0].start, 8)); expect(heard(all.project)).toEqual([['made', 2, 6], ['next', 7, 8]]); expect(lanesOf(all.project, 'g')).toHaveLength(4); expect(all.id).toBe('made'); sane(all.project);
    const two = joinRegions(comp, own.slice(0, 2), made(own[0].start, 6.008)); expect(heard(two.project)).toEqual([['made', 2, 5], ['main', 5, 6], ['next', 7, 8]]); sane(two.project);
    const mixed = joinRegions(comp, [...own, comp.clips.find((c) => c.id === 'next')!], made(own[0].start, 12)); expect(mixed.project.clips.map((c) => c.id)).toEqual(['made']);
    expect(canJoin(comp, own)).toBe(true); expect(canJoin(comp, [own[0], own[2]])).toBe(false);
    const looped = { ...comp, clips: comp.clips.map((c) => (c === own[2] ? { ...c, loopLength: 1 } : c)) }; expect(canJoin(looped, own.slice(0, 2))).toBe(false);
  });
});

describe('blocks on tracks that play pads', () => {
  const pads = { type: 'pads' } as unknown as NonNullable<Project['tracks'][number]['patch']>, base = song({ blocks: [block('d', 0, 1)] }), p = { ...base, tracks: [...base.tracks, { ...newTrack('piano', 'Pads'), id: 'q', patch: pads }] };
  it('are pasted on any of them, but not on other tracks', () => {
    const paste = (to: string) => pasteRegions(p, copyRegions(p, ids('d'))!, 4 * BAR, to).project.blocks.at(-1)!.trackId;
    expect([paste('q'), paste('v'), paste('k')]).toEqual(['q', 'k', 'k']);
  });
});
