// Instrument, groove and drum-preset definitions shared by the audio engine, the
// project model and the UI. No Web Audio here, so it is safe to import anywhere (tests too).
import type { Chord, GenreId } from '../music/theory';
import { RECORDED_FILES } from './instruments/recorded-files';

/** Instruments played from recorded notes. */
export type SampledInstrument = 'piano' | 'guitar-clean' | 'guitar-nylon' | 'guitar-jazz' | 'guitar-overdrive' | 'guitar-distortion' | 'ukulele' | 'bass';
/** Instruments built from oscillators in voices.ts, so they need no download. */
export type SynthInstrument = 'epiano' | 'organ' | 'vibraphone' | 'strings' | 'pad' | 'lead' | 'synthbass';
export type InstrumentId = SampledInstrument | SynthInstrument;
/** Instruments that can play the band's chords. Basses and the one-line lead cannot. */
export type ChordInstrument = Exclude<InstrumentId, 'bass' | 'synthbass' | 'lead'>;

export type InstrumentCategory = 'Keys' | 'Mallets' | 'Guitars' | 'Strings' | 'Synths' | 'Bass';
export const INSTRUMENT_CATEGORIES: InstrumentCategory[] = ['Keys', 'Mallets', 'Guitars', 'Strings', 'Synths', 'Bass'];

export interface InstrumentInfo {
  label: string;
  category: InstrumentCategory;
  /** Lowest and highest note that sounds natural, as MIDI numbers. Notes outside still play. */
  range: [number, number];
  /** General MIDI programme, counted from 0. */
  gm: number;
}

export const INSTRUMENT_INFO: Record<InstrumentId, InstrumentInfo> = {
  piano: { label: 'Grand piano', category: 'Keys', range: [21, 108], gm: 0 },
  epiano: { label: 'Electric piano', category: 'Keys', range: [28, 103], gm: 4 },
  organ: { label: 'Organ', category: 'Keys', range: [36, 96], gm: 16 },
  vibraphone: { label: 'Vibraphone', category: 'Mallets', range: [53, 89], gm: 11 },
  'guitar-clean': { label: 'Clean electric guitar', category: 'Guitars', range: [40, 86], gm: 27 },
  'guitar-nylon': { label: 'Nylon guitar', category: 'Guitars', range: [40, 83], gm: 24 },
  'guitar-jazz': { label: 'Jazz guitar', category: 'Guitars', range: [40, 86], gm: 26 },
  'guitar-overdrive': { label: 'Overdriven guitar', category: 'Guitars', range: [40, 86], gm: 29 },
  'guitar-distortion': { label: 'Distorted guitar', category: 'Guitars', range: [40, 86], gm: 30 },
  // General MIDI has no ukulele: nylon guitar is the usual stand-in.
  ukulele: { label: 'Ukulele', category: 'Guitars', range: [60, 88], gm: 24 },
  strings: { label: 'String ensemble', category: 'Strings', range: [28, 96], gm: 48 },
  pad: { label: 'Synth pad', category: 'Synths', range: [36, 96], gm: 89 },
  lead: { label: 'Synth lead', category: 'Synths', range: [48, 96], gm: 81 },
  bass: { label: 'Electric bass', category: 'Bass', range: [28, 67], gm: 33 },
  synthbass: { label: 'Synth bass', category: 'Bass', range: [24, 60], gm: 38 },
};

const ORDER = Object.keys(INSTRUMENT_INFO) as InstrumentId[];
/** Instruments a melodic track can use. */
export const TRACK_INSTRUMENT_IDS: InstrumentId[] = ORDER;
export const isTrackInstrument = (x: unknown): x is InstrumentId => TRACK_INSTRUMENT_IDS.includes(x as InstrumentId);
export const instrumentLabel = (id: InstrumentId) => INSTRUMENT_INFO[id].label;
export const isBassInstrument = (id: InstrumentId) => INSTRUMENT_INFO[id].category === 'Bass';

