import { describe, expect, it } from 'vitest';
import { makeNote } from '../music/notes';
import { emptyProject, emptySection, newTrack, setPart, type Project } from '../state/project';
import { CONTROL, parseProject, type ControlPoint } from '../state/schema';
import { renderArrangement } from './arrange';
import { lineValue, movesIn, pedalled, thinned } from './controls';
import { buildMidi } from './midi';
import { importMidi } from './midiImport';
import { parseMidi } from './midiParse';

const BAR = 1920;
const note = (pitch: number, start: number, dur: number) => makeNote({ pitch, start, dur, vel: 100 });
const at = (control: number, tick: number, value: number): ControlPoint => ({ tick, control, value });
function song(controls: ControlPoint[], notes = [note(60, 0, 240)], sections = 1): Project {
  const base = emptyProject(), track = newTrack('piano', 'Keys');
  const p = setPart({ ...base, tracks: [track], sections: Array.from({ length: sections }, (_, i) => emptySection(`S${i}`, 2)) }, 0, track.id, notes);
  return { ...p, sections: p.sections.map((s, i) => (i ? s : { ...s, controls: { [track.id]: controls } })) };
}
const lines = (p: Project) => renderArrangement(p).moves?.controls[p.tracks[0].id] ?? [];

describe('sustain pedal', () => {
  const hold = (points: [number, number][], ...notes: ReturnType<typeof note>[]) => { const m = pedalled(notes, points.map(([t, v]) => at(CONTROL.sustain, t, v)), BAR); return notes.map((n) => m.get(n) ?? n.dur); };
  it('holds a note until the pedal goes up', () => {
    expect(hold([[100, 1], [900, 0]], note(60, 0, 240), note(64, 960, 100))).toEqual([900, 100]);
  });
  it('lets go of a note whose key comes up with or after the pedal', () => {
    expect(hold([[0, 1], [240, 0]], note(60, 0, 240), note(62, 0, 300))).toEqual([240, 300]);
  });
  it('ends at the same key struck again, and at the end of the section', () => {
    expect(hold([[0, 1]], note(60, 0, 100), note(60, 480, 100), note(72, 0, 5000))).toEqual([480, BAR - 480, 5000]);
  });
  it('sounds longer in playback and is written to MIDI as it was played', () => {
    const p = song([at(CONTROL.sustain, 100, 1), at(CONTROL.sustain, 960, 0)]), arr = renderArrangement(p);
    expect(arr.notes.map((n) => [n.dur, n.held])).toEqual([[960, 240]]);
    const part = parseMidi(buildMidi(arr, p)).parts[0];
    expect(part.notes.map((n) => n.dur)).toEqual([240]);
    expect(part.controls.filter((c) => c.controller === 64)).toEqual([{ tick: 100, controller: 64, value: 127 }, { tick: 960, controller: 64, value: 0 }]);
  });
});

describe('lines of wheels', () => {
  it('begin every section at rest', () => {
    const p = song([at(CONTROL.bend, 960, 1)], undefined, 2), [bend] = lines(p);
    expect(bend.points).toEqual([{ tick: 960, value: 1 }, { tick: BAR * 2, value: 0.5 }]);
    expect([0, 959, 960, 3839, 3840].map((t) => lineValue(bend, t))).toEqual([0.5, 0.5, 1, 1, 0.5]);
  });
  it('are played again in every repeat, and lean with the swing as the notes do', () => {
    const p = song([at(CONTROL.modulation, 0, 1), at(CONTROL.modulation, 120, 0)], [note(60, 120, 60)]), swings = { ...p, playback: { ...p.playback, swing: 1 }, sections: p.sections.map((s) => ({ ...s, repeat: 2 })) };
    const second = renderArrangement(swings).notes[0].tick;
    expect(second).toBeGreaterThan(120);
    expect(lines(swings)[0].points.map((x) => x.tick)).toEqual([0, second, BAR * 2, BAR * 2 + second]);
  });
  it('stay the same object while only other things change', () => {
    const p = song([at(CONTROL.bend, 960, 1)]), a = renderArrangement(p).moves;
    expect(renderArrangement({ ...p, bpm: 90 }).moves).toBe(a);
    expect(renderArrangement({ ...p, tracks: p.tracks.map((t) => ({ ...t, bend: 12 })) }).moves).not.toBe(a);
    expect(renderArrangement(song([])).moves).toBeUndefined();
  });
});

describe('MIDI files', () => {
  it('bring every control back as it was', () => {
    const controls = [at(CONTROL.bend, 0, 1), at(CONTROL.sustain, 10, 1), at(CONTROL.modulation, 480, 64 / 127), at(CONTROL.bend, 500, 0), at(CONTROL.expression, 600, 100 / 127), at(CONTROL.pressure, 700, 1), at(CONTROL.sustain, 800, 0), at(CONTROL.bend, 960, 0.5)];
    const p = { ...song(controls, [note(60, 0, 240), note(64, 960, 960), note(67, 2000, 1840)]) }, wide = { ...p, tracks: [{ ...p.tracks[0], bend: 12 }] };
    const { project: q, warnings } = importMidi(buildMidi(renderArrangement(wide), wide)), back = q.sections[0].controls![q.tracks[0].id];
    expect(q.tracks[0].bend).toBe(12);
    expect(back.map((x) => [x.tick, x.control])).toEqual(controls.map((x) => [x.tick, x.control]));
    back.forEach((x, i) => expect(x.value).toBeCloseTo(controls[i].value, 3));
    expect(back.at(-1)!.value).toBe(0.5);
    expect(q.sections[0].notes[q.tracks[0].id].map((n) => n.dur)).toEqual([240, 960, 1840]);
    expect(warnings.join()).not.toMatch(/pedal|bend/i);
    expect(parseProject(JSON.parse(JSON.stringify(q)))!.sections[0].controls).toEqual(q.sections[0].controls);
  });
  it('carry what is held into the next section', () => {
    const list = [at(CONTROL.expression, 0, 0.5), at(CONTROL.sustain, 100, 1), at(CONTROL.bend, 200, 1), at(CONTROL.bend, 300, 0.5), at(CONTROL.sustain, 2500, 0)];
    expect(movesIn(list, BAR, BAR * 2)).toEqual([at(CONTROL.expression, 0, 0.5), at(CONTROL.sustain, 0, 1), at(CONTROL.sustain, 580, 0)]);
  });
  it('are thinned to what can be heard, with every step of a pedal', () => {
    const wheel = Array.from({ length: 100 }, (_, i) => at(CONTROL.modulation, i, (i + 1) / 100)), thin = thinned(wheel);
    expect(thin.length).toBeLessThan(13);
    expect(thin.at(-1)).toEqual(wheel[99]);
    expect(thinned([0, 1, 2, 3].map((i) => at(CONTROL.sustain, i, i % 2 ? 0 : 1)))).toHaveLength(4);
    expect(thinned([at(CONTROL.bend, 0, 0.5), at(CONTROL.bend, 50, 0.5)])).toEqual([]);
  });
});
