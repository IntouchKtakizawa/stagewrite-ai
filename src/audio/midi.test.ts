import { describe, expect, it } from 'vitest';
import { makeNote } from '../music/notes';
import { SOUNDS } from './instruments/presets';
import { barTicks, PPQ, type TimeSignature } from '../music/timing';
import { addTrack, duplicateSection, emptySection, newProject, newTrack, setPart, setTimeSignature, type Project } from '../state/project';
import { newPerformance } from '../state/performance';
import { chooseSet } from '../state/playing';
import { LIMITS, parseProject } from '../state/schema';
import { patchOf } from './library/assign';
import { layoutSong, renderArrangement } from './arrange';
import { buildMidi, keySignature } from './midi';
import { detectKeyFromNotes, importMidi } from './midiImport';
import { parseMidi } from './midiParse';
import { instrumentGroups, INSTRUMENT_INFO, TRACK_INSTRUMENT_IDS } from './presets';

const write = (p: Project) => parseMidi(buildMidi(renderArrangement(p), p));

/** Hand-written files, to test the reader against something other than our own writer. */
const chunk = (id: string, data: number[]) => [...id].map((c) => c.charCodeAt(0)).concat([data.length >>> 24, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255], data);
const EOT = [0, 0xff, 0x2f, 0];
const smf = (format: number, ppq: number, ...tracks: number[][]) => new Uint8Array([...chunk('MThd', [0, format, 0, tracks.length, ppq >> 8, ppq & 255]), ...tracks.flatMap((t) => chunk('MTrk', [...t, ...EOT]))]);
const vlq = (n: number): number[] => (n < 128 ? [n] : [...vlq(n >> 7).map((b) => b | 128), n & 127]);
const meta = (type: number, ...data: number[]) => [0xff, type, data.length, ...data];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe('buildMidi', () => {
  it('writes one track per sounding part, and can leave the band out', () => {
    const p = setPart(newProject(), 0, '', []);
    const song = setPart(p, 0, p.tracks[0].id, [makeNote({ pitch: 60, start: 0, dur: 480, vel: 90 })]);
    expect(write(song).parts).toHaveLength(4);
    expect(parseMidi(buildMidi(renderArrangement(song), song, { band: false })).parts.map((x) => x.name)).toEqual(['Melody']);
    const quiet = { ...song, playback: { ...song.playback, drumsOn: false } };
    expect(write(quiet).parts.every((x) => x.channel !== 9)).toBe(true);
  });
  it('comes back note for note, with tempo, metre, key and sections', () => {
    let p = { ...setTimeSignature(newProject(), { num: 6, den: 8 }), bpm: 87, tonic: 10, name: 'Été à 東京' };
    p = setPart(p, 0, p.tracks[0].id, [makeNote({ pitch: 60, start: 0, dur: 137, vel: 1 }), makeNote({ pitch: 60, start: 137, dur: 60, vel: 127 }), makeNote({ pitch: 72, start: 700, dur: 1100, vel: 64 })]);
    p = duplicateSection(p, 0);
    const f = write(p);
    expect(f.titles).toEqual(['Été à 東京']);
    expect(f.tempos[0].bpm).toBeCloseTo(87, 3);
    expect(f.timeSigs).toEqual([{ tick: 0, num: 6, den: 8 }]);
    expect(f.keySigs).toEqual([{ tick: 0, sharps: -2, minor: false }]);
    const length = layoutSong(p).segments[1].start;
    expect(f.markers.map((m) => m.tick)).toEqual([0, length]);
    const melody = f.parts.find((x) => x.name === 'Melody')!;
    expect(melody.notes.slice(0, 3).map((n) => [n.tick, n.dur, n.pitch, n.vel])).toEqual([[0, 137, 60, 1], [137, 60, 60, 127], [700, 1100, 72, 64]]);
    expect(melody.notes).toHaveLength(6);
    expect(f.unclosed).toBe(0);
    expect(f.end).toBe(layoutSong(p).total);
  });
  it('sets the instrument before the first note', () => {
    const f = write(newProject());
    const bytes = buildMidi(renderArrangement(newProject()), newProject());
    expect(f.parts.filter((x) => x.channel !== 9).every((x) => x.programs[0].tick === 0)).toBe(true);
    const track = String.fromCharCode(...bytes).split('MTrk')[2];
    expect(track.search(/[\xc0-\xcf]/)).toBeLessThan(track.search(/\x00\x90/));
  });
  it('ends a repeated note before it starts again', () => {
    const base = newProject();
    const p = setPart({ ...base, sections: [emptySection('A')] }, 0, base.tracks[0].id, [makeNote({ pitch: 60, start: 0, dur: 900, vel: 80 }), makeNote({ pitch: 60, start: 480, dur: 900, vel: 80 }), makeNote({ pitch: 60, start: 480, dur: 100, vel: 100 })]);
    expect(write({ ...p, playback: { ...p.playback, drumsOn: false } }).parts[0].notes).toEqual([{ tick: 0, dur: 480, pitch: 60, vel: 80 }, { tick: 480, dur: 900, pitch: 60, vel: 100 }]);
  });
  it('gives 24 tracks their own port and channel, and never the drum channel', () => {
    let p = { ...newProject(), tracks: [] as Project['tracks'] };
    for (let i = 0; i < 24; i++) p = addTrack(p, newTrack(TRACK_INSTRUMENT_IDS[i % TRACK_INSTRUMENT_IDS.length], `T${i}`)) as typeof p;
    let q: Project = p;
    for (const t of p.tracks) q = setPart(q, 0, t.id, [makeNote({ pitch: 60, start: 0, dur: 100, vel: 80 })]);
    const f = write(q);
    const melodic = f.parts.filter((x) => x.name !== 'Drums');
    expect(melodic).toHaveLength(26);
    expect(melodic.every((x) => x.channel !== 9)).toBe(true);
    expect(new Set(melodic.slice(0, 15).map((x) => x.channel)).size).toBe(15);
    expect(new Set(melodic.slice(15).map((x) => x.channel)).size).toBe(11);
  });
  it('writes very long songs', () => {
    const base = newProject();
    let p: Project = { ...base, sections: Array.from({ length: 10 }, (_, i) => emptySection(`S${i}`, 100)) };
    for (let i = 0; i < 10; i++) p = setPart(p, i, base.tracks[0].id, Array.from({ length: 8_000 }, (_, k) => makeNote({ pitch: 30 + (k % 70), start: k * 12, dur: 11, vel: 80 })));
    expect(write(p).parts.find((x) => x.name === 'Melody')!.notes).toHaveLength(80_000);
  }, 60_000);
  it('knows key signatures', () => {
    expect([keySignature(0, 'major'), keySignature(9, 'minor'), keySignature(2, 'major'), keySignature(5, 'major'), keySignature(6, 'major'), keySignature(1, 'minor'), keySignature(2, 'dorian')]).toEqual([0, 0, 2, -1, -6, 4, 0]);
  });
});

