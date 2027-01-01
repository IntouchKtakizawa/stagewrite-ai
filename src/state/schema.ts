// One gate for every song that enters the app: the autosaved library, imported backups,
// share links and legacy drafts. Anything unknown is repaired or dropped here, so the UI
// can trust a Project completely.
import {
  clampBpm, GENRES, MODES, MOODS, QUALITIES, uid,
  type Chord, type Complexity, type GenreId, type ModeId, type MoodId, type Quality,
} from '../music/theory';
import {
  BASS_STYLES, COMP_STYLES, DRUM_PRESETS, DRUM_VOICES, fitDrums, GENRE_DEFAULTS, INSTRUMENTS, isBassInstrument, isTrackInstrument,
  type BassStyle, type ChordInstrument, type CompStyle, type DrumPattern, type InstrumentId,
} from '../audio/presets';
import { barTicks, COMMON_TIME, PPQ, stepsPerBar, type TimeSignature } from '../music/timing';
import { clampPitch, clampVel, MIN_NOTE_TICKS, sortNotes, type NoteEvent } from '../music/notes';
import { parsePerformance, parseTouch, type Performance, type PlayStyle } from './performance';
import { bool, isObj, listOf, num, oneOf, str, unit, within } from './parse';
import { BAND_CHANNELS, cleanDaw, emptyDaw, parseDaw, parsePatch, type BandChannel, type DawState, type Patch } from './daw';
import { formatOf, FORMAT } from './format';
import { infoOf } from '../audio/library/catalogue';

export * from './daw';
export * from './performance';

/** The newest song format this version can read. A song is saved in the oldest one that holds it: see `format.ts`. */
export const SCHEMA_VERSION = FORMAT;

export interface SongKey { tonic: number; mode: ModeId }

/** Numbers of the MIDI controllers that are kept, and two that MIDI sends in its own way. */
export const CONTROL = { modulation: 1, volume: 7, expression: 11, sustain: 64, bend: 128, pressure: 129 } as const;
/** A pedal, wheel or bend at one moment. `value` is 0..1, and a bend at rest is 0.5. */
export interface ControlPoint { tick: number; control: number; value: number }

/** Turns held notes into a pattern. */
export type ArpOrder = 'up' | 'down' | 'updown' | 'played' | 'random';
export interface Arp { order: ArpOrder; /** Ticks from one note to the next. */ rate: number; octaves: number; /** Share of its time that each note sounds, 0..1. */ gate: number }

/** Notes are kept per section and per track, so sections can be repeated, moved and reused. */
export interface Section {
  id: string;
  name: string;
  /** Harmony. May be empty: a section can hold melody only. */
  chords: Chord[];
  repeat: number;
  /** Shortest length in bars. The section grows past it when its chords are longer. */
  bars: number;
  /** Its own metre. Without one it has the metre of the song: ask `sectionSig`. */
  timeSig?: TimeSignature;
  /** Its own key, for a song that modulates. Without one it has the key of the song: ask `sectionKey`. */
  key?: SongKey;
  /** Its own beat for the drums of the band. */
  drums?: DrumPattern;
  /** Track id to the movements of pedals and wheels, in ticks from the start of the section. */
  controls?: Record<string, ControlPoint[]>;
  /** One of the eight colours. */
  colour?: number;
  /** Track id to notes, in ticks from the start of the section. */
  notes: Record<string, NoteEvent[]>;
}

/** audio: holds recordings and imported sound. instrument and drum: hold notes. */
export type TrackKind = 'instrument' | 'audio' | 'drum';

/** Each key of it is a sound of its own: a kit or a chopped recording. It plays patterns, and is not moved to another key. */
export const playsPads = (t: Pick<Track, 'kind' | 'patch'>) => t.kind === 'drum' || t.patch?.type === 'pads';
export interface Track {
  id: string;
  name: string;
  kind: TrackKind;
  /** What plays the notes, unless `patch` does. Always set: it also chooses the clef and the MIDI programme. */
  instrument: InstrumentId;
  /** A synthesiser, sampler or drum pads that play this track in place of `instrument`. */
  patch: Patch | null;
  /** One of the eight track colours, or null for the next one in order. */
  colour: number | null;
  /** 0..1 */
  volume: number;
  /** -1 (left) .. 1 (right) */
  pan: number;
  mute: boolean;
  solo: boolean;
  clef: 'treble' | 'bass';
  arp?: Arp;
  /** Semitones that the pitch wheel bends to each side. Without it, two. */
  bend?: number;
}

