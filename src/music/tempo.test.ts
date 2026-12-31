import { describe, expect, it } from 'vitest';
import { PPQ } from './timing';
import { TempoMap, tempoOf } from './tempo';

describe('TempoMap', () => {
  const map = new TempoMap(120, [{ tick: PPQ * 8, bpm: 60 }, { tick: PPQ * 4, bpm: 240 }]);

  it('adds up every tempo on the way', () => {
    expect(map.seconds(PPQ * 4)).toBeCloseTo(2, 10);
    expect(map.seconds(PPQ * 8)).toBeCloseTo(3, 10);
    expect(map.seconds(PPQ * 10)).toBeCloseTo(5, 10);
    expect(map.between(PPQ * 2, PPQ * 9)).toBeCloseTo(3, 10);
  });
  it('turns seconds back into the same tick', () => {
    for (const t of [0, 1, PPQ * 4 - 1, PPQ * 4, PPQ * 6.5, PPQ * 8, PPQ * 100]) expect(map.tick(map.seconds(t))).toBeCloseTo(t, 6);
    expect(map.after(PPQ * 2, 1)).toBeCloseTo(PPQ * 4, 6);
    expect(map.after(PPQ * 2, 2)).toBeCloseTo(PPQ * 8, 6);
  });
  it('knows the tempo at a place, from the change on', () => {
    expect([0, PPQ * 4 - 1, PPQ * 4, PPQ * 8].map((t) => Math.round(map.bpmAt(t)))).toEqual([120, 120, 240, 60]);
  });
  it('is kept per song and renewed when the opening tempo changes', () => {
    const tempo = [{ id: 'a', tick: PPQ, bpm: 90 }];
    expect(tempoOf({ bpm: 100, tempo })).toBe(tempoOf({ bpm: 100, tempo }));
    expect(tempoOf({ bpm: 101, tempo }).bpm).toBe(101);
    expect(new TempoMap(100, tempo).same(tempoOf({ bpm: 100, tempo }))).toBe(true);
    expect(new TempoMap(100).same(tempoOf({ bpm: 100, tempo }))).toBe(false);
  });
});