describe('parseMidi', () => {
  it('reads running status, note-on with velocity 0, sysex, unknown events and overlaps', () => {
    const f = parseMidi(smf(0, 96, [
      0, ...meta(0x03, ...ascii('Riff')), 0, ...meta(0x7f, 1, 2, 3), 0, 0xf0, 3, 1, 2, 0xf7,
      0, 0xc0, 33, 0, 0x90, 60, 100, 0, 64, 90, 48, 60, 80, 48, 60, 0, ...vlq(200), 60, 0, 0, 64, 0,
    ]));
    expect(f.parts).toHaveLength(1);
    expect(f.parts[0].name).toBe('Riff');
    expect(f.parts[0].programs).toEqual([{ tick: 0, program: 33 }]);
    expect(f.parts[0].notes).toEqual([{ tick: 0, dur: 96, pitch: 60, vel: 100 }, { tick: 0, dur: 296, pitch: 64, vel: 90 }, { tick: 48, dur: 248, pitch: 60, vel: 80 }]);
  });
  it('explains files it cannot read, wherever they are cut', () => {
    const whole = buildMidi(renderArrangement(newProject()), newProject());
    for (const n of [0, 3, 10, 13]) expect(() => parseMidi(whole.slice(0, n))).toThrow(/MIDI file/);
    for (let n = 14; n < whole.length; n += 37) expect(() => { const f = parseMidi(whole.slice(0, n)); if (!f.missingTracks) throw new Error('This MIDI file was not noticed'); }).not.toThrow(/not noticed|undefined|RangeError/);
    expect(() => parseMidi(whole.slice(0, whole.length - 20))).toThrow(/cut short/);
    expect(() => parseMidi(new TextEncoder().encode('<html>not found</html>'))).toThrow(/not a MIDI file/);
    expect(() => parseMidi(smf(2, 96, []))).toThrow(/format 2/);
    expect(() => parseMidi(smf(1, 0, []))).toThrow(/damaged/);
    expect(() => parseMidi(smf(0, 96, [0, 60, 60]))).toThrow(/damaged/);
  });
  it('never fails in an unexplained way on damaged bytes', () => {
    const whole = buildMidi(renderArrangement(newProject()), newProject());
    let x = 1;
    for (let i = 0; i < 200; i++) {
      const b = whole.slice();
      for (let k = 0; k < 4; k++) { x = (x * 48271) % 2147483647; b[x % b.length] = x & 255; }
      try { importMidi(b); } catch (e) { expect((e as Error).message).toMatch(/MIDI file/); }
    }
  }, 60_000);
  it('closes notes that never end and counts them', () => {
    const f = parseMidi(smf(0, 96, [0, 0x90, 60, 100, 96, 0xb0, 7, 90]));
    expect(f.unclosed).toBe(1);
    expect(f.parts[0].notes[0].dur).toBe(96);
  });
});

