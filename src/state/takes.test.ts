import { describe, expect, it } from 'vitest';
import { chooseTake, clipEnd, slipClips } from './clips';
import { newClip, type AudioClip } from './daw';
import { formatOf, OLD_FORMAT, stamped } from './format';
import { duplicateSection, duplicateTrack, newProject, newTrack } from './project';
import { addRecording } from './recording';
import { clearRegions, duplicateRegions, moveRegions } from './regions';
import { cutTime, insertTime } from './ripple';
import { parseProject, type Project } from './schema';
import { addFlat, choosePart, dragEnd, dragStart, dropTake, heardAt, isPiece, JOINT, keepHeard, lanesOf, splitTakes, swapTake } from './takes';

// At 120 bpm a second is 960 ticks.
const S = 960;
const clip = (o: Partial<AudioClip>) => newClip({ trackId: 't', name: o.id ?? 'x', asset: o.id ?? 'x', start: 0, length: 8, offset: 1, ...o } as AudioClip);
const song = (...clips: AudioClip[]): Project => ({ ...newProject(), bpm: 120, tempo: [], tracks: [{ ...newTrack('piano', 'Vox'), id: 't', kind: 'audio' }], clips });
/** Three takes of eight seconds, the last of them heard. */
const three = () => song(clip({ id: 'a', takes: 'g', mute: true }), clip({ id: 'b', takes: 'g', mute: true }), clip({ id: 'c', takes: 'g' }));
const pieces = (p: Project) => p.clips.filter(isPiece).sort((x, y) => x.start - y.start);
/** Which file is heard from when to when, in seconds, with the joints taken off. */
const heard = (p: Project) => { const all = p.clips.filter((c) => !c.mute).sort((x, y) => x.start - y.start); return all.map((c, i) => [c.asset, +(c.start / S).toFixed(3), +(Math.min(clipEnd(p, c), all[i + 1]?.start ?? Infinity) / S).toFixed(3)]); };
/** What every comp has to be: each part plays its take where that take has it, and parts fade over each other where they meet. */
function sound(p: Project) {
  for (const takes of new Set(p.clips.filter(isPiece).map((c) => c.takes))) {
    const all = pieces(p).filter((c) => c.takes === takes), lanes = lanesOf(p, takes);
    expect(lanes.every((c) => c.mute)).toBe(true);
    all.forEach((c, i) => {
      const lane = lanes.find((l) => l.take === c.take)!, next = all[i + 1];
      expect(c.offset - c.start / S).toBeCloseTo(lane.offset - lane.start / S, 6);
      if (!next || next.start > clipEnd(p, c)) return;
      const lap = (clipEnd(p, c) - next.start) / S;
      if (c.take === next.take) { expect(lap).toBeCloseTo(0, 6); return; }
      expect(lap).toBeGreaterThan(0.004); expect(c.fadeOut).toBeCloseTo(lap, 6); expect(next.fadeIn).toBeCloseTo(lap, 6);
    });
  }
  expect(parseProject(JSON.parse(JSON.stringify(stamped(p))))!.clips).toEqual(p.clips);
}