/** Instruments sorted into named groups, for pickers. `chordsOnly` keeps the ones the band can play chords on. */
export function instrumentGroups(chordsOnly: true): { category: InstrumentCategory; items: { id: ChordInstrument; label: string }[] }[];
export function instrumentGroups(chordsOnly?: boolean): { category: InstrumentCategory; items: { id: InstrumentId; label: string }[] }[];
export function instrumentGroups(chordsOnly = false) {
  return INSTRUMENT_CATEGORIES.map((category) => ({
    category,
    items: ORDER.filter((id) => INSTRUMENT_INFO[id].category === category && (!chordsOnly || id in INSTRUMENTS)).map((id) => ({ id, label: INSTRUMENT_INFO[id].label })),
  })).filter((g) => g.items.length);
}

export type DrumVoice = 'kick' | 'snare' | 'hat' | 'open' | 'ride' | 'tom';
export const DRUM_VOICES: DrumVoice[] = ['kick', 'snare', 'hat', 'open', 'ride', 'tom'];
/** Steps in the built-in 4/4 presets. A song's own patterns have stepsPerBar(timeSig) steps. */
export const STEPS_PER_BAR = 16;

/** Instruments the band can play chords on. `kind` decides how a chord is voiced. */
export const INSTRUMENTS: Record<ChordInstrument, { label: string; kind: 'keys' | 'guitar' | 'ukulele' }> = {
  piano: { label: 'Grand piano', kind: 'keys' },
  epiano: { label: 'Electric piano', kind: 'keys' },
  organ: { label: 'Organ', kind: 'keys' },
  vibraphone: { label: 'Vibraphone', kind: 'keys' },
  'guitar-clean': { label: 'Clean electric guitar', kind: 'guitar' },
  'guitar-nylon': { label: 'Nylon guitar', kind: 'guitar' },
  'guitar-jazz': { label: 'Jazz guitar', kind: 'guitar' },
  'guitar-overdrive': { label: 'Overdriven guitar', kind: 'guitar' },
  'guitar-distortion': { label: 'Distorted guitar', kind: 'guitar' },
  ukulele: { label: 'Ukulele', kind: 'ukulele' },
  strings: { label: 'String ensemble', kind: 'keys' },
  pad: { label: 'Synth pad', kind: 'keys' },
};

export type CompStyle = 'sustain' | 'pulse' | 'strum' | 'arp' | 'offbeat';
export type BassStyle = 'off' | 'root' | 'eighths' | 'fifths' | 'walk';
export const COMP_STYLES: { value: CompStyle; label: string }[] = [
  { value: 'sustain', label: 'Pads' }, { value: 'pulse', label: 'Pulse' }, { value: 'strum', label: 'Strum' }, { value: 'arp', label: 'Arpeggio' }, { value: 'offbeat', label: 'Offbeat' },
];
export const BASS_STYLES: { value: BassStyle; label: string }[] = [
  { value: 'off', label: 'Off' }, { value: 'root', label: 'Roots' }, { value: 'eighths', label: 'Drive' }, { value: 'fifths', label: '5ths' }, { value: 'walk', label: 'Walk' },
];

export type DrumPattern = Record<DrumVoice, boolean[]>;

export interface PlayEvent { chord: Chord; sectionIndex: number; chordIndex: number; startBeat: number }

const grid = (s: string) => s.replace(/\s/g, '').split('').map((c) => c === 'x');
const EMPTY = '................';
const kit = (p: Partial<Record<DrumVoice, string>>): DrumPattern =>
  Object.fromEntries(DRUM_VOICES.map((v) => [v, grid(p[v] ?? EMPTY)])) as DrumPattern;

