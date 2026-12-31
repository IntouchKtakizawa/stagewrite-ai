import { describe, expect, it } from 'vitest';
import { stepsOf } from '../audio/patterns';
import { renderArrangement } from '../audio/arrange';
import { parseDaw, type Pattern, type Step } from './daw';
import { blocksOf, gridFits, hitStep, laneOf, makeUnique, nearestStep, newPattern, paintSteps, placePattern, resizePattern, setGrid, setLaneSwing, setStepChance, setStepExtras, setStepVelocity, shiftLane, stepAt, writeToNotes } from './patterns';
import { duplicateRegions } from './regions';
import { newProject, newTrack } from './project';

const step = (at: number, x: Partial<Step> = {}): Step => ({ at, vel: 96, prob: 1, ...x });
const beat = (steps: Step[], x: Partial<Pattern> = {}): Pattern => ({ ...newPattern('Beat', 16, [{ note: 36, steps }]), id: 'p', ...x });
const song = (p: Pattern, start = 0, rounds = 1) => { const s = newProject(); return placePattern({ ...s, tracks: [{ ...newTrack('piano', 'Kit'), id: 't', kind: 'drum' as const }], patterns: [p] }, 't', 'p', start, rounds, 'b'); };
const ticks = (p: Pattern, start = 0, rounds = 1) => renderArrangement(song(p, start, rounds)).notes.filter((n) => n.channel === 't').map((n) => n.tick);

describe('a step', () => {
  it('sounds before or after its place', () => expect(ticks(beat([step(4, { shift: -13 }), step(8, { shift: 31 })]))).toEqual([467, 991]));
  it('is not lost when it comes before the block, and comes early in later rounds', () => {
    expect(ticks(beat([step(0, { shift: -20 })]))).toEqual([0]);
    expect(ticks(beat([step(0, { shift: -20 })]), 1920, 2)).toEqual([1920, 3820]);
    expect(ticks(beat([step(0, { shift: -40, roll: 3 })]), 1920)).toEqual([1920, 1960, 2000]);
  });
  it('is found again when a block begins at it in the middle of the pattern', () => {
    const p = song(beat([step(8, { shift: -20 })]));
    expect(renderArrangement({ ...p, blocks: [{ ...p.blocks[0], lead: 960, length: 960 }] }).notes.filter((n) => n.channel === 't').map((n) => n.tick)).toEqual([0]);
  });
  it('is struck several times, even or rising or falling', () => {
    const vels = (x: Partial<Step>) => stepsOf(beat([step(2, x)]), 0, 's').map((s) => +(s.vel / (96 / 127)).toFixed(2));
    expect(stepsOf(beat([step(2, { roll: 4 })]), 0, 's').map((s) => s.tick)).toEqual([240, 270, 300, 330]);
    expect(vels({ roll: 4 })).toEqual([1, 1, 1, 1]);
    expect(vels({ roll: 4, ramp: 1 })).toEqual([0.25, 0.5, 0.75, 1]);
    expect(vels({ roll: 4, ramp: -1 })).toEqual([1, 0.75, 0.5, 0.25]);
  });
  it('carries its pitch and pan apart from the pad', () => expect(stepsOf(beat([step(0, { pitch: 7, pan: -0.5 })]), 0, 's')[0]).toMatchObject({ pitch: 36, tune: 7, pan: -0.5 }));
  it('keeps what it has when something else changes', () => {
    const p = setLaneSwing(setStepExtras(beat([step(3)]), 36, 3, { roll: 3, ramp: 1, shift: 9, pitch: -5, pan: 0.25 }), 36, 0.4), own = { roll: 3, ramp: 1, shift: 9, pitch: -5, pan: 0.25 };
    for (const q of [setStepVelocity(p, 36, 3, 50), setStepChance(p, 36, 3, 0.5), hitStep(p, 36, 3, 80), paintSteps(p, 36, 0, 5, true), resizePattern(p, 32)]) { expect(stepAt(q, 36, 3)).toMatchObject(own); expect(q.lanes[0].swing).toBe(0.4); }
    expect(stepAt(shiftLane(p, 36, 1), 36, 4)).toMatchObject(own);
  });
  it('holds nothing that makes no difference', () => {
    const p = setStepExtras(beat([step(3)]), 36, 3, { shift: 20, roll: 4, ramp: 1, pitch: 2, pan: 1 });
    expect(setStepExtras(p, 36, 3, { shift: 0, roll: 1, pitch: 0, pan: 0 }).lanes[0].steps[0]).toEqual(step(3));
    expect(setStepExtras(p, 36, 3, null).lanes[0].steps[0]).toEqual(step(3));
    expect(setStepExtras(p, 36, 3, { shift: 900 }).lanes[0].steps[0].shift).toBe(60);
    expect(setLaneSwing(setLaneSwing(p, 36, 0.2), 36, 1).lanes[0]).not.toHaveProperty('swing');
  });
  it('is read back, and nonsense is not', () => {
    const read = (s: object, lane = {}) => parseDaw({ patterns: [{ id: 'p', name: 'x', steps: 16, lanes: [{ note: 36, steps: [s], ...lane }] }] }).patterns[0].lanes[0];
    const whole = step(1, { roll: 4, ramp: -1, shift: -30, pitch: 0.5, pan: 0.3 });
    expect(read(whole, { swing: 0.5 })).toEqual({ note: 36, steps: [whole], swing: 0.5 });
    expect(read({ ...step(1), roll: 'x', ramp: 5, shift: NaN, pitch: 1e9, pan: null }, { swing: 7 })).toEqual({ note: 36, steps: [step(1, { pitch: 24 })] });
  });
});