describe('choosing parts of takes', () => {
  it('puts a part of one take into another, with short fades, and leaves every take whole', () => {
    const p = choosePart(three(), 'a', 2 * S, 4 * S);
    expect(heard(p)).toEqual([['c', 0, 2], ['a', 2, 4], ['c', 4, 8]]);
    expect(lanesOf(p, 'g').map((c) => [c.id, c.start, c.offset, c.length, c.mute])).toEqual([['a', 0, 1, 8, true], ['b', 0, 1, 8, true], ['c', 0, 1, 8, true]]);
    expect(pieces(p)[0].fadeOut).toBeCloseTo(JOINT, 6);
    sound(p);
  });
  it('covers, cuts and joins what was chosen before, whichever way it is swiped', () => {
    let p = choosePart(three(), 'a', 4 * S, 2 * S);
    p = choosePart(p, 'b', 3 * S, 5 * S);
    expect(heard(p)).toEqual([['c', 0, 2], ['a', 2, 3], ['b', 3, 5], ['c', 5, 8]]);
    sound(p);
    p = choosePart(p, 'a', 3 * S, 6 * S);
    expect(heard(p)).toEqual([['c', 0, 2], ['a', 2, 6], ['c', 6, 8]]);
    sound(p);
    p = choosePart(p, 'c', 1 * S, 7 * S);
    // One take from end to end needs no parts, and the song opens in version 4 again.
    expect(p.clips.map((c) => [c.id, c.mute, c.take])).toEqual([['a', true, undefined], ['b', true, undefined], ['c', false, undefined]]);
    expect(formatOf(p)).toBe(OLD_FORMAT);
  });
  it('keeps the clips that did not change, so that they play on', () => {
    const p = choosePart(three(), 'a', 2 * S, 3 * S), q = choosePart(p, 'b', 5 * S, 6 * S);
    expect(pieces(q)[0]).toBe(pieces(p)[0]); expect(pieces(q)[1]).toBe(pieces(p)[1]);
    expect(choosePart(q, 'b', 5 * S, 6 * S)).toBe(q);
  });
  it('sticks to a joint that is close, and does nothing where a take has no sound', () => {
    const p = choosePart(three(), 'a', 2 * S, 4 * S), q = choosePart(p, 'b', 2 * S + 9, 4 * S - 12);
    expect(heard(q)).toEqual([['c', 0, 2], ['b', 2, 4], ['c', 4, 8]]);
    const short = song(clip({ id: 'a', takes: 'g', mute: true, start: 2 * S, length: 2 }), clip({ id: 'c', takes: 'g' }));
    expect(choosePart(short, 'a', 5 * S, 6 * S)).toBe(short);
    expect(heard(choosePart(short, 'a', 0, 8 * S))).toEqual([['c', 0, 2], ['a', 2, 4], ['c', 4, 8]]);
  });
  it('leaves loops alone', () => { const p = song(clip({ id: 'a', takes: 'g', mute: true }), clip({ id: 'c', takes: 'g', loopLength: 1 })); expect(choosePart(p, 'a', S, 2 * S)).toBe(p); });
  it('stays sound through any number of choices, moves and drags', () => {
    let p = three(), seed = 7;
    const next = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n; };
    for (let i = 0; i < 400; i++) {
      const all0 = pieces(p), k = next(Math.max(1, all0.length)), part = all0[k], tick = next(8 * S), what = next(5);
      // The outer edges stay, since pulling those in leaves silence on purpose.
      p = what < 2 || !part ? choosePart(p, 'abc'[next(3)], tick, next(8 * S)) : what === 2 ? (k ? dragStart(p, part.id, tick) : p) : what === 3 ? (all0[k + 1] ? dragEnd(p, part.id, tick) : p) : splitTakes(p, [part.id], tick).project;
      const all = heard(p);
      // There is never a hole in it.
      all.forEach((h, k) => { if (k) expect(h[1]).toBe(all[k - 1][2]); });
      sound(p);
    }
    expect(pieces(p).length).toBeGreaterThan(3);
  });
});