describe('importMidi', () => {
  const quarter = (ppq: number, pitches: number[]) => pitches.flatMap((p) => [0, 0x90, p, 80, ...vlq(ppq), 0x80, p, 0]);

  it('brings back a song exported from here', () => {
    let p: Project = { ...newProject(), name: 'Round trip', bpm: 98 };
    p = { ...p, playback: { ...p.playback, swing: 0 }, tracks: [{ ...p.tracks[0], instrument: 'strings', volume: 0.5, pan: -0.5 }] };
    p = setPart(p, 0, p.tracks[0].id, [makeNote({ pitch: 67, start: 240, dur: 720, vel: 99 })]);
    p = duplicateSection(p, 0);
    p.sections[1].name = 'Chorus';
    const { project: q, warnings } = importMidi(buildMidi(renderArrangement(p), p), 'x.mid');
    expect([q.name, q.bpm, q.timeSig, q.sections.map((s) => s.name)]).toEqual(['Round trip', 98, p.timeSig, ['Verse', 'Chorus']]);
    const t = q.tracks.find((x) => x.name === 'Melody')!;
    expect([t.instrument, t.volume, t.pan]).toEqual(['strings', 0.5, -0.51]);
    expect(q.sections.map((s) => s.notes[t.id].map((n) => [n.pitch, n.start, n.dur, n.vel]))).toEqual([[[67, 240, 720, 99]], [[67, 240, 720, 99]]]);
    expect(q.playback.drumsOn).toBe(true);
    expect(q.playback.drums).toEqual(p.playback.drums);
    expect(layoutSong(q).total).toBe(layoutSong(p).total);
    expect(warnings.join(' ')).toMatch(/drums became one repeating bar/);
    // Saving and opening it again loses nothing.
    const again = parseProject(JSON.parse(JSON.stringify(q)))!;
    expect(again.sections).toEqual(q.sections);
    expect(again.tracks).toEqual(q.tracks);
  });
  it('keeps the key of each section and every change of tempo', () => {
    const p0 = newProject(), p: Project = {
      ...p0, tonic: 0, mode: 'major', playback: { ...p0.playback, swing: 0 },
      sections: [{ ...p0.sections[0], repeat: 1 }, { ...p0.sections[0], id: 'b', repeat: 1, name: 'Up', key: { tonic: 2, mode: 'minor' } }, { ...p0.sections[0], id: 'c', repeat: 1, name: 'Home' }],
    };
    const one = layoutSong(p).segments[1].start;
    const song = { ...p, tempo: [{ id: 'a', tick: 960, bpm: 90 }, { id: 'b', tick: one, bpm: 132 }] };
    const { project: q, warnings } = importMidi(buildMidi(renderArrangement(song), song));
    expect([q.tonic, q.mode, q.sections.map((s) => s.key)]).toEqual([0, 'major', [undefined, { tonic: 2, mode: 'minor' }, undefined]]);
    expect(q.tempo.map((t) => [t.tick, t.bpm])).toEqual([[960, 90], [one, 132]]);
    expect(warnings.join(' ')).not.toMatch(/tempo|key/);
  });
  it('starts a section where the key changes, and says so when it cannot', () => {
    const bar = 1920, sig = (sharps: number) => meta(0x59, sharps & 255, 0);
    const file = (...notes: number[]) => importMidi(smf(1, PPQ, [0, ...sig(0), ...vlq(bar), ...sig(-3), ...vlq(bar), ...sig(2)], [0, ...notes]));
    const clean = file(0x90, 60, 80, ...vlq(bar), 0x80, 60, 0, 0, 0x90, 62, 80, ...vlq(bar), 0x80, 62, 0, 0, 0x90, 64, 80, ...vlq(bar), 0x80, 64, 0);
    expect(clean.project.sections.map((s) => s.key?.tonic)).toEqual([undefined, 3, 2]);
    const held = file(0x90, 60, 80, ...vlq(bar + 480), 0x80, 60, 0, ...vlq(bar - 480), 0x90, 64, 80, ...vlq(bar), 0x80, 64, 0);
    expect(held.project.sections.map((s) => s.key?.tonic)).toEqual([undefined, 2]);
    expect(held.warnings.join()).toMatch(/1 change of key could not/);
  });
  it('converts other tick resolutions from absolute time, without drift', () => {
    const { project: q } = importMidi(smf(0, 7, Array.from({ length: 200 }, () => [0, 0x90, 60, 80, 1, 0x80, 60, 0]).flat()));
    const notes = Object.values(q.sections[0].notes)[0];
    expect(notes.map((n) => n.start)).toEqual(Array.from({ length: 200 }, (_, i) => Math.round((i * 480) / 7)));
  });
  it('splits a format 0 file into a track per channel', () => {
    const { project: q } = importMidi(smf(0, 480, [0, 0xc1, 40, 0, 0xc2, 35, 0, 0x90, 72, 80, 0, 0x91, 60, 80, 0, 0x92, 36, 80, ...vlq(480), 0x80, 72, 0, 0, 0x81, 60, 0, 0, 0x82, 36, 0]));
    expect(q.tracks.map((t) => [t.name, t.instrument, t.clef])).toEqual([['Track 1', 'piano', 'treble'], ['Violin', 'strings', 'treble'], ['Fretless bass', 'bass', 'bass']]);
  });
  it('says what it had to leave out', () => {
    const { project: q, warnings } = importMidi(smf(1, 480,
      [0, ...meta(0x51, 0x07, 0xa1, 0x20), 0, ...meta(0x58, 3, 2, 24, 8), ...vlq(1440), ...meta(0x51, 0x06, 0x1a, 0x80), ...vlq(1440 * 4), ...meta(0x58, 5, 2, 24, 8)],
      [0, 0xc0, 56, 0, 0xb0, 64, 127, 0, 0xe0, 0, 80, ...quarter(480, [60, 62, 64, 65, 67, 69])],
      [0, 0x99, 36, 100, ...vlq(333), 0x99, 38, 100, ...vlq(100), 0x89, 36, 0, 0, 38, 0],
    ));
    expect([q.bpm, q.timeSig, q.playback.drumsOn]).toEqual([120, { num: 3, den: 4 } satisfies TimeSignature, false]);
    const all = warnings.join('\n');
    expect(q.tempo.map((x) => [x.tick, x.bpm])).toEqual([[1440, 150]]);
    for (const re of [/time signature changes/, /Trumpet plays as Synth lead/, /drums were not imported \(2 hits\)/]) expect(all).toMatch(re);
  });
  it('lines the bars up after a pickup in another metre', () => {
    const { project: q } = importMidi(smf(0, 480, [
      0, ...meta(0x58, 1, 2, 24, 8), 0, 0x90, 60, 80, ...vlq(480), 0x80, 60, 0, 0, ...meta(0x58, 4, 2, 24, 8), ...quarter(480, [62, 64, 65, 67, 69, 71, 72, 60]),
    ]));
    const starts = Object.values(q.sections[0].notes)[0].map((n) => n.start);
    expect(starts.slice(0, 2)).toEqual([1440, 1920]);
    expect(q.timeSig).toEqual({ num: 4, den: 4 });
  });
  it('only cuts sections where nothing is held', () => {
    const bar = barTicks({ num: 4, den: 4 });
    const { project: q, warnings } = importMidi(smf(1, PPQ,
      [0, ...meta(0x06, ...ascii('One')), ...vlq(bar), ...meta(0x06, ...ascii('Two')), ...vlq(bar), ...meta(0x06, ...ascii('Three'))],
      [0, 0x90, 60, 80, ...vlq(bar), 0x80, 60, 0, 0, 0x90, 62, 80, ...vlq(bar + 480), 0x80, 62, 0],
    ));
    expect(q.sections.map((s) => [s.name, s.bars])).toEqual([['One', 1], ['Two', 2]]);
    // The one under the held note stays a marker.
    expect(q.markers.map((m) => [m.tick, m.name])).toEqual([[2 * bar, 'Three']]);
    expect(warnings.join()).not.toMatch(/marker/);
  });
  it('keeps as many tracks as fit, the busiest first, and names the rest', () => {
    const tracks = Array.from({ length: LIMITS.tracks + 3 }, (_, i) => [0, ...meta(0x03, ...ascii(`Part ${i}`)), ...quarter(120, i < 3 ? [60] : [60, 62])]);
    const { project: q, warnings } = importMidi(smf(1, 120, ...tracks));
    expect(q.tracks).toHaveLength(LIMITS.tracks);
    expect(warnings.join()).toMatch(/Left out: Part 0, Part 1, Part 2 \(3 notes\)/);
  });
  it('finds the key', () => {
    const scale = (root: number, steps: number[]) => [...steps, 0].map((s, i) => ({ pitch: 60 + root + s, dur: i % 7 === 0 ? 960 : 240 }));
    expect(detectKeyFromNotes(scale(7, [0, 2, 4, 5, 7, 9, 11]))).toEqual({ tonic: 7, mode: 'major' });
    expect(detectKeyFromNotes([])).toBeNull();
    const signed = importMidi(smf(0, 480, [0, ...meta(0x59, 0xfd, 1), ...quarter(480, [60])])).project;
    expect([signed.tonic, signed.mode]).toEqual([0, 'minor']);
  });
});