/** What a track has besides its name and level when nothing else is said. */
export const TRACK_BASE = { kind: 'instrument', patch: null, colour: null } satisfies Partial<Track>;

/** Tracks that hold notes: what notation, MIDI and the piano roll work with. */
export const noteTracks = (p: Pick<Project, 'tracks'>): Track[] => (p.tracks.some((t) => t.kind === 'audio') ? p.tracks.filter((t) => t.kind !== 'audio') : p.tracks);

export interface PlaybackSettings {
  instrument: ChordInstrument;
  comp: CompStyle;
  bass: BassStyle;
  drumsOn: boolean;
  drumPreset: string;
  drums: DrumPattern;
  swing: number;
  humanize: boolean;
  metronome: boolean;
  countIn: boolean;
  loop: boolean;
  mix: { chords: number; bass: number; drums: number; click: number };
  /** -1 (left) .. 1 (right). A channel that is not here is in the middle. */
  pan?: Partial<Record<BandChannel, number>>;
  mute: Record<BandChannel, boolean>;
  solo: Record<BandChannel, boolean>;
}

export interface Project extends DawState {
  schemaVersion: number;
  id: string;
  name: string;
  tonic: number;
  mode: ModeId;
  genre: GenreId;
  mood: MoodId;
  complexity: Complexity;
  length: 4 | 8;
  bpm: number;
  timeSig: TimeSignature;
  tracks: Track[];
  sections: Section[];
  activeSection: number;
  notes: string;
  playback: PlaybackSettings;
  /** How it is played. Songs from before version 6 have none, and sound as they did then. */
  performance?: Performance;
  /** Folder in the project browser; empty means none. */
  folder: string;
  favourite: boolean;
  createdAt: number;
  updatedAt: number;
}

export const LIMITS = { name: 80, sectionName: 24, notes: 20000, sections: 64, chordsPerSection: 256, repeat: 16, bars: 256, tracks: 64, notesPerPart: 20000, trackName: 40, folder: 40, controls: 20000 };
/** Chord lengths offered in the UI, in quarter notes. Stored lengths may be any multiple of a sixteenth note, so a bar of 7/16 fits. */
export const CHORD_BEATS = [1, 2, 3, 4, 6, 8] as const;
export const MAX_CHORD_BEATS = 32;
/** The longest one pass of a section can be made: every chord it may hold, at full length. */
const MAX_SECTION_TICKS = LIMITS.chordsPerSection * MAX_CHORD_BEATS * PPQ;
/** Eighteen hours at 120 BPM. Playing and drawing a song takes work for every bar, so a file must not ask for more. */
export const MAX_SONG_TICKS = 131_072 * PPQ;

const pc = (x: unknown): number | undefined => { const n = num(x); return n === undefined ? undefined : ((Math.round(n) % 12) + 12) % 12; };

export function parseChord(x: unknown): Chord | null {
  if (!isObj(x)) return null;
  const root = pc(x.root);
  if (root === undefined) return null;
  const quality = oneOf<Quality>(x.quality, QUALITIES, '');
  const beatsRaw = num(x.beats);
  const beats = beatsRaw !== undefined && beatsRaw >= 0.25 && beatsRaw <= MAX_CHORD_BEATS ? Math.round(beatsRaw * 4) / 4 : 4;
  const bass = x.bass === undefined || x.bass === null || num(x.bass) === -1 ? undefined : pc(x.bass);
  const chord: Chord = { id: str(x.id, 40, uid()), root, quality, beats };
  if (bass !== undefined && bass !== root) chord.bass = bass;
  if (x.locked === true) chord.locked = true;
  return chord;
}