describe('editing a passage with takes', () => {
  it('splits it so that each side can have another take, and never plays two at once', () => {
    const cut = splitTakes(three(), ['c'], 4 * S);
    expect(heard(cut.project)).toEqual([['c', 0, 4], ['c', 4, 8]]);
    expect(cut.ids).toEqual([pieces(cut.project)[1].id]);
    const left = swapTake(cut.project, pieces(cut.project)[0].id, 'a');
    expect(heard(left)).toEqual([['a', 0, 4], ['c', 4, 8]]);
    const both = swapTake(left, cut.ids[0], 'b');
    expect(heard(both)).toEqual([['a', 0, 4], ['b', 4, 8]]);
    sound(both);
  });
  it('splits a recording without takes as before', () => {
    const r = splitTakes(song(clip({ id: 'a' })), ['a'], 4 * S);
    expect(r.project.clips.map((c) => [c.start, c.takes])).toEqual([[0, null], [4 * S, null]]);
    expect(r.ids).toHaveLength(1);
  });
  it('moves a joint on both sides, and the outer edges within the take', () => {
    const p = choosePart(three(), 'a', 2 * S, 4 * S), [, a, c] = pieces(p);
    expect(heard(dragEnd(p, a.id, 5 * S))).toEqual([['c', 0, 2], ['a', 2, 5], ['c', 5, 8]]);
    expect(heard(dragStart(p, c.id, 3 * S))).toEqual([['c', 0, 2], ['a', 2, 3], ['c', 3, 8]]);
    expect(heard(dragEnd(p, c.id, 7 * S)).at(-1)).toEqual(['c', 4, 7]);
    expect(heard(dragEnd(dragEnd(p, c.id, 7 * S), c.id, 99 * S)).at(-1)).toEqual(['c', 4, 8]);
    // Not past the part on the other side.
    expect(heard(dragStart(p, a.id, -5 * S))[0][2]).toBeCloseTo(0.03, 1);
  });
  it('drags the edge of a part whose sound was slipped only as far as it has sound', () => {
    const p = choosePart(three(), 'a', 2 * S, 4 * S), id = pieces(p)[1].id, later = slipClips(p, [id], 0.5, () => 10);
    // The take begins at 0, so the part that is half a second late can begin at 0.5.
    const q = dragStart(later, id, 0), a = pieces(q).find((c) => c.id === id)!;
    expect(a.start / S).toBeCloseTo(0.5, 2); expect(a.offset).toBeCloseTo(1, 2);
  });
  it('moves with all of its takes, and copies as what is heard', () => {
    const p = choosePart(three(), 'a', 2 * S, 4 * S), moved = moveRegions(p, new Set([pieces(p)[1].id]), S);
    expect(new Set(moved.clips.map((c) => c.takes)).size).toBe(1);
    expect(heard(moved)).toEqual([['c', 1, 3], ['a', 3, 5], ['c', 5, 9]]);
    sound(moved);
    const plain = moveRegions(three(), new Set(['c']), S);
    expect(plain.clips.map((c) => c.start)).toEqual([S, S, S]);
    const copy = duplicateRegions(p, new Set([pieces(p)[1].id]));
    expect(copy.project.clips.at(-1)).toMatchObject({ takes: null, asset: 'a' });
    expect(isPiece(copy.project.clips.at(-1)!)).toBe(false);
  });
  it('lets no other take be heard when what is heard is deleted', () => {
    expect(clearRegions(three(), new Set(['c'])).clips).toEqual([]);
    const comp = choosePart(three(), 'a', 2 * S, 4 * S), less = clearRegions(comp, new Set([pieces(comp)[1].id]));
    expect(heard(less)).toEqual([['c', 0, 2.008], ['c', 4, 8]]);
    expect(clearRegions(comp, new Set(pieces(comp).map((c) => c.id))).clips).toEqual([]);
  });
  it('keeps only what is heard, drops one take, and takes in a flat recording', () => {
    const p = choosePart(three(), 'a', 2 * S, 4 * S), kept = keepHeard(p, 'g');
    expect(kept.clips.map((c) => [c.asset, c.takes, c.mute, c.piece])).toEqual([['c', null, false, undefined], ['a', null, false, undefined], ['c', null, false, undefined]]);
    expect(heard(kept)).toEqual(heard(p));
    expect(keepHeard(three(), 'g').clips.map((c) => c.id)).toEqual(['c']);
    expect(dropTake(p, 'a')).toBe(p);
    expect(lanesOf(dropTake(p, 'b'), 'g').map((c) => c.take)).toEqual([1, 3]);
    const flat = addFlat(p, 'g', { id: 'f', seconds: 8 }, 'Flat');
    expect(heard(flat)).toEqual([['f', 0, 8]]);
    expect(lanesOf(flat, 'g').map((c) => c.asset)).toEqual(['a', 'b', 'c', 'f']);
  });
  it('finds what is heard at a place', () => {
    const p = choosePart(three(), 'a', 2 * S, 4 * S);
    expect([0, 3, 4, 20].map((s) => heardAt(p, 'g', s * S)!.asset)).toEqual(['c', 'a', 'c', 'c']);
  });
  it('goes along when a track is copied and when time or sections are moved', () => {
    const p = choosePart(choosePart(three(), 'a', 2 * S, 4 * S), 'b', 5 * S, 6 * S);
    const twice = duplicateTrack(p, 't', 'copy');
    expect(new Set(twice.clips.map((c) => c.takes)).size).toBe(2);
    for (const q of [insertTime(p, 3 * S, S), insertTime(p, 4 * S, S), cutTime(p, 3 * S, 4.5 * S), duplicateSection({ ...p, sections: [{ ...p.sections[0], bars: 2 }] }, 0)]) {
      for (const takes of new Set(q.clips.filter((c) => c.piece).map((c) => c.takes))) {
        const own = q.clips.filter((c) => c.takes === takes), lanes = own.filter((c) => !c.piece);
        // Every part still finds its take, whole, around it.
        for (const c of own.filter((x) => x.piece)) { const lane = lanes.find((l) => l.take === c.take)!; expect(lane.start).toBeLessThanOrEqual(c.start); expect(clipEnd(q, lane)).toBeGreaterThanOrEqual(clipEnd(q, c) - 9); }
      }
      const some = q.clips.find((c) => c.piece)!;
      expect(some).toBeDefined();
      expect(pieces(chooseTake(q, lanesOf(q, some.takes)[0].id)).every((c) => c.takes !== some.takes)).toBe(true);
    }
    expect(heard(insertTime(p, 3 * S, S)).map((h) => h[0])).toEqual(['c', 'a', 'a', 'c', 'b', 'c']);
  });
});

