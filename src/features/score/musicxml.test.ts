import { DOMParser } from 'linkedom';
import { beforeAll, describe, expect, it } from 'vitest';
import { newProject, newTrack, sectionTicks, type Project } from '../../state/project';
import { QUALITIES, uid, type Quality } from '../../music/theory';
import type { TimeSignature } from '../../music/timing';
import { SOUNDS } from '../../audio/instruments/presets';
import { TRACK_INSTRUMENT_IDS } from '../../audio/presets';
import { readImportFile } from '../io/importFile';
import { exportMusicXml, importMusicXml, importMusicXmlDetailed } from './musicxml';

beforeAll(() => { (globalThis as { DOMParser?: unknown }).DOMParser = DOMParser; });

const note = (pitch: number, start: number, dur: number, vel = 90) => ({ id: uid(), pitch, start, dur, vel });
const chord = (root: number, quality: Quality, beats: number, bass?: number) => ({ id: uid(), root, quality, beats, ...(bass === undefined ? {} : { bass }) });

function song(): Project {
  const melody = { ...newTrack('piano', 'Melody & <lead>'), pan: -0.5 }, guitar = newTrack('guitar-clean', 'Gtr'), bass = newTrack('bass', 'Low');
  return {
    ...newProject(), name: 'Fish & "Chips" <live>', tonic: 9, mode: 'minor', bpm: 97, tracks: [melody, guitar, bass],
    sections: [
      { id: uid(), name: 'Verse', repeat: 3, bars: 2, chords: [chord(9, 'm7', 4), chord(5, 'maj7', 2, 9), chord(4, '7b9', 2)], notes: {
        [melody.id]: [note(69, 0, 480, 110), note(68, 480, 240), note(69, 720, 240), note(72, 960, 1440), note(76, 2400, 160), note(77, 2560, 160), note(76, 2720, 160), note(81, 2880, 960)],
        [guitar.id]: [note(45, 0, 1920), note(60, 0, 480), note(64, 0, 480), note(62, 480, 960), note(66, 480, 960)],
        [bass.id]: [note(33, 0, 720), note(28, 720, 60)],
      } },
      { id: uid(), name: 'Verse', repeat: 1, bars: 4, chords: [chord(2, 'm', 4), chord(7, '', 3.5)], notes: { [melody.id]: [note(74, 6000, 360)] } },
      { id: uid(), name: 'Coda', repeat: 1, bars: 1, chords: [chord(9, 'm', 4), chord(9, 'm', 2)], notes: {} },
    ],
  };
}

const shape = (p: Project) => ({
  name: p.name, tonic: p.tonic, mode: p.mode, bpm: p.bpm, timeSig: p.timeSig,
  tracks: p.tracks.map((t) => [t.name, t.instrument, t.clef, Math.round(t.volume * 100), Math.round(t.pan * 90)]),
  sections: p.sections.map((s) => ({
    name: s.name, repeat: s.repeat, bars: s.bars, chords: s.chords.map((c) => [c.root, c.quality, c.beats, c.bass]),
    notes: p.tracks.map((t) => (s.notes[t.id] ?? []).map((n) => [n.pitch, n.start, n.dur, n.vel]).sort((a, b) => a[1] - b[1] || a[0] - b[0])),
  })),
});

const HEAD = '<?xml version="1.0"?><!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">';
const score = (measures: string, list = '<score-part id="P1"><part-name>Flute</part-name></score-part>') => `${HEAD}<score-partwise version="4.0"><part-list>${list}</part-list><part id="P1">${measures}</part></score-partwise>`;
const ATT = '<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
const N = (step: string, octave: number, dur: number, extra = '', before = '') => `<note>${before}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${dur}</duration>${extra}</note>`;
const notesOf = (p: Project, section = 0, track = 0) => (p.sections[section].notes[p.tracks[track].id] ?? []).map((n) => [n.pitch, n.start, n.dur]);

