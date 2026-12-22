// One gate for every song that enters the app: the autosaved library, imported backups,
// share links and legacy drafts. Anything unknown is repaired or dropped here, so the UI
// can trust a Project completely.
import {
  clampBpm, GENRES, MODES, MOODS, QUALITIES, uid,
  type Chord, type Complexity, type GenreId, type ModeId, type MoodId, type Quality,
} from '../music/theory';
import {
  BASS_STYLES, cloneDrums, COMP_STYLES, DRUM_PRESETS, DRUM_VOICES, GENRE_DEFAULTS, INSTRUMENTS, STEPS_PER_BAR,
  type BassStyle, type ChordInstrument, type CompStyle, type DrumPattern,
} from '../audio/presets';

export const SCHEMA_VERSION = 2;

export interface Section { id: string; name: string; chords: Chord[]; repeat: number }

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
}

export interface Project {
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
  sections: Section[];
  activeSection: number;
  notes: string;
  playback: PlaybackSettings;
  createdAt: number;
  updatedAt: number;
}

export const LIMITS = { name: 80, sectionName: 24, notes: 20000, sections: 32, chordsPerSection: 64, repeat: 8 };
export const CHORD_BEATS = [1, 2, 3, 4, 6, 8] as const;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)) ? Number(x) : undefined);
const pc = (x: unknown): number | undefined => { const n = num(x); return n === undefined ? undefined : ((Math.round(n) % 12) + 12) % 12; };
const str = (x: unknown, max: number, fallback: string) => (typeof x === 'string' && x.trim() ? x.slice(0, max) : fallback);
const oneOf = <T extends string>(x: unknown, allowed: readonly T[] | Record<T, unknown>, fallback: T): T => {
  const list = (Array.isArray(allowed) ? allowed : Object.keys(allowed)) as readonly string[];
  return typeof x === 'string' && list.includes(x) ? (x as T) : fallback;
};
const bool = (x: unknown, fallback: boolean) => (typeof x === 'boolean' ? x : fallback);
const unit = (x: unknown, fallback: number) => { const n = num(x); return n === undefined ? fallback : Math.min(1, Math.max(0, n)); };

export function parseChord(x: unknown): Chord | null {
  if (!isObj(x)) return null;
  const root = pc(x.root);
  if (root === undefined) return null;
  const quality = oneOf<Quality>(x.quality, QUALITIES, '');
  const beatsRaw = num(x.beats);
  const beats = beatsRaw !== undefined && (CHORD_BEATS as readonly number[]).includes(beatsRaw) ? beatsRaw : 4;
  const bass = x.bass === undefined || x.bass === null || num(x.bass) === -1 ? undefined : pc(x.bass);
  const chord: Chord = { id: str(x.id, 40, uid()), root, quality, beats };
  if (bass !== undefined && bass !== root) chord.bass = bass;
  if (x.locked === true) chord.locked = true;
  return chord;
}

function parseSection(x: unknown, i: number): Section | null {
  if (!isObj(x) || !Array.isArray(x.chords)) return null;
  const chords = x.chords.slice(0, LIMITS.chordsPerSection).map(parseChord).filter((c): c is Chord => c !== null);
  if (!chords.length) return null;
  const repeat = Math.min(LIMITS.repeat, Math.max(1, Math.round(num(x.repeat) ?? 1)));
  return { id: str(x.id, 40, uid()), name: str(x.name, LIMITS.sectionName, `Part ${i + 1}`), chords, repeat };
}

export function playbackForGenre(genre: GenreId, base?: Partial<PlaybackSettings>): PlaybackSettings {
  const d = GENRE_DEFAULTS[genre];
  return {
    instrument: d.instrument,
    comp: d.comp,
    bass: d.bass,
    drumsOn: base?.drumsOn ?? true,
    drumPreset: d.drums,
    drums: cloneDrums(DRUM_PRESETS[d.drums].pattern),
    swing: d.swing,
    humanize: base?.humanize ?? true,
    metronome: base?.metronome ?? false,
    countIn: base?.countIn ?? false,
    loop: base?.loop ?? true,
    mix: base?.mix ? { ...base.mix } : { chords: 0.8, bass: 0.75, drums: 0.7, click: 0.5 },
  };
}

