import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../audio/arrange';
import { STEP_TICKS } from '../music/timing';
import { addTrack, emptySection, newProject, newTrack, updatePlayback, type Project } from './project';
import { addPattern, moveBlock, blockAt, blocksOf, chainPattern, clearLane, setRounds, duplicatePattern, editPattern, fillLane, freeName, hitStep, laneOf, nearestStep, newPattern, paintSteps, pastePattern, placePattern, removePattern, renamePattern, resizePattern, setStepChance, setStepVelocity, shiftLane, stepAt, toggleAccent, isAccent, writeToNotes } from './patterns';
import { parseProject } from './schema';

const places = (p: ReturnType<typeof newPattern>, note: number) => laneOf(p, note).map((s) => s.at);

describe('steps', () => {
  const p = newPattern('Beat');
  it('are painted and taken away over any stretch, in either direction', () => {
    const a = paintSteps(p, 36, 6, 3, true);
    expect(places(a, 36)).toEqual([3, 4, 5, 6]);
    expect(places(paintSteps(a, 36, 4, 5, false), 36)).toEqual([3, 6]);
    expect(places(paintSteps(p, 36, 14, 40, true), 36)).toEqual([14, 15]);
    expect(p.lanes).toEqual([]);
    expect(paintSteps(p, 36, 0, 3, false)).toBe(p);
  });
  it('keep their loudness when painted over', () => {
    const a = setStepVelocity(paintSteps(p, 36, 0, 0, true), 36, 0, 40);
    expect(stepAt(paintSteps(a, 36, 0, 2, true), 36, 0)?.vel).toBe(40);
    expect(setStepVelocity(a, 36, 0, 900).lanes[0].steps[0].vel).toBe(127);
    expect(setStepVelocity(a, 36, 5, 90)).toBe(a);
  });
  it('can be accented and left to chance', () => {
    const a = toggleAccent(paintSteps(p, 38, 4, 4, true), 38, 4);
    expect(isAccent(stepAt(a, 38, 4)!)).toBe(true);
    expect(isAccent(stepAt(toggleAccent(a, 38, 4), 38, 4)!)).toBe(false);
    expect(stepAt(setStepChance(a, 38, 4, 2), 38, 4)?.prob).toBe(1);
    expect(stepAt(setStepChance(a, 38, 4, 0.25), 38, 4)?.prob).toBe(0.25);
  });
  it('are filled, moved round and cleared by lane', () => {
    const a = fillLane(p, 42, 4, 2);
    expect(places(a, 42)).toEqual([2, 6, 10, 14]);
    expect(places(shiftLane(a, 42, 3), 42)).toEqual([1, 5, 9, 13]);
    expect(places(shiftLane(a, 42, -3), 42)).toEqual([3, 7, 11, 15]);
    expect(clearLane(a, 42).lanes).toEqual([]);
  });
  it('repeat when a pattern grows and go when it shrinks', () => {
    const a = fillLane(p, 36, 8);
    expect(places(resizePattern(a, 32), 36)).toEqual([0, 8, 16, 24]);
    expect(places(resizePattern(a, 24), 36)).toEqual([0, 8]);
    expect(places(resizePattern(resizePattern(a, 8), 16), 36)).toEqual([0, 8]);
    expect(resizePattern(a, 5).lanes[0].steps).toHaveLength(1);
    expect(resizePattern(a, 900).steps).toBe(64);
    expect(resizePattern(a, 0).steps).toBe(1);
  });
  it('are found again from the moment they were played', () => {
    expect(nearestStep({ steps: 16, swing: 0 }, STEP_TICKS * 3 + 40)).toBe(3);
    expect(nearestStep({ steps: 16, swing: 0 }, STEP_TICKS * 15 + 70)).toBe(0);
    expect(nearestStep({ steps: 16, swing: 1 }, STEP_TICKS * 1.6)).toBe(1);
    const a = hitStep(hitStep(p, 36, 3, 80), 36, 3, 50);
    expect(laneOf(a, 36)).toEqual([{ at: 3, vel: 50, prob: 1 }]);
  });
});

function song(repeat = 1): Project {
  const p = newProject(), t = { ...newTrack('piano', 'Drums'), id: 'd', kind: 'drum' as const };
  return addTrack({ ...p, tracks: [], sections: [{ ...emptySection('A', 2), repeat }, emptySection('B', 2)], playback: { ...p.playback, drumsOn: false } }, t);
}
const beat = () => ({ ...paintSteps(fillLane(newPattern('Beat'), 42, 1), 36, 0, 0, true), id: 'x' });