describe('round trip', () => {
  it('keeps notes, chords, key, tempo, metre, repeats, tracks and names', () => {
    const p = song();
    const { project, warnings } = importMusicXmlDetailed(exportMusicXml(p));
    expect(shape(project)).toEqual(shape(p));
    expect(warnings).toEqual([]);
  });

  it.each([[6, 8], [7, 8], [3, 4], [2, 2], [5, 4]] as const)('works in %i/%i', (num, den) => {
    const ts = { num, den } as TimeSignature;
    const p = song();
    p.timeSig = ts;
    p.sections = [{ ...p.sections[0], chords: [chord(0, '', (num * 4) / den), chord(7, '7', (num * 4) / den)] }];
    const back = importMusicXml(exportMusicXml(p));
    expect(back.timeSig).toEqual(ts);
    // The written score ends with the section, so a note that rings past the end comes back shortened.
    const end = sectionTicks(p.sections[0], ts);
    const heard = { ...p, sections: p.sections.map((s) => ({ ...s, notes: Object.fromEntries(Object.entries(s.notes).map(([k, v]) => [k, v.map((n) => ({ ...n, dur: Math.min(n.dur, end - n.start) }))])) })) };
    expect(shape(back).sections[0].notes).toEqual(shape(heard).sections[0].notes);
    expect(shape(back).sections[0].chords).toEqual(shape(p).sections[0].chords);
  });

  it('keeps a change of metre from one section to the next', () => {
    const p = song();
    p.sections[1] = { ...p.sections[1], repeat: 2, bars: 2, timeSig: { num: 3, den: 4 }, chords: [chord(2, 'm', 3), chord(7, '', 3)], notes: { [p.tracks[0].id]: [note(74, 1440, 360)] } };
    const xml = exportMusicXml(p), { project, warnings } = importMusicXmlDetailed(xml);
    // Written where it changes and where it changes back, in each part.
    expect(xml.match(/<beats>/g)).toHaveLength(3 * p.tracks.length);
    expect(project.sections.map((s) => s.timeSig)).toEqual([undefined, { num: 3, den: 4 }, undefined]);
    expect(shape(project)).toEqual(shape(p));
    expect(warnings).toEqual([]);
  });

  it('keeps the key of a section, how its beats are grouped, and every change of tempo', () => {
    const p = song();
    p.sections[1] = { ...p.sections[1], repeat: 2, bars: 2, key: { tonic: 3, mode: 'major' }, timeSig: { num: 7, den: 8, groups: [3, 2, 2] }, chords: [chord(3, '', 3.5), chord(10, '', 3.5)], notes: {} };
    const last = sectionTicks(p.sections[0], p.timeSig) * 3 + sectionTicks(p.sections[1], p.timeSig) * 2;
    p.tempo = [{ id: 'a', tick: 720, bpm: 80 }, { id: 'b', tick: 1920, bpm: 97 }, { id: 'c', tick: last, bpm: 60 }, { id: 'd', tick: last + 960, bpm: 90, glide: true }];
    const xml = exportMusicXml(p), { project, warnings } = importMusicXmlDetailed(xml);
    expect(xml).toContain('<key><fifths>-3</fifths><mode>major</mode></key><time><beats>3+2+2</beats><beat-type>8</beat-type></time>');
    expect(project.sections.map((s) => [s.key, s.timeSig])).toEqual([[undefined, undefined], [{ tonic: 3, mode: 'major' }, { num: 7, den: 8, groups: [3, 2, 2] }], [undefined, undefined]]);
    // The first section plays three times, and paper says the same each time.
    const bars = 3840, first = [0, 1, 2].flatMap((k) => [[k * bars + 720, 80, false], [k * bars + 1920, 97, false]]);
    expect(project.tempo.map((x) => [x.tick, x.bpm, !!x.glide])).toEqual([...first, [last, 60, false], [last + 960, 90, true]]);
    expect(warnings).toEqual([]);
  });

  it('keeps every instrument', () => {
    const p = { ...newProject(), tracks: TRACK_INSTRUMENT_IDS.map((id) => newTrack(id, `My ${id}`)) };
    p.sections = [{ ...p.sections[0], notes: Object.fromEntries(p.tracks.map((t) => [t.id, [{ id: uid(), pitch: 60, start: 0, dur: 480, vel: 90 }]])) }];
    const xml = exportMusicXml(p);
    expect(xml).not.toMatch(/undefined|NaN/);
    expect(importMusicXml(xml).tracks.map((t) => [t.name, t.instrument, t.clef])).toEqual(p.tracks.map((t) => [t.name, t.instrument, t.clef]));
  });
  it('keeps every chord quality on every root', () => {
    const p = { ...song(), tracks: [] };
    const all = Object.keys(QUALITIES) as Quality[];
    p.sections = Array.from({ length: 12 }, (_, root) => ({ id: uid(), name: `S${root}`, repeat: 1, bars: 1, notes: {}, chords: all.map((q) => chord(root, q, 4, q === '' ? (root + 4) % 12 : undefined)) }));
    const back = importMusicXml(exportMusicXml(p));
    expect(back.sections.map((s) => s.chords.map((c) => [c.root, c.quality, c.bass]))).toEqual(p.sections.map((s) => s.chords.map((c) => [c.root, c.quality, c.bass])));
    expect(back.tracks).toEqual([]);
  });
});