describe('swing and grid', () => {
  it('lets a lane follow a share of the swing', () => {
    const at = (share: number, grid?: number) => stepsOf(setLaneSwing(beat([step(1)], { swing: 0.5, ...(grid ? { grid } : {}) }), 36, share), 0, 's')[0].tick;
    expect([at(1), at(0.5), at(0)]).toEqual([160, 140, 120]);
    expect([at(1, 240), at(1, 160), at(1, 80)]).toEqual([319, 160, 80]);
  });
  it('makes a block as long as its pattern in any grid', () => {
    expect(song(beat([], { steps: 12, grid: 160 }), 0, 2).blocks[0].length).toBe(3840);
    expect(song(beat([], { steps: 32, grid: 60 })).blocks[0].length).toBe(1920);
  });
  it('changes the grid without changing the length', () => {
    const p = beat([step(0), step(4), step(6, { vel: 50 }), step(15)]);
    const t = setGrid(p, 160);
    expect([t.steps, t.grid]).toEqual([12, 160]);
    expect(laneOf(t, 36).map((s) => s.at)).toEqual([0, 3, 5, 11]);
    expect(setGrid(setGrid(p, 60), 120)).toEqual(p);
    expect(ticks(setGrid(beat([step(3, { shift: 11 })]), 240))).toEqual([371]);
    expect(gridFits(beat([], { steps: 64 }), 60)).toBe(false);
    expect(gridFits(beat([], { steps: 14 }), 160)).toBe(false);
  });
  it('finds the nearest step of the grid', () => {
    expect(nearestStep({ steps: 12, swing: 0, grid: 160 }, 470)).toBe(3);
    expect(nearestStep({ steps: 12, swing: 0, grid: 160 }, 1900)).toBe(0);
    expect(nearestStep({ steps: 16, swing: 1 }, 195)).toBe(1);
    expect(nearestStep({ steps: 16, swing: 1 }, 195, 0)).toBe(2);
  });
});

describe('a block', () => {
  it('gets a pattern of its own', () => {
    const p = placePattern(song(beat([step(0)])), 't', 'p', 1920, 1, 'c'), q = makeUnique(p, 'c', 'own');
    expect(q.patterns.map((x) => x.name)).toEqual(['Beat', 'Beat 2']);
    expect(q.blocks.map((b) => [b.id, b.patternId])).toEqual([['b', 'p'], ['c', 'own']]);
    expect(makeUnique(p, 'nothing')).toBe(p);
  });
  it('is copied whole, and what lies there gives way', () => {
    const one = song(beat([step(0)]), 0, 2), p = { ...one, blocks: [{ ...one.blocks[0], lead: 480 }] }, { project: q, ids: [c] } = duplicateRegions(p, new Set(['b']), 1920);
    expect(blocksOf(q, 't')).toEqual([{ id: 'b', trackId: 't', patternId: 'p', start: 0, length: 1920, lead: 480 }, { id: c, trackId: 't', patternId: 'p', start: 1920, length: 3840, lead: 480 }]);
  });
  it('says how many notes lose the pitch or pan of their step', () => {
    const w = writeToNotes(song(beat([step(0, { pitch: 2 }), step(4)])), new Set(['b']));
    expect([w.count, w.plain]).toEqual([2, 1]);
  });
});
