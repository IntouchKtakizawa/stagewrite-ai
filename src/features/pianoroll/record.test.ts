import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../../audio/arrange';
import { newProject, setPart, type Project } from '../../state/project';
import { parseMidi, takeToNote, unswing } from './record';

const seg = (sectionIndex: number, pass: number, start: number, length = 1920) => ({ sectionIndex, sectionId: `s${sectionIndex}`, pass, start, length });
const ctx = { segments: [seg(0, 0, 0), seg(1, 0, 1920), seg(1, 1, 3840)], sectionIndex: 1, swing: 0, bar: 1920, repeats: true };

describe('recording', () => {
  it('takes out exactly the swing that playback adds', () => {
    const p: Project = { ...newProject(), sections: [{ id: 's', name: 'A', chords: [], repeat: 1, bars: 1, notes: {} }] };
    const swung = { ...p, playback: { ...p.playback, swing: 0.6, drumsOn: false } };
    const starts = [0, 60, 120, 180, 230, 600, 1300];
    const song = setPart(swung, 0, p.tracks[0].id, starts.map((start, i) => ({ id: `${i}`, start, pitch: 60, dur: 60, vel: 90 })));
    const heard = renderArrangement(song).notes.filter((n) => n.channel === p.tracks[0].id).map((n) => n.tick);
    expect(heard).not.toEqual(starts);
    heard.forEach((t, i) => expect(Math.abs(unswing(t, 0.6, 1920) - starts[i])).toBeLessThanOrEqual(1));
  });
  it('writes into the section from any repeat', () => {
    expect(takeToNote({ pitch: 60, vel: 80, tick: 3840 + 500, held: 200 }, ctx)).toMatchObject({ start: 500, dur: 200, pitch: 60, vel: 80 });
    expect(takeToNote({ pitch: 60, vel: 80, tick: 100, held: 200 }, ctx)).toBeNull();
  });
  it('treats a note just before the repeat as the first beat', () => {
    expect(takeToNote({ pitch: 60, vel: 80, tick: 3840 - 40, held: 300 }, ctx)).toMatchObject({ start: 0, dur: 260 });
    expect(takeToNote({ pitch: 60, vel: 80, tick: 3840 - 40, held: 300 }, { ...ctx, repeats: false })).toMatchObject({ start: 1880, dur: 40 });
  });
  it('reads MIDI bytes', () => {
    expect(parseMidi([0x91, 60, 100])).toEqual({ type: 'on', pitch: 60, vel: 100 });
    expect(parseMidi([0x90, 60, 0])).toEqual({ type: 'off', pitch: 60 });
    expect(parseMidi([0xb0, 64, 127])).toEqual({ type: 'pedal', down: true });
    expect(parseMidi([0xf8])).toBeNull();
  });
});