describe('export', () => {
  it('is well-formed, escaped and complete', () => {
    const xml = exportMusicXml(song());
    expect(xml).toContain('<work-title>Fish &amp; &quot;Chips&quot; &lt;live&gt;</work-title>');
    expect(xml).toContain('<repeat direction="backward" times="3"/>');
    expect(xml).toContain('<clef-octave-change>-1</clef-octave-change>');
    expect(xml).toContain('<sound tempo="97"/>');
    expect(xml.match(/<measure /g)).toHaveLength(8 * 3);
    // Every opening tag has its closing one.
    const depth: string[] = [];
    for (const [, close, tag, self] of xml.matchAll(/<(\/?)([a-z][\w-]*)[^>]*?(\/?)>/g)) { if (self) continue; if (close) expect(depth.pop()).toBe(tag); else depth.push(tag); }
    expect(depth).toEqual([]);
  });
  it('drops characters XML forbids', () => {
    expect(exportMusicXml({ ...song(), name: 'a\u0000b\u0007c' })).toContain('<work-title>abc</work-title>');
  });
});

describe('import', () => {
  it('reaches the import dialog with its warnings and a name', async () => {
    const xml = score(`<measure number="1">${ATT}<harmony><root><root-step>C</root-step></root><kind>Tristan</kind></harmony>${N('C', 5, 8)}</measure>`);
    const direct = importMusicXmlDetailed(xml);
    expect(direct.warnings.length).toBeGreaterThan(0);
    const read = await readImportFile(new File([xml], 'My tune.musicxml'));
    expect([read.kind, read.songs[0].name]).toEqual(['musicxml', 'My tune']);
    expect(read.warnings).toEqual(direct.warnings);
    expect(notesOf(read.songs[0])).toEqual([[72, 0, 1920]]);
  });
  it('reads chords, voices, ties and tuplets', () => {
    const p = importMusicXml(score(`<measure number="1">${ATT}${N('C', 5, 4)}${N('E', 5, 4, '', '<chord/>')}${N('D', 5, 4, '<tie type="start"/>')}<backup><duration>8</duration></backup><forward><duration>2</duration></forward>${N('G', 3, 6, '<voice>2</voice>')}</measure><measure number="2">${N('D', 5, 2, '<tie type="stop"/>')}</measure>`));
    expect(notesOf(p)).toEqual([[72, 0, 960], [76, 0, 960], [55, 480, 1440], [74, 960, 1440]]);
  });

  it('turns transposing instruments and their key into sounding pitch', () => {
    const p = importMusicXml(score(`<measure number="1"><attributes><divisions>1</divisions><key><fifths>2</fifths><mode>major</mode></key><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>${N('D', 5, 4)}</measure>`));
    expect(p.tonic).toBe(0);
    expect(notesOf(p)).toEqual([[72, 0, 1920]]);
  });

  it('makes a track of every staff', () => {
    const { project, warnings } = importMusicXmlDetailed(score(`<measure number="1"><attributes><divisions>1</divisions><staves>2</staves><clef number="1"><sign>G</sign></clef><clef number="2"><sign>F</sign></clef></attributes>${N('C', 5, 4, '<staff>1</staff>')}<backup><duration>4</duration></backup>${N('C', 3, 4, '<staff>2</staff>')}</measure>`));
    expect(project.tracks.map((t) => [t.name, t.clef])).toEqual([['Flute (1)', 'treble'], ['Flute (2)', 'bass']]);
    expect([notesOf(project, 0, 0), notesOf(project, 0, 1)]).toEqual([[[72, 0, 1920]], [[48, 0, 1920]]]);
    expect(warnings).toHaveLength(1);
  });

  const M = (step: string, before = '', after = '') => `<measure>${before}${N(step, 4, 8)}${after}</measure>`;
  const FWD = '<barline location="left"><repeat direction="forward"/></barline>';
  const BACK = (t = '') => `<barline location="right"><repeat direction="backward"${t}/></barline>`;
  it('keeps simple repeats and writes out different endings', () => {
    const simple = importMusicXml(score(M('C', ATT) + M('D', FWD) + M('E', '', BACK(' times="4"')) + M('F')));
    expect(simple.sections.map((s) => [s.repeat, s.bars])).toEqual([[1, 1], [4, 2], [1, 1]]);
    const end = (n: string, type: string, rep = '') => `<barline><ending number="${n}" type="${type}"/>${rep}</barline>`;
    const { project, warnings } = importMusicXmlDetailed(score(M('C', ATT) + M('D', end('1', 'start'), end('1', 'stop', '<repeat direction="backward"/>')) + M('E', end('2', 'start'), end('2', 'stop')) + M('F')));
    expect(project.sections.flatMap((_, i) => notesOf(project, i).map((x) => x[0]))).toEqual([60, 62, 60, 64, 65]);
    expect(warnings.join()).toMatch(/different endings/);
  });

  it('pads a pickup and says so', () => {
    const { project, warnings } = importMusicXmlDetailed(score(`<measure number="0" implicit="yes">${ATT}${N('G', 4, 2)}</measure>${M('C')}`));
    expect(notesOf(project)).toEqual([[67, 1440, 480], [60, 1920, 1920]]);
    expect(warnings.join()).toMatch(/pickup/);
  });

  it('reads tempo from a metronome mark with a dotted beat', () => {
    const p = importMusicXml(score(`<measure>${ATT}<direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>80</per-minute></metronome></direction-type></direction>${N('C', 4, 8)}</measure>`));
    expect(p.bpm).toBe(120);
  });

  it('warns about what it leaves out', () => {
    const { warnings, project } = importMusicXmlDetailed(score(`<measure>${ATT}<note><grace/><pitch><step>C</step><octave>4</octave></pitch></note><note><unpitched/><duration>8</duration></note></measure><measure><attributes><time><beats>3</beats><beat-type>4</beat-type></time><key><fifths>3</fifths></key></attributes>${N('C', 4, 6)}</measure>`));
    expect(warnings.join(' ')).toMatch(/Grace notes/);
    expect(project.sections.map((s) => s.key)).toEqual([undefined, { tonic: 9, mode: 'major' }]);
    expect(warnings.join(' ')).toMatch(/percussion/);
  });

  it.each([
    ['<beats>2</beats><beat-type>4</beat-type><beats>3</beats><beat-type>8</beat-type>', { num: 7, den: 8, groups: [2, 2, 3] }],
    ['<beats>3+2</beats><beat-type>8</beat-type>', { num: 5, den: 8, groups: [3, 2] }],
    ['<beats>3+2</beats><beat-type>4</beat-type>', { num: 5, den: 4 }],
    ['<beats>7</beats><beat-type>16</beat-type>', { num: 7, den: 16 }],
  ])('reads the metre %s', (xml, ts) => {
    const { project, warnings } = importMusicXmlDetailed(score(`<measure number="1"><attributes><divisions>4</divisions><time>${xml}</time></attributes>${N('C', 5, 4)}</measure>`));
    expect(project.timeSig).toEqual(ts);
    expect(warnings).toEqual([]);
  });

  it('refuses what is not a score it can read', () => {
    expect(() => importMusicXml('PK\u0003\u0004')).toThrow(/compressed/);
    expect(() => importMusicXml(`${HEAD.replace('partwise', 'timewise')}<score-timewise/>`)).toThrow(/timewise/);
    expect(() => importMusicXml('<html></html>')).toThrow(/not a MusicXML/);
    expect(() => importMusicXml('<!DOCTYPE x [<!ENTITY a "b">]><score-partwise/>')).toThrow(/entities/);
    expect(() => importMusicXml(score(''))).toThrow(/no bars/);
    expect(() => importMusicXml(' '.repeat(24_000_001))).toThrow(/too large/);
  });
});

