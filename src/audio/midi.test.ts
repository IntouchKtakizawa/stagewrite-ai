import { describe, expect, it } from 'vitest';
import { makeNote } from '../music/notes';
import { newProject, setPart } from '../state/project';
import { renderArrangement } from './arrange';
import { buildMidi } from './midi';

const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.slice(at, at + n));
const tracks = (b: Uint8Array) => (b[10] << 8) | b[11];

describe('buildMidi', () => {
  it('writes a format-1 file with one track per sounding part', () => {
    const p = newProject();
    const bytes = buildMidi(renderArrangement(p), p);
    expect(text(bytes, 0, 4)).toBe('MThd');
    expect(bytes[9]).toBe(1);
    expect(tracks(bytes)).toBe(4);
    const melody = setPart(p, 0, p.tracks[0].id, [makeNote({ pitch: 60, start: 0, dur: 480, vel: 90 })]);
    expect(tracks(buildMidi(renderArrangement(melody), melody))).toBe(5);
  });
  it('leaves drums out when they are off', () => {
    const p = newProject();
    const quiet = { ...p, playback: { ...p.playback, drumsOn: false } };
    expect(tracks(buildMidi(renderArrangement(quiet), quiet))).toBe(3);
  });
});