describe('instrument list', () => {
  it('puts every instrument in one group, and old songs still open', () => {
    const ids = instrumentGroups().flatMap((g) => g.items.map((i) => i.id));
    expect([...ids].sort()).toEqual([...TRACK_INSTRUMENT_IDS].sort());
    expect(instrumentGroups(true).flatMap((g) => g.items.map((i) => i.id as string))).not.toContain('synthbass');
    for (const { range: [lo, hi], gm } of Object.values(INSTRUMENT_INFO)) { expect(lo).toBeLessThan(hi); expect(gm).toBeLessThan(128); }
    const old = { ...newProject(), schemaVersion: 2, tracks: [{ id: 'a', name: 'x', instrument: 'guitar-jazz' }] };
    expect(parseProject(old)?.tracks[0].instrument).toBe('guitar-jazz');
  });
});

describe('faults found in review', () => {
  it('reads a file full of notes that never end without slowing to a halt', () => {
    const on = Array.from({ length: 100_000 }, () => [0, 0x90, 60, 90]).flat();
    const t = performance.now();
    expect(parseMidi(smf(0, 480, on)).unclosed).toBe(100_000);
    expect(performance.now() - t).toBeLessThan(2000);
  });
  it('swings from the start of every bar, also when a bar is an odd number of sixteenths', () => {
    let p = setTimeSignature(newProject(), { num: 7, den: 16 });
    const bar = barTicks(p.timeSig);
    p = setPart({ ...p, playback: { ...p.playback, swing: 0.6, drumsOn: false }, sections: [{ ...p.sections[0], chords: [], bars: 2 }] }, 0, p.tracks[0].id, [0, 120, bar, bar + 120, bar + 240].map((start) => makeNote({ pitch: 60, start, dur: 60, vel: 90 })));
    const at = renderArrangement(p).notes.filter((n) => n.channel === p.tracks[0].id).map((n) => n.tick);
    expect(at[1]).toBeGreaterThan(120);
    expect([at[2], at[3] - bar, at[4]]).toEqual([bar, at[1], bar + 240]);
  });
  it('walks the bass through the notes of a diminished chord', () => {
    const p = newProject();
    const one: Project = { ...p, playback: { ...p.playback, bass: 'walk', swing: 0 }, sections: [{ ...p.sections[0], chords: [{ id: 'c', root: 11, quality: 'dim', beats: 4 }] }] };
    const line = renderArrangement(one).notes.filter((n) => n.channel === 'bass').map((n) => n.pitch % 12);
    expect(line.slice(0, 3)).toEqual([11, 2, 5]);
  });
});