export function parseNote(x: unknown): NoteEvent | null {
  if (!isObj(x)) return null;
  const pitch = num(x.pitch), start = num(x.start), dur = num(x.dur);
  if (pitch === undefined || start === undefined || dur === undefined || start < 0 || start >= MAX_SECTION_TICKS || dur <= 0) return null;
  return { id: str(x.id, 40, uid()), pitch: clampPitch(pitch), start: Math.round(start), dur: Math.min(MAX_SECTION_TICKS, Math.max(MIN_NOTE_TICKS, Math.round(dur))), vel: clampVel(num(x.vel) ?? 90), ...parseTouch(x) };
}

function parseArp(x: unknown): Arp | null {
  if (!isObj(x)) return null;
  return { order: oneOf<ArpOrder>(x.order, ['up', 'down', 'updown', 'played', 'random'], 'up'), rate: Math.round(within(x.rate, 40, PPQ * 4, PPQ / 2)), octaves: Math.round(within(x.octaves, 1, 4, 1)), gate: within(x.gate, 0.05, 1, 0.8) };
}

function parseKey(x: unknown): SongKey | null {
  const tonic = isObj(x) ? pc(x.tonic) : undefined;
  return tonic === undefined ? null : { tonic, mode: oneOf<ModeId>((x as { mode?: unknown }).mode, MODES, 'major') };
}

function parseControls(x: unknown, trackIds: ReadonlySet<string>): Record<string, ControlPoint[]> | null {
  if (!isObj(x)) return null;
  const out: Record<string, ControlPoint[]> = {};
  for (const [id, list] of Object.entries(x)) if (trackIds.has(id)) {
    const points = listOf(list, LIMITS.controls, (c): ControlPoint | null => {
      const tick = isObj(c) ? num(c.tick) : undefined, control = isObj(c) ? num(c.control) : undefined;
      return tick === undefined || tick < 0 || tick >= MAX_SECTION_TICKS || control === undefined || control < 0 || control > CONTROL.pressure ? null : { tick: Math.round(tick), control: Math.round(control), value: unit((c as { value?: unknown }).value, 0) };
    });
    if (points.length) out[id] = points.sort((a, b) => a.tick - b.tick);
  }
  return Object.keys(out).length ? out : null;
}

function parseTrack(x: unknown, i: number): Track | null {
  if (!isObj(x)) return null;
  const instrument = isTrackInstrument(x.instrument) ? x.instrument : 'piano', arp = parseArp(x.arp);
  const id = str(x.id, 40, uid());
  return {
    // Notes are kept by track id in a plain object, where these names already mean something.
    id: id in Object.prototype ? uid() : id,
    name: str(x.name, LIMITS.trackName, `Track ${i + 1}`),
    kind: oneOf<TrackKind>(x.kind, ['instrument', 'audio', 'drum'], 'instrument'),
    instrument,
    patch: parsePatch(x.patch),
    colour: num(x.colour) === undefined ? null : ((Math.round(num(x.colour)!) % 8) + 8) % 8,
    volume: unit(x.volume, 0.8),
    pan: Math.min(1, Math.max(-1, num(x.pan) ?? 0)),
    mute: bool(x.mute, false),
    solo: bool(x.solo, false),
    clef: oneOf<'treble' | 'bass'>(x.clef, ['treble', 'bass'], isBassInstrument(instrument) ? 'bass' : 'treble'),
    ...(arp ? { arp } : {}),
    ...(num(x.bend) === undefined || Math.round(num(x.bend)!) === 2 ? {} : { bend: Math.min(24, Math.max(1, Math.round(num(x.bend)!))) }),
  };
}

