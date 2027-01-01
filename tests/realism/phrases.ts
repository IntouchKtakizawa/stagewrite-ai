// Short phrases that show what each family of instruments does, to be rendered before and after a change to the
// sounds. All of the music was written for this. Ids name the files: never rename one, or it cannot be compared.
//
// Most solo phrases end with the same study on one key: four equal strokes, four strokes from soft to hard, and a
// long note. It is there to be measured: whether a repeated note is the same sound each time, whether the sound
// changes with the stroke, and how it dies away.
import { SOUNDS } from '../../src/audio/instruments/presets/index';
import { DRUM_VOICES, INSTRUMENT_INFO, isSampled, type ChordInstrument, type CompStyle, type DrumPattern, type DrumVoice, type InstrumentId } from '../../src/audio/presets';
import type { Chord, Quality } from '../../src/music/theory';
import { PPQ } from '../../src/music/timing';
import { CONTROL, emptyProject, newTrack, type ControlPoint, type Project, type Section, type Track } from '../../src/state/project';

export type Family =
  | 'Acoustic guitar' | 'Electric guitar' | 'Grand piano' | 'Electric piano' | 'Upright and felt piano' | 'Bass' | 'Strings' | 'Brass' | 'Woodwind'
  | 'Organ' | 'Harp' | 'Mallets and bells' | 'Drum kit' | 'Hand percussion' | 'Electronic control' | 'Arrangement';
export interface Phrase {
  id: string;
  family: Family;
  /** What plays it in the app as it is now: a built-in instrument, the id of a sound of the library, or several. */
  sound: string;
  project: () => Project;
  /** What a later version changes in the song to play it with its new sounds. Without it, the song stays as it is. */
  upgrade?: (project: Project) => Project;
}

// ---------- writing notes ----------

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function pitchOf(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`"${name}" is not a note`);
  return STEPS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
}
interface Played { pitch: number; start: number; dur: number; vel: number }
/**
 * Notes one after the other: `C4+E4/2@90` is a chord of two beats at velocity 90, and `-/1` a rest. A length or
 * velocity that is left out is that of the note before. `hold` is the share of its length that a key is down.
 */
function line(text: string, { at = 0, hold = 0.92 }: { at?: number; hold?: number } = {}): Played[] {
  const out: Played[] = [];
  let beat = at, beats = 1, vel = 84;
  for (const word of text.trim().split(/\s+/)) {
    const m = /^([^/@]+)(?:\/([\d.]+))?(?:@(\d+))?$/.exec(word);
    if (!m) throw new Error(`"${word}" cannot be read`);
    if (m[2]) beats = Number(m[2]);
    if (m[3]) vel = Number(m[3]);
    if (m[1] !== '-') for (const name of m[1].split('+')) out.push({ pitch: /^\d+$/.test(name) ? Number(name) : pitchOf(name), start: Math.round(beat * PPQ), dur: Math.round(beats * hold * PPQ), vel });
    beat += beats;
  }
  return out;
}
/** Four equal strokes, four from soft to hard, a rest of one stroke, and a note of four beats. */
const study = (key: string, at: number, step = 1) => [
  ...line(`${key}/${step}@88 ${key} ${key} ${key} ${key}@28 ${key}@58 ${key}@90 ${key}@122`, { at, hold: 0.5 }),
  ...line(`${key}/4@88`, { at: at + step * 9 }),
];

// ---------- writing songs ----------

interface Part { name: string; /** A built-in instrument, or the id of a sound of the library. */ sound: string; notes: Played[]; volume?: number; pan?: number; controls?: ControlPoint[] }
const isBuiltIn = (sound: string): sound is InstrumentId => Object.hasOwn(INSTRUMENT_INFO, sound);
function soundOf(id: string) {
  const s = SOUNDS.find((x) => x.id === id);
  // The app plays a plain sound for one it does not know. Here that would be measured as something it is not.
  if (!s) throw new Error(`There is no sound "${id}"`);
  return s;
}
/** Whether what is heard began as a file or is calculated. Says nothing about the quality of either. */
export function madeOf(sound: string): 'samples' | 'synthesised' | 'mixed' {
  if (isBuiltIn(sound)) return isSampled(sound) ? 'samples' : 'synthesised';
  const { patch } = soundOf(sound);
  return patch.type === 'samples' ? 'samples' : sound === 'kit-recorded' ? 'mixed' : 'synthesised';
}