describe('a film cue', () => {
  const sound = (id: string) => SOUNDS.find((s) => s.id === id)!.patch;
  /** Two bars played twice, with a hit point in the middle of the second pass. */
  function cue(): Project {
    const ids = ['horn', 'violin', 'flute', 'timpani', 'trumpet', 'harp', 'kit-orchestra'], tracks = ids.map((id) => ({ ...newTrack('piano', id), patch: sound(id) }));
    const p = { ...newProject(), tracks, sections: [{ ...emptySection('Theme', 2), repeat: 2 }], markers: [{ id: 'm', tick: 3 * 1920 + 960, name: 'Hit: door slams' }] };
    return tracks.reduce<Project>((q, t) => setPart(q, 0, t.id, [makeNote({ vel: 90, pitch: 60, start: 0, dur: 480 })]), p);
  }
  it('names the instruments of the library, and writes a kit as drums', () => {
    const p = cue(), f = parseMidi(buildMidi(renderArrangement(p), p, { band: false }));
    expect(f.parts.map((x) => [x.name, x.channel === 9 ? 'drums' : x.programs[0].program])).toEqual([['horn', 60], ['violin', 40], ['flute', 73], ['timpani', 47], ['trumpet', 56], ['harp', 46], ['kit-orchestra', 'drums']]);
  });
  it('carries the markers beside the names of the sections, and reads them back', () => {
    const p = cue(), bytes = buildMidi(renderArrangement(p), p, { band: false });
    expect(parseMidi(bytes).markers).toEqual([{ tick: 0, text: 'Theme' }, { tick: 2 * 1920, text: 'Theme' }, { tick: 3 * 1920 + 960, text: 'Hit: door slams' }]);
    const { project: q, warnings } = importMidi(bytes);
    expect(q.sections.map((s) => s.name)).toEqual(['Theme', 'Theme']);
    expect(q.markers.map((m) => [m.tick, m.name])).toEqual([[3 * 1920 + 960, 'Hit: door slams']]);
    expect(warnings.join()).not.toMatch(/marker/);
  });
});