function parseSection(x: unknown, i: number, trackIds: ReadonlySet<string>, ts: TimeSignature): Section | null {
  if (!isObj(x)) return null;
  const chords = (Array.isArray(x.chords) ? x.chords : []).slice(0, LIMITS.chordsPerSection).map(parseChord).filter((c): c is Chord => c !== null);
  const notes: Record<string, NoteEvent[]> = {};
  if (isObj(x.notes)) {
    for (const [id, list] of Object.entries(x.notes)) {
      if (!trackIds.has(id) || !Array.isArray(list)) continue;
      const seen = new Set<string>();
      const parsed = list.slice(0, LIMITS.notesPerPart).map(parseNote).filter((n): n is NoteEvent => n !== null)
        .map((n) => { const fresh = seen.has(n.id) ? { ...n, id: uid() } : n; seen.add(fresh.id); return fresh; });
      if (parsed.length) notes[id] = sortNotes(parsed);
    }
  }
  const bars = num(x.bars), own = knownTimeSig(x.timeSig), key = parseKey(x.key), controls = parseControls(x.controls, trackIds), colour = num(x.colour);
  const drums = isObj(x.drums) ? parseDrums(x.drums, null, stepsPerBar(own ?? ts)) : null;
  // Before version 3 a section without chords could not exist, so an empty one there is damage.
  if (!chords.length && bars === undefined && !Object.keys(notes).length) return null;
  const repeat = Math.min(LIMITS.repeat, Math.max(1, Math.round(num(x.repeat) ?? 1)));
  return {
    id: str(x.id, 40, uid()), name: str(x.name, LIMITS.sectionName, `Part ${i + 1}`), chords, repeat,
    bars: Math.min(LIMITS.bars, Math.max(1, Math.round(bars ?? 1))), notes, ...(own ? { timeSig: own } : {}),
    ...(key ? { key } : {}), ...(drums ? { drums } : {}), ...(controls ? { controls } : {}), ...(colour === undefined ? {} : { colour: ((Math.round(colour) % 8) + 8) % 8 }),
  };
}

function knownTimeSig(x: unknown): TimeSignature | null {
  if (!isObj(x)) return null;
  const n = num(x.num), d = num(x.den);
  if (n === undefined || !(d === 2 || d === 4 || d === 8 || d === 16) || n < 1 || n > 16) return null;
  const beats = Math.round(n), groups = Array.isArray(x.groups) ? x.groups.map(Number) : [];
  // Felt beats are kept only when they fill the bar exactly.
  const fits = d >= 8 && groups.length > 0 && groups.every((g) => Number.isInteger(g) && g > 0) && groups.reduce((a, g) => a + g, 0) === beats;
  return { num: beats, den: d, ...(fits ? { groups } : {}) };
}
const parseTimeSig = (x: unknown): TimeSignature => knownTimeSig(x) ?? COMMON_TIME;

/** The metre of a section: its own, or else that of the song. Nothing else may decide this. */
export const sectionSig = (p: { timeSig: TimeSignature }, s: Pick<Section, 'timeSig'> | undefined): TimeSignature => s?.timeSig ?? p.timeSig;

/** The key of a section: its own, or else that of the song. */
export const sectionKey = (p: SongKey, s: Pick<Section, 'key'> | undefined): SongKey => s?.key ?? { tonic: p.tonic, mode: p.mode };

/** Length of one pass of a section: its chords, its notes or its minimum bars, whichever is longest, in whole bars. `ts` is the metre of the song. */
export function sectionTicks(s: Section, ts: TimeSignature): number {
  const bar = barTicks(sectionSig({ timeSig: ts }, s));
  let end = s.chords.reduce((m, c) => m + c.beats * PPQ, 0);
  // Bars written out in full by the chords set the length even when they do not fill the last bar.
  const chordEnd = end;
  for (const list of Object.values(s.notes)) for (const n of list) end = Math.max(end, n.start + 1);
  if (end === chordEnd && chordEnd >= s.bars * bar) return chordEnd;
  return Math.max(s.bars * bar, Math.ceil(end / bar) * bar);
}

export function playbackForGenre(genre: GenreId, base?: Partial<PlaybackSettings>, ts: TimeSignature = COMMON_TIME): PlaybackSettings {
  const d = GENRE_DEFAULTS[genre];
  return {
    instrument: d.instrument,
    comp: d.comp,
    bass: d.bass,
    drumsOn: base?.drumsOn ?? true,
    drumPreset: d.drums,
    drums: fitDrums(DRUM_PRESETS[d.drums].pattern, stepsPerBar(ts)),
    swing: d.swing,
    humanize: base?.humanize ?? true,
    metronome: base?.metronome ?? false,
    countIn: base?.countIn ?? false,
    loop: base?.loop ?? true,
    mix: base?.mix ? { ...base.mix } : { chords: 0.8, bass: 0.75, drums: 0.7, click: 0.5 },
    ...(base?.pan ? { pan: { ...base.pan } } : {}),
    mute: base?.mute ? { ...base.mute } : { chords: false, bass: false, drums: false },
    solo: base?.solo ? { ...base.solo } : { chords: false, bass: false, drums: false },
  };
}

