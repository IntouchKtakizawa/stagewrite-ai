import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../../audio/arrange';
import { makeNote } from '../../music/notes';
import { newProject } from '../../state/project';
import { bandNotes, drumPath, partPath, pitchPath, trackRange, widen, within } from './preview';

const boxes = (d: string) => (d.match(/M/g) ?? []).length;
const n = (pitch: number, start: number, dur = 480) => makeNote({ pitch, start, dur, vel: 90 });

describe('previews', () => {
  it('puts high notes above low ones and cuts notes at the end of the section', () => {
    const range = { low: 60, high: 79 };
    expect(pitchPath([n(79, 0)], 1920, range)).toMatch(/^M0 0\.\d/);
    expect(boxes(pitchPath([n(60, 0), n(64, 1900, 9000), n(64, 1920)], 1920, range))).toBe(2);
    expect(pitchPath([n(60, 960, 9000)], 1920, range)).toContain('h946');
  });
  it('gives a track one scale over all of its sections', () => {
    const p = newProject();
    const id = p.tracks[0].id;
    const s = p.sections[0];
    expect(trackRange([{ ...s, notes: { [id]: [n(48, 0)] } }, { ...s, notes: { [id]: [n(84, 0)] } }], id)).toEqual({ low: 48, high: 84 });
    expect(widen({ low: 60, high: 60 })).toEqual({ low: 53, high: 67 });
  });
  it('draws what the band really plays in each pass', () => {
    const p = newProject();
    p.sections[0].repeat = 2;
    const a = renderArrangement(p);
    const band = bandNotes(a);
    const [one, two] = a.segments.map((s) => within(band.drums, s));
    expect(one.length).toBe(two.length);
    expect(one.length + two.length).toBe(a.notes.filter((x) => x.channel === 'drums').length);
    expect(boxes(drumPath(two))).toBe(two.length);
    expect(Math.min(...two.map((x) => x.start))).toBe(0);
  });
  it('reuses the drawing of notes that have not changed', () => {
    const notes = [n(60, 0)];
    expect(partPath(notes, 1920, { low: 50, high: 70 })).toBe(partPath(notes, 1920, { low: 50, high: 70 }));
    expect(partPath(notes, 1920, { low: 60, high: 79 })).not.toBe(partPath(notes, 1920, { low: 50, high: 70 }));
  });
});