describe('recording over what is there', () => {
  const fresh = (o: Partial<AudioClip>) => [clip({ id: 'n', ...o })];
  it('hears only the new take when the same thing is sung again, as long or longer', () => {
    for (const length of [7.7, 12]) {
      const p = addRecording(song(clip({ id: 'a' })), fresh({ start: 40, length }));
      expect(heard(p).map((h) => h[0])).toEqual(['n']);
      expect(lanesOf(p, p.clips[0].takes)).toHaveLength(2);
      expect(p.clips.find((c) => c.id === 'a')).toMatchObject({ length: 8, mute: true });
      expect(formatOf(p)).toBe(OLD_FORMAT);
    }
  });
  it('keeps the older take after the end of a shorter one that begins at the same place', () => {
    const p = addRecording(song(clip({ id: 'a' })), fresh({ start: 40, length: 2 })), end = 2 + 40 / S;
    expect(heard(p).map((h) => h[0])).toEqual(['n', 'a']);
    expect(heard(p)[1][1]).toBeCloseTo(end, 1);
    expect(heard(p)[1][2]).toBeCloseTo(8, 2);
    sound(p);
    expect(heard(chooseTake(p, 'a'))).toEqual([['a', 0, 8]]);
    expect(heard(addRecording(song(clip({ id: 'a' })), fresh({ length: 1 })))).toEqual([['n', 0, 1], ['a', 1, 8]]);
  });
  it('leaves what comes after the loop when the rounds of a loop are recorded at its start', () => {
    const rounds = [clip({ id: 'm', length: 2, takes: 'r', mute: true }), clip({ id: 'n', length: 2, takes: 'r' })];
    expect(heard(addRecording(song(clip({ id: 'a' })), rounds))).toEqual([['n', 0, 2], ['a', 2, 8]]);
    // An older take of the same loop is replaced whole, though this one was stopped a little early.
    expect(heard(addRecording(song(clip({ id: 'a', length: 2 })), [clip({ id: 'n', length: 1.7 })]))).toEqual([['n', 0, 1.7]]);
  });
  it('leaves the next recording alone when it reaches into it', () => {
    const p = song(clip({ id: 'a', length: 2 }), clip({ id: 'b', start: 3 * S, length: 5 }));
    expect(heard(addRecording(p, fresh({ start: 0, length: 4 })))).toEqual([['n', 0, 4], ['b', 4, 8]]);
  });
  it('makes one take of each recording, however often it is done', () => {
    let p = song();
    for (const [i, length] of [5, 3, 8.5, 6.84, 6.83].entries()) p = addRecording(p, [clip({ id: `r${i}`, length })]);
    expect(lanesOf(p, p.clips[0].takes).map((c) => c.id)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4']);
    expect(heard(p).map((h) => h[0])).toEqual(['r4', 'r2']);
    expect(new Set(p.clips.map((c) => c.takes)).size).toBe(1);
  });
  it('replaces only its own part when it is punched in, also into parts of takes', () => {
    const p = addRecording(three(), fresh({ start: 3 * S, length: 2 }), true);
    expect(heard(p)).toEqual([['c', 0, 3], ['n', 3, 5], ['c', 5, 8]]);
    sound(p);
    const q = addRecording(p, [clip({ id: 'm', start: 4 * S, length: 2 })], true);
    expect(heard(q)).toEqual([['c', 0, 3], ['n', 3, 4], ['m', 4, 6], ['c', 6, 8]]);
    expect(lanesOf(q, 'g').map((c) => c.take)).toEqual([1, 2, 3, 4, 5]);
    sound(q);
    expect(heard(addRecording(song(clip({ id: 'a' })), fresh({ start: 0, length: 2 }), true))).toEqual([['n', 0, 2], ['a', 2, 8]]);
  });
  it('joins two passages that it reaches over', () => {
    const p = song(clip({ id: 'a', length: 3, takes: 'g', mute: true }), clip({ id: 'b', length: 3, takes: 'g' }), clip({ id: 'd', start: 4 * S, length: 3 }));
    const q = addRecording(p, fresh({ start: 2 * S, length: 3 }));
    expect(heard(q)).toEqual([['b', 0, 2], ['n', 2, 5], ['d', 5, 7]]);
    expect(lanesOf(q, 'g').map((c) => c.id)).toEqual(['a', 'b', 'd', 'n']);
    sound(q);
  });
  it('cuts a loop where the recording is, as before', () => {
    const p = addRecording(song(clip({ id: 'a', loopLength: 2 })), fresh({ start: 2 * S, length: 2 }));
    expect(heard(p)).toEqual([['a', 0, 2], ['n', 2, 4], ['a', 4, 8]]);
  });
});