/** True when the band settings are still exactly what the genre chose (so a genre change may replace them). */
export function isGenreSound(pb: PlaybackSettings, genre: GenreId): boolean {
  const d = GENRE_DEFAULTS[genre];
  return pb.instrument === d.instrument && pb.comp === d.comp && pb.bass === d.bass && pb.drumPreset === d.drums && Math.abs(pb.swing - d.swing) < 0.005;
}

function parseDrums<T extends DrumPattern | null>(x: unknown, fallback: T, steps: number): DrumPattern | T {
  if (!isObj(x)) return fallback;
  const out = {} as DrumPattern;
  for (const v of DRUM_VOICES) {
    const row = x[v];
    out[v] = Array.from({ length: steps }, (_, i) => (Array.isArray(row) ? row[i] === true : false));
  }
  return out;
}

function parsePlayback(x: unknown, genre: GenreId, ts: TimeSignature): PlaybackSettings {
  const d = playbackForGenre(genre, undefined, ts);
  if (!isObj(x)) return d;
  const mix = isObj(x.mix) ? x.mix : {};
  const flags = (v: unknown) => { const o = isObj(v) ? v : {}; return { chords: o.chords === true, bass: o.bass === true, drums: o.drums === true }; };
  const sides = isObj(x.pan) ? x.pan : {}, pan = Object.fromEntries(BAND_CHANNELS.map((c) => [c, within(sides[c], -1, 1, 0)] as const).filter(([, v]) => v !== 0));
  const preset = typeof x.drumPreset === 'string' && (x.drumPreset === 'custom' || Object.hasOwn(DRUM_PRESETS, x.drumPreset)) ? x.drumPreset : d.drumPreset;
  return {
    instrument: oneOf<ChordInstrument>(x.instrument, INSTRUMENTS, d.instrument),
    comp: oneOf<CompStyle>(x.comp, COMP_STYLES.map((c) => c.value), d.comp),
    bass: oneOf<BassStyle>(x.bass, BASS_STYLES.map((b) => b.value), d.bass),
    drumsOn: bool(x.drumsOn, d.drumsOn),
    drumPreset: preset,
    drums: parseDrums(x.drums, d.drums, stepsPerBar(ts)),
    swing: unit(x.swing, d.swing),
    humanize: bool(x.humanize, d.humanize),
    metronome: bool(x.metronome, d.metronome),
    countIn: bool(x.countIn, d.countIn),
    loop: bool(x.loop, d.loop),
    mix: { chords: unit(mix.chords, d.mix.chords), bass: unit(mix.bass, d.mix.bass), drums: unit(mix.drums, d.mix.drums), click: unit(mix.click, d.mix.click) },
    ...(Object.keys(pan).length ? { pan } : {}),
    mute: flags(x.mute),
    solo: flags(x.solo),
  };
}

/** Keep a song to a length that can be played: repeats go first, the longest section's before others. False when that is not enough. */
function fitLength(sections: Section[], ts: TimeSignature): boolean {
  const parts = sections.map((s) => ({ s, ticks: sectionTicks(s, ts) }));
  let total = parts.reduce((n, { s, ticks }) => n + ticks * s.repeat, 0);
  for (const { s, ticks } of parts.sort((a, b) => b.ticks * b.s.repeat - a.ticks * a.s.repeat)) {
    if (total <= MAX_SONG_TICKS) break;
    total -= ticks * (s.repeat - 1);
    s.repeat = 1;
  }
  return total <= MAX_SONG_TICKS;
}

/**
 * Validate and repair an untrusted song. Returns null only when nothing usable is left
 * (not an object, no usable section, or far too long to play). A song saved by a newer StageWrite is also refused:
 * reading it here would silently drop whatever this version does not know.
 */