export const DRUM_PRESETS: Record<string, { label: string; pattern: DrumPattern }> = {
  pop: { label: 'Pop', pattern: kit({ kick: 'x... .... x.x. ....', snare: '.... x... .... x...', hat: 'x.x. x.x. x.x. x.x.', open: '.... .... .... ..x.' }) },
  rock: { label: 'Rock', pattern: kit({ kick: 'x... ..x. x... ....', snare: '.... x... .... x...', hat: 'x.x. x.x. x.x. x.x.' }) },
  four: { label: 'Four on the floor', pattern: kit({ kick: 'x... x... x... x...', snare: '.... x... .... x...', hat: '..x. ..x. ..x. ..x.' }) },
  halftime: { label: 'Half-time', pattern: kit({ kick: 'x... .... ..x. ....', snare: '.... .... x... ....', hat: 'x.x. x.x. x.x. x.x.' }) },
  boombap: { label: 'Boom bap', pattern: kit({ kick: 'x... ...x ..x. ....', snare: '.... x... .... x...', hat: 'x.x. x.x. x.x. x.xx' }) },
  jazz: { label: 'Jazz ride', pattern: kit({ kick: 'x... .... .... ....', snare: '.... .... .... ...x', hat: '.... x... .... x...', ride: 'x... x..x x... x..x' }) },
  shuffle: { label: 'Shuffle', pattern: kit({ kick: 'x... .... x... ....', snare: '.... x... .... x...', hat: 'x..x x..x x..x x..x' }) },
  folk: { label: 'Folk train', pattern: kit({ kick: 'x... .... x... ....', snare: '..x. x.x. ..x. x.x.' }) },
  reggae: { label: 'One drop', pattern: kit({ kick: '.... .... x... ....', snare: '.... .... x... ....', hat: 'x.x. x.x. x.x. x.x.' }) },
};

export const cloneDrums = (p: DrumPattern): DrumPattern =>
  Object.fromEntries(DRUM_VOICES.map((v) => [v, [...(p[v] ?? [])]])) as DrumPattern;

/** Make a pattern fit another bar length: cut it, or carry on from its start. */
export const fitDrums = (p: DrumPattern, steps: number): DrumPattern =>
  Object.fromEntries(DRUM_VOICES.map((v) => [v, Array.from({ length: steps }, (_, i) => !!p[v]?.[i % (p[v].length || 1)])])) as DrumPattern;

export interface GenreSound { drums: string; comp: CompStyle; bass: BassStyle; instrument: ChordInstrument; swing: number }

export const GENRE_DEFAULTS: Record<GenreId, GenreSound> = {
  pop: { drums: 'pop', comp: 'pulse', bass: 'root', instrument: 'piano', swing: 0 },
  rock: { drums: 'rock', comp: 'strum', bass: 'eighths', instrument: 'guitar-overdrive', swing: 0 },
  indie: { drums: 'pop', comp: 'strum', bass: 'root', instrument: 'guitar-clean', swing: 0 },
  rnb: { drums: 'boombap', comp: 'sustain', bass: 'root', instrument: 'piano', swing: 0.35 },
  jazz: { drums: 'jazz', comp: 'pulse', bass: 'walk', instrument: 'guitar-jazz', swing: 0.6 },
  lofi: { drums: 'boombap', comp: 'sustain', bass: 'root', instrument: 'piano', swing: 0.45 },
  edm: { drums: 'four', comp: 'pulse', bass: 'eighths', instrument: 'piano', swing: 0 },
  folk: { drums: 'folk', comp: 'strum', bass: 'fifths', instrument: 'guitar-nylon', swing: 0 },
  blues: { drums: 'shuffle', comp: 'pulse', bass: 'walk', instrument: 'guitar-clean', swing: 0.6 },
  cinematic: { drums: 'halftime', comp: 'arp', bass: 'root', instrument: 'piano', swing: 0 },
};