const chord = (root: string, quality: Quality = '', beats = 4, i = 0): Chord => ({ id: `chord-${i}`, root: pitchOf(`${root}4`) % 12, quality, beats });
/** `A:m7/2 D:7` as chords of two beats and of a bar. */
const harmony = (text: string) => text.trim().split(/\s+/).map((w, i) => { const [name, beats] = w.split('/'), [root, quality = ''] = name.split(':'); return chord(root, quality as Quality, beats ? Number(beats) : 4, i); });

function song(name: string, bpm: number, bars: number, parts: Part[], more: Partial<Project> & { chords?: Chord[] } = {}): Project {
  const { chords = [], ...rest } = more, empty = emptyProject();
  const tracks = parts.map((x): Track => {
    const own = isBuiltIn(x.sound) ? null : soundOf(x.sound), plain = newTrack(isBuiltIn(x.sound) ? x.sound : 'piano', x.name);
    return { ...plain, id: `part-${x.name}`, volume: x.volume ?? 0.8, pan: x.pan ?? 0, patch: own?.patch ?? null, kind: own?.drums ? 'drum' : 'instrument' };
  });
  const section: Section = {
    id: 'phrase', name: 'Phrase', chords, repeat: 1, bars,
    notes: Object.fromEntries(parts.map((x) => [`part-${x.name}`, x.notes.map((n, i) => ({ ...n, id: `${x.name}-${i}` })).sort((a, b) => a.start - b.start)])),
    controls: Object.fromEntries(parts.filter((x) => x.controls).map((x) => [`part-${x.name}`, x.controls!])),
  };
  return { ...empty, id: 'realism', name, bpm, tracks, sections: [section], ...rest };
}
const solo = (id: string, family: Family, sound: string, bpm: number, bars: number, notes: Played[], controls?: ControlPoint[]): Phrase =>
  ({ id, family, sound, project: () => song(id, bpm, bars, [{ name: 'solo', sound, notes, controls }]) });

/** The sustain pedal: up at the start of each of these beats, and down again just after. Up for good at `until`. */
const pedal = (beats: number[], until: number): ControlPoint[] => [
  ...beats.flatMap((b) => [{ tick: b * PPQ, control: CONTROL.sustain, value: 0 }, { tick: b * PPQ + PPQ / 8, control: CONTROL.sustain, value: 1 }]),
  { tick: until * PPQ, control: CONTROL.sustain, value: 0 },
];

const beat = (rows: Partial<Record<DrumVoice, string>>): DrumPattern =>
  Object.fromEntries(DRUM_VOICES.map((v) => [v, (rows[v] ?? '.'.repeat(16)).replace(/\s/g, '').split('').map((c) => c === 'x')])) as DrumPattern;
const band = (p: Project, channels: Project['band'], playback: Partial<Project['playback']>): Project => ({ ...p, band: channels, playback: { ...p.playback, drumsOn: channels.includes('drums'), bass: 'off', swing: 0, humanize: true, ...playback } });
const comping = (id: string, family: Family, instrument: ChordInstrument, comp: CompStyle, bpm: number, chords: string): Phrase =>
  ({ id, family, sound: instrument, project: () => band(song(id, bpm, 4, [], { chords: harmony(chords) }), ['chords'], { instrument, comp }) });

/** Strokes on pads: each row is a key and a bar of sixteenths, where a digit is a velocity from 1 to 9. */
const pads = (bars: number, rows: [number, string][]): Played[] => rows.flatMap(([pitch, text]) => {
  const marks = text.replace(/\s/g, '').split('');
  if (marks.length % 16) throw new Error(`"${text}" is not whole bars`);
  return Array.from({ length: bars * 16 }, (_, i) => ({ i, v: Number(marks[i % marks.length]) })).filter((x) => x.v > 0).map(({ i, v }) => ({ pitch, start: (i * PPQ) / 4, dur: PPQ / 8, vel: v * 14 }));
});

// ---------- the phrases ----------