/** True when the band settings are still exactly what the genre chose (so a genre change may replace them). */
export function isGenreSound(pb: PlaybackSettings, genre: GenreId): boolean {
  const d = GENRE_DEFAULTS[genre];
  return pb.instrument === d.instrument && pb.comp === d.comp && pb.bass === d.bass && pb.drumPreset === d.drums && Math.abs(pb.swing - d.swing) < 0.005;
}

function parseDrums(x: unknown, fallback: DrumPattern): DrumPattern {
  if (!isObj(x)) return cloneDrums(fallback);
  const out = {} as DrumPattern;
  for (const v of DRUM_VOICES) {
    const row = x[v];
    out[v] = Array.from({ length: STEPS_PER_BAR }, (_, i) => (Array.isArray(row) ? row[i] === true : false));
  }
  return out;
}

function parsePlayback(x: unknown, genre: GenreId): PlaybackSettings {
  const d = playbackForGenre(genre);
  if (!isObj(x)) return d;
  const mix = isObj(x.mix) ? x.mix : {};
  const preset = typeof x.drumPreset === 'string' && (x.drumPreset === 'custom' || x.drumPreset in DRUM_PRESETS) ? x.drumPreset : d.drumPreset;
  return {
    instrument: oneOf<ChordInstrument>(x.instrument, INSTRUMENTS, d.instrument),
    comp: oneOf<CompStyle>(x.comp, COMP_STYLES.map((c) => c.value), d.comp),
    bass: oneOf<BassStyle>(x.bass, BASS_STYLES.map((b) => b.value), d.bass),
    drumsOn: bool(x.drumsOn, d.drumsOn),
    drumPreset: preset,
    drums: parseDrums(x.drums, d.drums),
    swing: unit(x.swing, d.swing),
    humanize: bool(x.humanize, d.humanize),
    metronome: bool(x.metronome, d.metronome),
    countIn: bool(x.countIn, d.countIn),
    loop: bool(x.loop, d.loop),
    mix: { chords: unit(mix.chords, d.mix.chords), bass: unit(mix.bass, d.mix.bass), drums: unit(mix.drums, d.mix.drums), click: unit(mix.click, d.mix.click) },
  };
}

/**
 * Validate and repair an untrusted song. Returns null only when nothing usable is left
 * (not an object, or no section with at least one valid chord).
 */
export function parseProject(x: unknown): Project | null {
  if (!isObj(x) || !Array.isArray(x.sections)) return null;
  const sections = x.sections.slice(0, LIMITS.sections).map(parseSection).filter((s): s is Section => s !== null);
  if (!sections.length) return null;
  const genre = oneOf<GenreId>(x.genre, GENRES, 'pop');
  const mode = oneOf<ModeId>(x.mode, MODES, 'major');
  const now = Date.now();
  const createdAt = num(x.createdAt) ?? now;
  const len = num(x.length);
  return {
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
    sections,
    activeSection: Math.min(sections.length - 1, Math.max(0, Math.round(num(x.activeSection) ?? 0))),
    notes: typeof x.notes === 'string' ? x.notes.slice(0, LIMITS.notes) : '',
    playback: parsePlayback(x.playback, genre),
    createdAt,
    updatedAt: num(x.updatedAt) ?? createdAt,
  };
}

// ---------- share links ----------

/** Compact share payload. Lyrics are included; band settings follow the genre on the other side. */
export function encodeShare(p: Project): string {
  const compact = {
    v: SCHEMA_VERSION, n: p.name, t: p.tonic, m: p.mode, g: p.genre, b: p.bpm, o: p.notes.slice(0, 2000) || undefined,
    s: p.sections.map((s) => [s.name, s.repeat, s.chords.map((c) => [c.root, c.quality, c.beats, c.bass ?? -1])]),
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
    return parseProject({
      id: uid(), name: typeof c.n === 'string' ? c.n : 'Shared song', tonic: c.t, mode: c.m, genre: c.g, bpm: c.b, notes: c.o,
      sections: c.s.map((s: unknown) => {
        const [name, repeat, chords] = Array.isArray(s) ? s : [];
        return {
          name, repeat,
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