describe('patterns of a song', () => {
  it('get names of their own', () => {
    const p = addPattern(addPattern(song(), newPattern('Beat')), newPattern('Beat 2'));
    expect(freeName(p, 'Beat')).toBe('Beat 3');
    expect(freeName(p, 'Fill')).toBe('Fill');
    expect(duplicatePattern(p, p.patterns[0].id).patterns.map((x) => x.name)).toEqual(['Beat', 'Beat 3', 'Beat 2']);
    expect(renamePattern(p, p.patterns[0].id, '  ')).toBe(p);
    expect(renamePattern(p, p.patterns[0].id, ' Verse ').patterns[0].name).toBe('Verse');
  });
  it('paste a beat and keep their name', () => {
    const a = beat(), b = newPattern('Other', 32);
    expect(pastePattern(b, a)).toMatchObject({ id: b.id, name: 'Other', steps: 16 });
  });
  it('take their blocks with them, and are stopped at the limit', () => {
    let p = placePattern(addPattern(song(), beat()), 'd', 'x', 0, 2);
    expect(removePattern(p, 'x').blocks).toEqual([]);
    for (let i = 0; i < 200; i++) p = addPattern(p, newPattern(`P${i}`));
    expect(p.patterns).toHaveLength(128);
    expect(editPattern(p, 'x', (q) => q)).toBe(p);
  });
  it('are put on the timeline, one after another, and make room for each other', () => {
    const p = chainPattern(placePattern(addPattern(song(), beat()), 'd', 'x', 1920, 2, 'one'), 'd', 'x', 1, 'two');
    expect(blocksOf(p, 'd').map((b) => [b.start, b.length])).toEqual([[1920, 3840], [5760, 1920]]);
    const q = placePattern(p, 'd', 'x', 3840, 2, 'three');
    expect(blocksOf(q, 'd').map((b) => [b.id, b.start, b.length])).toEqual([['one', 1920, 1920], ['three', 3840, 3840]]);
    expect(blockAt(q, 'd', 3839)?.id).toBe('one');
    expect(blockAt(q, 'd', 100)).toBeUndefined();
    expect(blocksOf(setRounds(p, 'one', 3), 'd').map((b) => [b.id, b.length])).toEqual([['one', 5760]]);
    expect(setRounds(p, 'one', 0)).toBe(p);
    expect(placePattern(p, 'nobody', 'x', 0)).toBe(p);
    expect(parseProject(JSON.parse(JSON.stringify(q)))!.blocks).toEqual(q.blocks);
  });
});

describe('writing a pattern out as notes', () => {
  const heard = (p: Project) => renderArrangement(p).notes.filter((n) => n.channel === 'd').map((n) => [n.tick, n.pitch, Math.round(n.vel * 127)]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  it('changes nothing that is heard, whatever swings', () => {
    for (const swing of [0, 0.6]) {
      const loose = { ...beat(), swing: 0.4, humanize: 0.7, lanes: beat().lanes.map((l) => ({ ...l, steps: l.steps.map((s) => ({ ...s, prob: l.note === 42 ? 0.6 : 1 })) })) };
      const p = placePattern(updatePlayback(addPattern(song(), loose), { swing }), 'd', 'x', 1920, 3), w = writeToNotes(p, new Set(p.blocks.map((b) => b.id)));
      const a = heard(p), b = heard(w.project);
      expect(b).toHaveLength(a.length);
      a.forEach((n, i) => { expect(b[i][1]).toBe(n[1]); expect(Math.abs(b[i][0] - n[0])).toBeLessThanOrEqual(1); expect(Math.abs(b[i][2] - n[2])).toBeLessThanOrEqual(1); });
      expect(w).toMatchObject({ lost: 0, repeats: false, count: a.length });
      expect(w.project.blocks).toEqual([]);
    }
  });
  it('says when a section repeats, and does not write the same hit twice', () => {
    const p = placePattern(addPattern(song(2), beat()), 'd', 'x', 0, 4), w = writeToNotes(p, new Set([p.blocks[0].id]));
    expect(w.repeats).toBe(true);
    expect(w.project.sections[0].notes.d).toHaveLength(34);
    expect(heard(w.project)).toEqual(heard(p));
  });
  it('takes one round of a section that repeats, however loose the beat is', () => {
    const loose = { ...beat(), humanize: 0.7, lanes: beat().lanes.map((l) => ({ ...l, steps: l.steps.map((x) => ({ ...x, prob: 0.6 })) })) };
    const p = placePattern(addPattern(song(2), loose), 'd', 'x', 0, 4), w = writeToNotes(p, new Set([p.blocks[0].id]));
    const once = heard(p).filter((n) => n[0] < 1920 * 2);
    expect(w.project.sections[0].notes.d.map((n) => [n.start, n.pitch])).toEqual(once.map((n) => [n[0], n[1]]));
    // What only sounds in the second round is still written.
    const late = placePattern(addPattern(song(2), beat()), 'd', 'x', 1920 * 2, 2);
    expect(writeToNotes(late, new Set([late.blocks[0].id])).project.sections[0].notes.d).toHaveLength(34);
  });
  it('counts what lies after the last section', () => {
    const p = placePattern(addPattern(song(), beat()), 'd', 'x', 1920 * 3, 2), w = writeToNotes(p, new Set([p.blocks[0].id]));
    expect(w.lost).toBe(17);
    expect(w.count).toBe(17);
    expect(writeToNotes(p, new Set())).toMatchObject({ project: p, count: 0 });
  });
});

describe('a block that is moved', () => {
  it('cuts what it lands on, keeps its own length, and leaves other tracks alone', () => {
    const block = (id: string, trackId: string, start: number) => ({ id, trackId, patternId: 'x', start, length: 1920 });
    const p = { ...newProject(), blocks: [block('a', 't', 0), block('b', 't', 3840), block('c', 'u', 0)] };
    const at = (q: Project) => blocksOf(q, 't').map((b) => [b.id, b.start, b.length]);
    expect(at(moveBlock(p, 'b', 960, 1920))).toEqual([['a', 0, 960], ['b', 960, 1920]]);
    expect(at(moveBlock(p, 'a', 3840, 1920))).toEqual([['a', 3840, 1920]]);
    expect(moveBlock(p, 'b', 960, 1920).blocks.find((b) => b.id === 'c')).toEqual(p.blocks[2]);
    expect(moveBlock(p, 'a', 0, 1920)).toBe(p);
  });
});
