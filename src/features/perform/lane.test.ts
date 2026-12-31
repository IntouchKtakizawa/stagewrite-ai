import { describe, expect, it } from 'vitest';
import { emptyProject, newTrack } from '../../state/project';
import { CONTROL, type ControlPoint } from '../../state/schema';
import { between, setBendRange, settle, slope, valueText } from './lane';

const { sustain, bend, modulation } = CONTROL;
const at = (control: number, tick: number, value: number): ControlPoint => ({ control, tick, value });

describe('the lane', () => {
  it('changes only what is drawn over', () => {
    expect(between([], sustain, 480, 960, 1920, [{ tick: 480, value: 1 }])).toEqual([at(sustain, 480, 1), at(sustain, 960, 0)]);
    const wide = [at(sustain, 0, 1), at(sustain, 1440, 0)];
    expect(between(wide, sustain, 480, 960, 1920, [{ tick: 480, value: 0 }])).toEqual([at(sustain, 0, 1), at(sustain, 480, 0), at(sustain, 960, 1), at(sustain, 1440, 0)]);
    expect(between(wide, sustain, 0, 1920, 1920, [{ tick: 0, value: 0 }])).toEqual([]);
  });
  it('leaves other controls and the end of the section alone', () => {
    const other = at(modulation, 500, 0.5);
    expect(between([other], bend, 240, 5000, 960, [{ tick: 240, value: 1 }])).toEqual([at(bend, 240, 1), other]);
  });
  it('draws a slope either way round', () => {
    const up = slope({ tick: 0, value: 0 }, { tick: 100, value: 1 });
    expect(up.map((s) => s.tick)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(slope({ tick: 100, value: 1 }, { tick: 0, value: 0 })).toEqual(up);
  });
  it('knows a pedal has two places and a bend has a middle', () => {
    expect([settle(sustain, 0.7), settle(sustain, 0.2), settle(bend, 0.52), settle(bend, 0.6), settle(modulation, 1.4)]).toEqual([1, 0, 0.5, 0.6, 1]);
    expect([valueText(sustain, 1), valueText(bend, 0.5), valueText(bend, 1), valueText(bend, 0, 12), valueText(modulation, 0.25)]).toEqual(['Down', 'Centre', '+2.00 semitones', '-12.00 semitones', '25%']);
  });
  it('keeps the usual bend range out of the song', () => {
    const p = { ...emptyProject(), tracks: [newTrack('piano'), newTrack('bass')] }, id = p.tracks[0].id, q = setBendRange(p, id, 12);
    expect(q.tracks.map((t) => t.bend)).toEqual([12, undefined]);
    expect(setBendRange(q, id, 2).tracks).toEqual(p.tracks);
    expect('bend' in setBendRange(q, id, 2).tracks[0]).toBe(false);
  });
});