describe('faults found in review', () => {
  it('keeps a tie whole when another voice plays the same pitch', () => {
    const p = song();
    const id = p.tracks[0].id;
    const notes = [note(60, 960, 2880), note(60, 0, 480), note(64, 0, 480)];
    const one: Project = { ...p, tracks: [p.tracks[0]], sections: [{ ...p.sections[0], chords: [], bars: 2, repeat: 1, notes: { [id]: notes } }], timeSig: { num: 4, den: 4 } };
    expect(notesOf(importMusicXml(exportMusicXml(one))).sort((a, b) => a[1] - b[1] || a[0] - b[0])).toEqual([[60, 0, 480], [64, 0, 480], [60, 960, 2880]]);
    const tie = (type: string) => `<tie type="${type}"/>`;
    const V = (step: string, dur: number, voice: number, extra = '') => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${dur}</duration>${extra}<voice>${voice}</voice></note>`;
    const back = '<backup><duration>8</duration></backup>';
    const xml = score(`<measure number="1">${ATT}<note><rest/><duration>4</duration><voice>1</voice></note>${V('C', 4, 1, tie('start'))}${back}${V('C', 2, 2)}</measure><measure number="2">${V('C', 8, 1, tie('stop'))}</measure>`);
    expect(notesOf(importMusicXml(xml)).sort((a, b) => a[1] - b[1])).toEqual([[60, 0, 480], [60, 960, 2880]]);
  });
  it('does not fill the memory for a chord of absurd length', () => {
    const xml = score(`<measure number="1">${ATT}<harmony><root><root-step>C</root-step></root><kind>major</kind></harmony>${N('C', 4, 10_000_000_000)}</measure>`);
    const t = performance.now();
    try { importMusicXml(xml); } catch { /* refusing it is fine */ }
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe('a film cue', () => {
  it('names the instruments of the library and the markers, also one in a later pass of a repeat', () => {
    const tracks = ['horn', 'violin', 'kit-orchestra'].map((id) => ({ ...newTrack('piano', id), patch: SOUNDS.find((s) => s.id === id)!.patch }));
    const p: Project = { ...newProject(), tracks, sections: [{ id: uid(), name: 'Theme', repeat: 2, bars: 2, chords: [], notes: { [tracks[0].id]: [note(60, 0, 480)] } }], markers: [{ id: 'a', tick: 0, name: 'Start' }, { id: 'b', tick: 1920 + 960, name: 'Hit: <door> slams' }, { id: 'c', tick: 2 * 1920 + 480, name: 'Cut' }] };
    const xml = exportMusicXml(p), doc = new DOMParser().parseFromString(xml, 'text/xml') as unknown as Document;
    expect([...doc.querySelectorAll('score-part')].map((e) => ['instrument-name', 'midi-program', 'midi-channel'].map((t) => e.querySelector(t)!.textContent))).toEqual([['Synth French horn', '61', '1'], ['Synth solo violin', '41', '2'], ['Concert percussion', '1', '10']]);
    const words = [...doc.querySelectorAll('direction')].filter((e) => e.querySelector('words')).map((e) => [e.parentElement!.getAttribute('number'), e.querySelector('offset')?.textContent ?? '0', e.querySelector('words')!.textContent]);
    expect(words).toEqual([['1', '0', 'Start'], ['1', '480', 'Cut (2nd time)'], ['2', '960', 'Hit: <door> slams']]);
    // Text over the staff does not begin a section when the file is read.
    expect(importMusicXml(xml).sections.map((s) => [s.name, s.repeat])).toEqual([['Theme', 2]]);
  });
});