describe('recorded instruments in a file', () => {
  const song = () => { const p = newProject(), note = makeNote({ pitch: 38, start: 0, dur: 240, vel: 90 }); return { ...p, performance: newPerformance(1), tracks: [{ ...newTrack('piano', 'Kit'), id: 'kit', patch: patchOf('kit-virtuosity') }, { ...newTrack('piano', 'Solo'), id: 'solo', patch: patchOf('trumpet') }], sections: [{ ...p.sections[0], notes: { kit: [note], solo: [note] } }] }; };
  /** Channel and programme of a part. */
  const part = (p: Project, name: RegExp) => { const t = write(p).parts.find((x) => name.test(x.name))!; return { channel: t.channel, program: t.programs[0]?.program }; };
  it('puts a kit on the channel for drums, and names the programme of every other set', () => {
    expect(part(song(), /^Kit/)).toEqual({ channel: 9, program: undefined });
    expect(part(song(), /^Solo/).program).toBe(56);
    expect(part(song(), /^Solo/).channel).not.toBe(9);
  });
  it('writes the band with the instruments that were chosen for it', () => {
    const p = chooseSet(chooseSet(song(), 'chords', 'harp'), 'bass', 'bass-upright');
    expect(part(p, /^Chords \(Concert harp\)/).program).toBe(46);
    expect(part(p, /^Bass/).program).toBe(32);
  });
});