export const SAMPLE_MAPS: Record<SampledInstrument, Record<number, string>> = {
  piano: { 36: 'piano/C2.mp3', 48: 'piano/C3.mp3', 60: 'piano/C4.mp3', 72: 'piano/C5.mp3', 84: 'piano/C6.mp3' },
  'guitar-clean': { 48: 'guitar/clean/C3.mp3', 60: 'guitar/clean/C4.mp3', 72: 'guitar/clean/C5.mp3' },
  'guitar-nylon': { 48: 'guitar/nylon/C3.mp3', 60: 'guitar/nylon/C4.mp3', 72: 'guitar/nylon/C5.mp3' },
  'guitar-jazz': { 48: 'guitar/jazz/C3.mp3', 60: 'guitar/jazz/C4.mp3', 72: 'guitar/jazz/C5.mp3' },
  'guitar-overdrive': { 48: 'guitar/overdrive/C3.mp3', 60: 'guitar/overdrive/C4.mp3', 72: 'guitar/overdrive/C5.mp3' },
  'guitar-distortion': { 48: 'guitar/distortion/C3.mp3', 60: 'guitar/distortion/C4.mp3', 72: 'guitar/distortion/C5.mp3' },
  ukulele: { 60: 'ukulele/C4.m4a', 64: 'ukulele/E4.m4a', 67: 'ukulele/G4.m4a', 69: 'ukulele/A4.m4a', 84: 'ukulele/C6.m4a' },
  bass: { 24: 'bass/C1.mp3', 36: 'bass/C2.mp3', 48: 'bass/C3.mp3' },
};

export const isSampled = (id: InstrumentId): id is SampledInstrument => id in SAMPLE_MAPS;

export const DRUM_FILES: Record<DrumVoice | 'crash', string[]> = {
  kick: ['drums/kick.mp3'],
  snare: ['drums/snare.mp3', 'drums/snare2.mp3'],
  hat: ['drums/hatClosed.mp3', 'drums/hatClosed2.mp3'],
  open: ['drums/hatOpen.mp3'],
  ride: ['drums/ride.mp3'],
  tom: ['drums/tomHigh.mp3', 'drums/tomMid.mp3', 'drums/tomLow.mp3'],
  crash: ['drums/crash.mp3'],
};

/** Every bundled sample, relative to the samples folder. */
export const ALL_SAMPLE_PATHS: string[] = [...new Set([...Object.values(SAMPLE_MAPS).flatMap((m) => Object.values(m)), ...Object.values(DRUM_FILES).flat(), ...Object.keys(RECORDED_FILES)])];

/** Closest instrument for each General MIDI programme, as [last programme, instrument, is it really that instrument]. */
const GM_MAP: [number, InstrumentId, boolean][] = [
  [3, 'piano', true], [5, 'epiano', true], [7, 'epiano', false], [10, 'vibraphone', false], [11, 'vibraphone', true], [15, 'vibraphone', false], [18, 'organ', true], [19, 'organ', false],
  [23, 'organ', false], [24, 'guitar-nylon', true], [25, 'guitar-nylon', false], [26, 'guitar-jazz', true], [27, 'guitar-clean', true], [28, 'guitar-clean', false], [29, 'guitar-overdrive', true], [31, 'guitar-distortion', true],
  [32, 'bass', false], [37, 'bass', true], [39, 'synthbass', true], [42, 'strings', false], [43, 'bass', false], [45, 'strings', false], [46, 'guitar-nylon', false], [47, 'vibraphone', false], [51, 'strings', true], [54, 'pad', false], [55, 'strings', false],
  [57, 'lead', false], [58, 'synthbass', false], [79, 'lead', false], [87, 'lead', true], [95, 'pad', true], [103, 'pad', false], [107, 'guitar-nylon', false], [108, 'vibraphone', false], [109, 'lead', false], [110, 'strings', false], [111, 'lead', false],
  [119, 'vibraphone', false], [127, 'pad', false],
];
/** `program` is counted from 0. */
export function instrumentForProgram(program: number): { id: InstrumentId; exact: boolean } {
  const [, id, exact] = GM_MAP.find(([last]) => program <= last) ?? GM_MAP[0];
  return { id, exact };
}