export function parseProject(x: unknown): Project | null {
  if (!isObj(x) || !Array.isArray(x.sections)) return null;
  if ((num(x.schemaVersion) ?? 0) > SCHEMA_VERSION) return null;
  const trackSeen = new Set<string>();
  const tracks = (Array.isArray(x.tracks) ? x.tracks : []).slice(0, LIMITS.tracks).map(parseTrack)
    .filter((t): t is Track => t !== null && !trackSeen.has(t.id) && !!trackSeen.add(t.id));
  const timeSig = parseTimeSig(x.timeSig);
  const sections = x.sections.slice(0, LIMITS.sections).map((s, i) => parseSection(s, i, trackSeen, timeSig)).filter((s): s is Section => s !== null);
  if (!sections.length) return null;
  const genre = oneOf<GenreId>(x.genre, GENRES, 'pop');
  if (!fitLength(sections, timeSig)) return null;
  const mode = oneOf<ModeId>(x.mode, MODES, 'major');
  const now = Date.now();
  const createdAt = num(x.createdAt) ?? now;
  const len = num(x.length);
  const daw = (num(x.schemaVersion) ?? 0) >= 4 ? cleanDaw(parseDaw(x), tracks) : emptyDaw();
  const performance = parsePerformance(x.performance, new Set([...BAND_CHANNELS, ...trackSeen]), new Set(sections.map((s) => s.id)));
  const song: Project = {
    ...daw,
    schemaVersion: SCHEMA_VERSION,
    id: str(x.id, 40, uid()),
    name: str(x.name, LIMITS.name, 'Untitled song'),
    tonic: pc(x.tonic) ?? 0,
    mode,
    genre,
    mood: oneOf<MoodId>(x.mood, MOODS, (Object.keys(MOODS) as MoodId[]).find((m) => MOODS[m].mode === mode) ?? 'happy'),
    complexity: oneOf<Complexity>(x.complexity, ['simple', 'standard', 'rich'], 'standard'),
    length: len === 8 ? 8 : 4,
    bpm: clampBpm(num(x.bpm) ?? GENRES[genre].bpm),
    timeSig,
    tracks,
    sections,
    activeSection: Math.min(sections.length - 1, Math.max(0, Math.round(num(x.activeSection) ?? 0))),
    notes: typeof x.notes === 'string' ? x.notes.slice(0, LIMITS.notes) : '',
    playback: parsePlayback(x.playback, genre, timeSig),
    ...(performance ? { performance } : {}),
    folder: typeof x.folder === 'string' ? x.folder.trim().slice(0, LIMITS.folder) : '',
    favourite: x.favourite === true,
    createdAt,
    updatedAt: num(x.updatedAt) ?? createdAt,
  };
  return { ...song, schemaVersion: formatOf(song) };
}

// ---------- share links ----------

const packTs = (ts: TimeSignature) => [ts.num, ts.den, ...(ts.groups ? [ts.groups] : [])];
const unpackTs = (x: unknown) => (Array.isArray(x) ? { num: x[0], den: x[1], groups: x[2] } : undefined);

/** A style without the names of its parts: preset, recordings, settings. What is missing at the end is left out. */
const packStyle = ({ preset, set, params }: PlayStyle) => { const all = [preset ?? 0, set ?? 0, params ?? 0]; while (all.length && !all.at(-1)) all.pop(); return all; };
const unpackStyle = (x: unknown) => { const [preset, set, params] = Array.isArray(x) ? x : []; return { preset, set, params }; };
/** The performance, with the tracks and the sections by their number. */
const packPerformance = (p: Project, f: Performance, tracks: readonly Track[]) => [
  f.seed, packStyle(f.song),
  [...BAND_CHANNELS, ...tracks.map((t) => t.id)].flatMap((id, i) => (f.channels[id] ? [[i, packStyle(f.channels[id])]] : [])),
  p.sections.flatMap((s, i) => (f.sections[s.id] === undefined ? [] : [[i, f.sections[s.id]]])),
];
/** As it is kept in a song, for `parsePerformance` to look through. A link without one is from before version 6. */
function unpackPerformance(x: unknown, tracks: readonly string[], sections: readonly string[]) {
  if (!Array.isArray(x)) return undefined;
  const ids = [...BAND_CHANNELS, ...tracks], by = (list: unknown, names: readonly string[]) => (Array.isArray(list) ? list.slice(0, names.length) : []).flatMap((e: unknown): [string, unknown][] => (Array.isArray(e) && typeof e[0] === 'number' && names[e[0]] ? [[names[e[0]], e[1]]] : []));
  return { seed: x[0], song: unpackStyle(x[1]), channels: Object.fromEntries(by(x[2], ids).map(([id, s]) => [id, unpackStyle(s)])), sections: Object.fromEntries(by(x[3], sections)) };
}