export const PHRASES: readonly Phrase[] = [
  // Repeated bars, so that the same stroke comes back.
  comping('guitar-strum-nylon', 'Acoustic guitar', 'guitar-nylon', 'strum', 100, 'G G E:m7 C:add9'),
  comping('guitar-strum-clean', 'Electric guitar', 'guitar-clean', 'strum', 96, 'D D B:m G:maj7'),
  solo('guitar-finger-nylon', 'Acoustic guitar', 'guitar-nylon', 120, 6, [
    ...line('A2/0.5@86 E3@62 C4@70 E4@80 B3@66 C4@62 E3@58 C4@64 F2@84 C3@60 A3@68 E4@82 G4@76 E4@64 A3@60 C4@62', { hold: 1.6 }), ...study('A3', 9),
  ]),
  solo('guitar-finger-steel', 'Acoustic guitar', 'gtr-steel', 120, 6, [
    ...line('D3/0.5@86 A3@62 D4@70 F#4@82 E4@74 D4@62 A3@58 D4@64 G2@86 D3@60 B3@68 D4@74 A4@84 G4@70 D4@62 B3@60', { hold: 1.6 }), ...study('D4', 9),
  ]),
  solo('guitar-rhythm-rock', 'Electric guitar', 'guitar-distortion', 120, 6, [
    ...line('E2+B2+E3/1@112 E2+B2/0.5@74 E2+B2@70 G2+D3+G3/1@110 E2+B2/0.5@74 A2+E3+A3/1.5@114 -/0.5 C3+G3+C4/1@112 D3+A3+D4/1@116', { hold: 0.8 }), ...study('A2+E3', 9),
  ]),
  solo('guitar-lead', 'Electric guitar', 'guitar-overdrive', 120, 6, line('E4/0.5@88 G4@94 A4/1.5@108 C5/0.5@100 B4@90 A4@86 G4/1@96 A4/3@112').concat(study('A4', 9)), [
    // Bent up by a whole tone into the long notes, as far as the wheel goes, and let go.
    ...[[480, 0.5], [500, 0.7], [540, 0.9], [580, 1], [1100, 0.8], [1160, 0.5], [2400, 0], [2460, 0.3], [2520, 0.5]].map(([tick, value]) => ({ tick, control: CONTROL.bend, value })),
    ...[[2880, 0.4], [3600, 0.8], [4000, 0]].map(([tick, value]) => ({ tick, control: CONTROL.modulation, value })),
  ]),

  solo('piano-chords', 'Grand piano', 'piano', 90, 4, [
    ...line('F2+C3/4@70 D2+A2@66 Bb1+F2@72 C2+G2@76'), ...line('A3+C4+E4/4@58 A3+C4+F4@56 Bb3+D4+F4@62 G3+Bb3+E4@64'),
    ...line('C5/1.5@84 A4/0.5@70 G4/1@76 E4@68 F4/2@82 A4/1@74 C5@86 D5/1.5@94 C5/0.5@78 Bb4/1@80 F4@70 G4/4@84'),
  ], pedal([0, 4, 8, 12], 15.5)),
  solo('piano-repeat', 'Grand piano', 'piano', 120, 6, [
    ...line('C4/0.5@88 C4 C4 C4 C4 C4 C4 C4', { hold: 0.5 }), ...line('E5/0.5@70 E5 E5 E5', { at: 5, hold: 0.5 }), ...line('G2/1@100 G2 G2 G2 G2', { at: 8, hold: 0.5 }), ...line('C4+E4+G4/1@80 C4+E4+G4 C4+E4+G4 C4+E4+G4', { at: 14, hold: 0.5 }), ...line('C4/4@88', { at: 19 }),
  ]),
  solo('piano-velocity', 'Grand piano', 'piano', 120, 5, [10, 22, 34, 46, 58, 70, 82, 94, 106, 118, 127].flatMap((vel, i) => line(`C4/1@${vel}`, { at: i, hold: 0.5 })).concat([20, 50, 80, 120].flatMap((vel, i) => line(`G2+G4/1@${vel}`, { at: 12 + i, hold: 0.5 })), line('G2+G4/4@88', { at: 16 }))),

  solo('epiano-builtin', 'Electric piano', 'epiano', 120, 6, [...line('D3+A3+C4+F4/1.5@78 D3+A3+C4+F4/0.5@54 G4/0.5@90 F4@76 D4/1@70 G2+F3+B3+E4/1.5@84 G2+F3+B3+E4/0.5@56 A4/0.5@96 G4@80 E4/1@72'), ...study('E4', 9)]),
  solo('epiano-recorded', 'Electric piano', 'recorded-epiano', 120, 6, [...line('D3+A3+C4+F4/1.5@78 D3+A3+C4+F4/0.5@54 G4/0.5@90 F4@76 D4/1@70 G2+F3+B3+E4/1.5@84 G2+F3+B3+E4/0.5@56 A4/0.5@96 G4@80 E4/1@72'), ...study('E4', 9)]),
  solo('piano-upright', 'Upright and felt piano', 'piano-upright', 120, 6, [...line('G2/1@88 B3+D4+G4@70 D3@80 B3+D4+F4@68 C3@86 G3+C4+E4@72 G2/0.5@80 E4@76 D4@70 B3@64'), ...study('D4', 9)]),
  solo('piano-felt', 'Upright and felt piano', 'piano-felt', 100, 5, [...line('A3/0.5@50 E4@58 B4/1@66 A4/0.5@56 E4@48 C4/1@52 F3/0.5@50 C4@54 A4/1@64 G4/0.5@56 E4@50 C4/1@48', { hold: 1.1 }), ...study('A4', 9, 0.75)]),

  solo('bass-line', 'Bass', 'bass', 120, 6, [...line('A1/1@96 A1/0.5@76 C2@84 D2/1@92 E2/0.5@80 G2@86 F1/1@98 F1/0.5@74 A1@82 C2/1@90 G1/0.5@84 G#1@80', { hold: 0.85 }), ...study('A1', 9)]),
  solo('bass-funk', 'Bass', 'bass-finger', 96, 5, [...line('E2/0.25@108 -/0.25 E2/0.25@48 E2@60 -/0.25 G2@92 A2@100 -/0.25 E3/0.5@112 D3/0.25@84 B2@76 -/0.25 A2@90 G2@70 E2@96 E2/0.25@106 -/0.5 E2/0.25@52 B2@88 A2@58 G2@94 -/0.25 E2@100 F#2@72 G2@84 A#2@96 B2/0.5@110 -/0.5', { hold: 0.7 }), ...study('E2', 9, 0.75)]),

  solo('strings-ensemble-builtin', 'Strings', 'strings', 120, 6, [...line('D3+A3+F4/4@74 Bb2+Bb3+D4@86'), ...line('A4/2@80 C5/1@88 Bb4@82 D5/2@98 F4@70'), ...study('A3', 9)]),
  solo('strings-ensemble-preset', 'Strings', 'strings-ensemble', 120, 6, [...line('D3+A3+F4/4@74 Bb2+Bb3+D4@86'), ...line('A4/2@80 C5/1@88 Bb4@82 D5/2@98 F4@70'), ...study('A3', 9)]),
  solo('violin-solo', 'Strings', 'violin', 120, 6, [...line('E4/0.5@70 G4@76 B4/2@92 A4/0.5@80 G4@74 F#4/1@78 D5/1.5@104 C5/0.5@88 B4/1@84', { hold: 1 }), ...study('B4', 9)]),
  solo('cello-solo', 'Strings', 'cello', 120, 6, [...line('D2/1@76 A2@80 F3/2@94 E3/0.5@82 D3@76 C#3/1@80 A2/0.5@70 Bb2@74 G2/1@86', { hold: 1 }), ...study('D3', 9)]),
  solo('strings-pizzicato', 'Strings', 'strings-pluck', 120, 6, [...line('G3/0.5@84 B3@70 D4@78 G4@92 F#4@80 D4@66 C4@72 A3@76 E3@86 G3@68 C4@80 E4@94 D4@82 C4@70 B3@76 A3@64', { hold: 0.5 }), ...study('D4', 9)]),

  solo('brass-section', 'Brass', 'brass-section', 120, 6, [...line('Bb3+D4+F4/0.5@108 -/0.5 Bb3+D4+F4/0.5@92 C4+Eb4+G4/1.5@114 -/1 F3+A3+C4/2@80 G3+Bb3+D4/1@98 A3+C4+F4@118'), ...study('D4', 9)]),
  solo('trumpet-solo', 'Brass', 'trumpet', 120, 6, [...line('F4/0.5@88 Bb4@96 D5/1.5@110 C5/0.5@94 Bb4@86 G4@80 A4/1@92 C5/0.5@100 F5/1.5@118 D5/1@90'), ...study('Bb4', 9)]),

  solo('flute-solo', 'Woodwind', 'flute', 120, 6, [...line('A4/0.5@74 D5@82 F#5/1.5@94 E5/0.5@84 D5@78 C#5@74 B4/1@80 G5/0.5@96 F#5@88 E5/2@84'), ...study('D5', 9)]),
  solo('clarinet-solo', 'Woodwind', 'clarinet', 120, 6, [...line('G3/0.5@76 C4@82 Eb4@86 G4/1.5@98 F4/0.5@84 Eb4@78 D4/1@80 B3/0.5@74 C4@80 Ab4/1@94 G4@86'), ...study('G4', 9)]),

  solo('organ-chords', 'Organ', 'organ', 120, 6, [...line('C3+G3+C4+E4/2@84 F2+A3+C4+F4@84 G2+G3+B3+F4@84 C3+G3+C4+E4@84'), ...line('G4/0.5@84 A4 C5/1 A4/0.5 F4 G4/1 D5/0.5 C5 B4 G4 C5/2'), ...study('C4', 9)]),
  solo('harp-arpeggio', 'Harp', 'harp', 120, 6, [...line('C3/0.25@80 G3@62 C4@66 E4@70 G4@74 C5@80 E5@86 G5@92 E5@80 C5@72 G4@66 E4@62 C4@60 G3@58 E3@56 C3@60 A2@82 E3@62 A3@66 C4@70 E4@74 A4@80 C5@86 E5@94 C5@78 A4@72 E4@66 C4@62 A3@60 E3@58 C3@56 A2@58', { hold: 2 }), ...study('E4', 9)]),

  solo('glockenspiel', 'Mallets and bells', 'glockenspiel', 120, 6, [...line('G5/0.5@84 B5@78 D6@90 G6/1@98 F#6/0.5@82 D6@76 B5@72 C6@84 E6@90 A6/1@100 G6/0.5@86 E6@78 D6/1@80'), ...study('D6', 9)]),
  solo('tubular-bells', 'Mallets and bells', 'tubular-bells', 96, 5, [...line('D4/2@92 A4/1@84 F4@88 G4/2@96 C4@82'), ...study('D4', 8, 0.75)]),
  solo('vibraphone', 'Mallets and bells', 'vibraphone', 120, 6, [...line('F3+A3+C4+E4/2@76 G4/0.5@88 E4@78 C4/1@72 Bb3+D4+F4/2@80 A4/0.5@92 F4@80 D4/1@74'), ...study('F4', 9)]),
  solo('marimba', 'Mallets and bells', 'marimba', 120, 6, [...line('A3/0.25@88 E4@70 A3@74 C4@80 E4@92 A3@68 G4@86 E4@74 F3@88 C4@70 F3@72 A3@80 C4@90 F3@66 E4@84 C4@72 G3@90 D4@70 G3@74 B3@80 D4@92 G3@68 F4@86 D4@74 A3/0.5@94 C4@80 E4@86 A4@100', { hold: 0.6 }), ...study('A3', 9)]),
  solo('xylophone', 'Mallets and bells', 'xylophone', 120, 6, [...line('C5/0.25@96 D5@80 E5@84 G5@92 E5@78 D5@76 C5@80 A4@86 C5/0.5@98 G5@102 A5/0.25@92 G5@80 E5@84 D5@78 E5@86 D5@76 C5@80 D5@82 E5@90 G5@96 A5@100 C6@108 B5@90 A5@84 G5/0.5@94 C5@100', { hold: 0.5 }), ...study('C5', 9)]),
  solo('music-box', 'Mallets and bells', 'music-box', 120, 6, [...line('E5/0.5@80 B5@72 G#5@70 E6@86 D#6@80 B5@70 G#5@66 B5@72 A5@78 E5@66 C#6@80 A5@70 B5/1@82 E5@72'), ...study('E5', 9)]),

  { id: 'drums-band', family: 'Drum kit', sound: 'band drums', project: () => {
    const p = band(song('drums-band', 96, 2, []), ['drums'], { drums: beat({ kick: 'x... ..x. x.x. ....', snare: '.... x..x .... x...', hat: 'x.x. x.x. x.x. x.xx' }) }), [s] = p.sections;
    // Each part ends with a fill, and each begins with a crash.
    return { ...p, sections: [s, { ...s, id: 'second', name: 'Second', drums: beat({ kick: 'x..x ..x. x... ..x.', snare: '.... x... .... x...', ride: 'x.x. x.x. x.x. x.x.', open: '.... .... .... ..x.' }) }] };
  } },
  solo('drums-recorded-kit', 'Drum kit', 'kit-recorded', 96, 4, [
    ...pads(3, [[36, '8..5 ..7. 7.6. ....'], [38, '.... 8..2 .2.. 8..3'], [42, '7.4. 6.4. 7.4. 6.45']]),
    ...pads(1, [[36, '8... ..7. .... ..8.'], [38, '.... 8... 3579 ....'], [42, '7.4. 6.4. .... ....'], [48, '.... .... .... 87..'], [45, '.... .... .... ..8.'], [41, '.... .... .... ...9']]).map((n) => ({ ...n, start: n.start + 12 * PPQ })),
  ]),
  solo('percussion-hands', 'Hand percussion', 'kit-hands', 96, 4, pads(4, [[63, '7... ..4. 6... 8.5.'], [64, '...6 .... ..7. .6..'], [62, '.3.. 5... .4.. ....'], [60, '.... ..6. .... ..73'], [61, '.... ...5 .... 5...'], [70, '6354 6354 6354 6354'], [54, '.... 6... .... 7...']])),

  solo('control-pad', 'Electronic control', 'pad-warm', 100, 5, [...line('A2+E3+C4+E4/4@76 F2+C3+A3+E4@84'), ...study('A3', 9, 0.75)]),
  solo('control-lead', 'Electronic control', 'lead-saw', 120, 6, [...line('A4/0.5@90 C5@84 E5/1@100 D5/0.5@86 C5@80 G4/1@88 A4/0.5@92 E5@98 G5/1.5@110 E5/0.5@86 D5@82 B4@78'), ...study('A4', 9)]),
  solo('control-bass', 'Electronic control', 'synthbass', 120, 6, [...line('A1/0.5@100 A1@70 A2@96 A1@72 G1@98 G1@70 G2@94 E2@80 F1@100 F1@70 F2@96 C2@78 E1@102 E1@72 E2@96 G#1@84', { hold: 0.7 }), ...study('A1', 9)]),

  { id: 'song-indie-folk', family: 'Arrangement', sound: 'guitar-nylon, gtr-steel, bass, band drums, fiddle, glockenspiel', project: () => band(song('song-indie-folk', 96, 5, [
    { name: 'picking', sound: 'gtr-steel', pan: -0.35, volume: 0.6, notes: line('G3/0.5@76 D4@60 B3@66 G4@78 D4@64 B3@58 G4@72 D4@60 E3@78 B3@60 G3@66 E4@78 B3@62 G3@58 E4@70 B3@60 C3@80 G3@60 E4@68 G4@80 E4@64 G3@58 D5@82 G4@64 D3@80 A3@60 F#4@70 A4@82 F#4@66 A3@60 D4@68 A3@58 G3/4@70', { hold: 1.5 }) },
    { name: 'fiddle', sound: 'fiddle', pan: 0.25, volume: 0.55, notes: line('-/4 B4/1.5@78 A4/0.5@70 G4/2@82 E4/1@74 G4@80 A4@86 B4@90 A4/3@88 F#4/1@74 G4/4@80') },
    { name: 'glockenspiel', sound: 'glockenspiel', pan: 0.45, volume: 0.35, notes: line('D6/2@70 B5@62 E6@70 B5@62 G5@66 E6@72 F#6@76 D6@68 G6/4@74') },
  ], { chords: harmony('G E:m C D G') }), ['chords', 'bass', 'drums'], { instrument: 'guitar-nylon', comp: 'strum', bass: 'fifths', drums: beat({ kick: 'x... .... x... ....', snare: '..x. x.x. ..x. x.x.' }) }) },

  { id: 'song-neo-soul', family: 'Arrangement', sound: 'recorded-epiano, guitar-clean, bass-finger, band drums, pad-warm', project: () => band(song('song-neo-soul', 90, 4, [
    { name: 'keys', sound: 'recorded-epiano', volume: 0.75, notes: line('D3+F3+A3+C4+E4/1.5@78 D3+F3+A3+C4+E4/0.5@50 A3+C4+E4/1@66 -/1 G2+F3+A3+B3+E4/2.5@80 G2+F3+Ab3+B3+Eb4/1.5@72 C3+E3+G3+B3+D4/1.5@76 C3+E3+G3+B3+D4/0.5@48 B3+D4+G4/1@70 -/1 A2+G3+C#4+F4/2.5@82 A2+G3+C4+F4/1.5@68') },
    { name: 'bass', sound: 'bass-finger', volume: 0.8, notes: line('D2/1@98 -/0.5 D2/0.25@60 F2@76 A2/0.5@88 C3@84 A2@76 F2@70 G1/1.25@100 G1/0.25@56 B1/0.5@80 D2/1@88 F2/0.5@78 G#1@74 C2/1@98 -/0.5 C2/0.25@58 E2@76 G2/0.5@90 B2@84 G2@74 E2@70 A1/1.25@100 A1/0.25@56 C#2/0.5@82 E2/1@88 G2/0.5@80 C#2@76', { hold: 0.85 }) },
    { name: 'guitar', sound: 'guitar-clean', pan: 0.4, volume: 0.5, notes: line('-/2 E5/0.5@72 C5@64 A4/1@76 -/3 B4/0.25@70 D5@78 E5/0.5@84 -/2 D5/0.5@72 B4@64 G4/1@74 -/2.5 F4/0.5@66 G4@72 A4@80') },
    { name: 'pad', sound: 'pad-warm', volume: 0.3, notes: line('A3+C4+E4/4@60 B3+E4+F4@60 G3+B3+D4@60 G3+C#4+F4@60') },
  ]), ['drums'], { swing: 0.35, drums: beat({ kick: 'x..x ..x. ..x. ....', snare: '.... x... .... x..x', hat: 'x.x. x.x. x.xx x.x.' }) }) },

  { id: 'song-cinematic', family: 'Arrangement', sound: 'strings, strings-low, piano, horn, choir-ah, harp, timpani', project: () => song('song-cinematic', 90, 4, [
    { name: 'strings', sound: 'strings', volume: 0.7, notes: line('C4+Eb4+G4/4@66 C4+Eb4+Ab4@76 Bb3+Eb4+G4@88 B3+D4+G4/3.5@104') },
    { name: 'low', sound: 'strings-low', volume: 0.7, notes: line('C2+C3/4@76 Ab1+Ab2@84 Eb2+Eb3@92 G1+G2/3.5@108') },
    { name: 'piano', sound: 'piano', volume: 0.55, pan: -0.2, notes: line('C4/0.5@62 G4@56 Eb5@66 G4@54 D5@64 G4@52 Eb5@66 G4@54 C4@68 Ab4@58 Eb5@70 Ab4@56 D5@68 Ab4@54 C5@66 Ab4@54 Bb3@74 G4@62 Eb5@76 G4@60 F5@80 G4@60 Eb5@76 G4@60 B3@84 G4@70 D5@86 G4@70 F5@92 D5@80 B4@76 G4@72'), controls: pedal([0, 4, 8, 12], 15.5) },
    { name: 'horn', sound: 'horn', volume: 0.6, notes: line('-/4 C4/2@80 Eb4/1@86 D4@82 Eb4/3@96 F4/1@90 G4/3.5@112') },
    { name: 'choir', sound: 'choir-ah', volume: 0.4, notes: line('-/8 G4+Bb4+Eb5/4@76 G4+B4+D5/3.5@92') },
    { name: 'harp', sound: 'harp', pan: 0.35, volume: 0.5, notes: line('G3/0.25@60 C4@62 Eb4@64 G4@68 C5@72 Eb5@76 G5@82 C6@88', { at: 2, hold: 3 }).concat(line('G3/0.25@70 B3@72 D4@74 G4@78 B4@82 D5@86 G5@92 B5@98', { at: 10, hold: 3 })) },
    { name: 'timpani', sound: 'timpani', volume: 0.7, notes: line('C2/4@84 Ab2@80 Eb2/3@88 G2/0.25@60 G2@72 G2@84 G2@98 G2/3@116') },
  ]) },
];

/** What a phrase is played with, for the notes of its file. */
export const madeWith = (phrase: Phrase) => {
  const of = [...new Set(phrase.sound.split(', ').map((s) => (s === 'band drums' ? 'samples' : madeOf(s))))];
  return of.length === 1 ? of[0] : 'mixed';
};