/**
 * Compact share payload: chords, melody tracks, metre, lyrics and how the song is performed. Band settings
 * follow the genre on the other side. Links from every earlier version still open.
 */
export function encodeShare(p: Project): string {
  // Recordings cannot travel in a link.
  const noted = noteTracks(p);
  const compact = {
    v: 3, n: p.name, t: p.tonic, m: p.mode, g: p.genre, b: p.bpm, o: p.notes.slice(0, 2000) || undefined,
    q: packTs(p.timeSig),
    k: noted.length ? noted.map((t) => [t.name, t.instrument, t.volume, t.pan, t.clef, ...(t.kind === 'instrument' && t.patch?.type === 'samples' ? [t.patch.set, ...(Object.keys(t.patch.params).length ? [t.patch.params] : [])] : [])]) : undefined,
    s: p.sections.map((s) => [
      s.name, s.repeat, s.chords.map((c) => [c.root, c.quality, c.beats, c.bass ?? -1]), s.bars,
      noted.map((t) => (s.notes[t.id] ?? []).flatMap((n) => [n.pitch, n.start, n.dur, n.vel])), ...(s.timeSig || s.key ? [s.timeSig ? packTs(s.timeSig) : null] : []), ...(s.key ? [[s.key.tonic, s.key.mode]] : []),
    ]),
    ...(p.band.length < 3 ? { x: p.band, y: p.gone } : {}),
    ...(p.performance ? { f: packPerformance(p, p.performance, noted) } : {}),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode a share code into a validated new song (fresh id), or null if the link is damaged. */
export function decodeShare(code: string): Project | null {
  try {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const c: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
    if (!isObj(c) || !Array.isArray(c.s)) return null;
    const now = Date.now();
    const trackIds: string[] = [], sectionIds = c.s.map(() => uid());
    const tracks = (Array.isArray(c.k) ? c.k : []).map((t: unknown) => {
      const [name, instrument, volume, pan, clef, set, params] = Array.isArray(t) ? t : [], info = typeof set === 'string' ? infoOf(set) : undefined;
      const id = uid();
      trackIds.push(id);
      return { id, name, instrument, volume, pan, clef, ...(info ? { patch: { type: 'samples', set, name: info.name, params } } : {}) };
    });
    const unpack = (flat: unknown) => {
      const out = [];
      if (Array.isArray(flat)) for (let i = 0; i + 3 < flat.length; i += 4) out.push({ pitch: flat[i], start: flat[i + 1], dur: flat[i + 2], vel: flat[i + 3] });
      return out;
    };
    return parseProject({
      // Links from before the band could be deleted do not mention it. The rest of the studio half never travels in a link.
      ...(Array.isArray(c.x) ? { ...emptyDaw(), schemaVersion: SCHEMA_VERSION, band: c.x, gone: c.y } : {}),
      timeSig: unpackTs(c.q), tracks, performance: unpackPerformance(c.f, trackIds, sectionIds),
      id: uid(), name: typeof c.n === 'string' ? c.n : 'Shared song', tonic: c.t, mode: c.m, genre: c.g, bpm: c.b, notes: c.o,
      sections: c.s.map((s: unknown, i) => {
        const [name, repeat, chords, bars, parts, sig, key] = Array.isArray(s) ? s : [];
        return {
          id: sectionIds[i], name, repeat, bars, timeSig: unpackTs(sig), key: Array.isArray(key) ? { tonic: key[0], mode: key[1] } : undefined,
          notes: Object.fromEntries(trackIds.map((id, i) => [id, unpack(Array.isArray(parts) ? parts[i] : undefined)])),
          chords: Array.isArray(chords) ? chords.map((ch: unknown) => {
            const [root, quality, beats, bass] = Array.isArray(ch) ? ch : [];
            return { root, quality, beats, bass };
          }) : [],
        };
      }),
      createdAt: now, updatedAt: now,
    });
  } catch {
    return null;
  }
}
