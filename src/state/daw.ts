// The studio half of a song: recordings on the timeline, the signal path, automation, tempo changes
// and drum patterns. Everything here is plain data that is checked on the way in, like the rest of
// the song. Sound itself is never in here, only the ids of files in the asset store (state/assets.ts).
import { BPM_MAX, BPM_MIN, uid } from '../music/theory';
import type { TempoPoint } from '../music/tempo';
import type { GenRecipe } from '../music/generate/types';
import { parseRecipe } from './generated';
import { bool, isObj, listOf, num, oneOf, safeId, str, unique, unit, within } from './parse';

export type { TempoPoint } from '../music/tempo';

// ---------- channels ----------

/** Channels played by the band: they follow the chords instead of holding notes. A song has any of them, or none. */
export type BandChannel = 'chords' | 'bass' | 'drums';
export const BAND_CHANNELS: BandChannel[] = ['chords', 'bass', 'drums'];

/** How a channel is shown. Nothing here changes the sound. Tracks keep their name and colour themselves. */
export interface ChannelLook { name?: string; colour?: number; icon?: string; hidden?: boolean; /** The folder it is in. */ stack?: string }
/** A folder of tracks on the timeline and in the mixer. */
export interface TrackStack { id: string; name: string; colour: number; closed: boolean; /** The bus its tracks go through, when they share one. */ bus?: string; /** Moving the fader of one of its tracks moves them all. */ linked?: true }

// ---------- recordings on the timeline ----------

/** Moves a moment of the source to another place, for quantising and matching tempo. Seconds. */
export interface WarpPoint { src: number; dst: number }

/**
 * A piece of an audio file on a track. Edits never touch the file: they are all numbers here, so every
 * one of them can be undone. `offset`, `length` and fades are in seconds of the sound as it is heard,
 * after stretching, so audio keeps its length when the tempo changes.
 */
/** One sung or played note of a file, and what is done to its pitch. */
export interface TuneNote {
  id: string;
  /** Seconds of the file as it was recorded. */
  start: number;
  end: number;
  /** Semitones, with fractions. */
  shift: number;
  /** How much stays of the slow wandering within the note, 0..1. */
  drift: number;
  /** How much stays of the quick movement, such as vibrato, 0..1. */
  vibrato: number;
}
/** Semitones a note can be moved by, up or down. */
export const TUNE_RANGE = 24;
/** A note that sounds as it was sung. */
export const isNeutral = (n: Pick<TuneNote, 'shift' | 'drift' | 'vibrato'>) => !n.shift && n.drift === 1 && n.vibrato === 1;

/** A moment at which something is struck, in seconds of the file as it was recorded. It changes no sound: fitting to the beat and marking go by it. */
export interface Hit { at: number; /** Put there by the user. */ hand?: true; /** Taken away by the user. It stays in the list, so that looking again does not bring it back. */ off?: true }
/** A stretch of the file that is turned down, such as a breath. Seconds of the file as it was recorded. */
export interface Dip { start: number; end: number; /** Decibels, 0 or below. */ db: number }
export const DIP_FLOOR = -60;
/** What stretching has to keep: a voice, or drums, which are cut between the markers and never stretched. */
export type Character = 'voice' | 'drums';

export interface AudioClip {
  id: string;
  trackId: string;
  name: string;
  /** File in the asset store. */
  asset: string;
  /** Song tick at which it starts. */
  start: number;
  offset: number;
  length: number;
  /** 1 leaves the level alone. */
  gain: number;
  fadeIn: number;
  fadeOut: number;
  mute: boolean;
  reverse: boolean;
  mono: boolean;
  /** Repeat `loopLength` seconds from `offset` for as long as the clip lasts. 0 plays it once. */
  loopLength: number;
  /** Times as long as the original: 2 is half speed. Pitch stays. */
  stretch: number;
  /** Semitones, with fractions. Length stays. */
  pitch: number;
  warp: WarpPoint[];
  /** Notes of the recording that were looked at by hand. Empty leaves it as it was sung. */
  tune: TuneNote[];
  /** Takes of the same passage share this. Only the chosen one is not muted. */
  takes: string | null;
  /** Its number among the takes, once parts of them were put together. Until then their order counts. */
  take?: number;
  /** A part of a take that is heard. The takes themselves then stay whole and muted beside the parts. See state/takes.ts. */
  piece?: boolean;
  colour: number | null;
  /** Hits that were found or put in by hand. None while nobody looked for them. */
  hits?: Hit[];
  /** A full mix when missing. */
  character?: Character;
  /** Semitones that the formants move by. They follow the pitch when missing, and stay where they are at 0. */
  formants?: number;
  dips?: Dip[];
}

export const CLIP_DEFAULTS = {
  offset: 0, gain: 1, fadeIn: 0, fadeOut: 0, mute: false, reverse: false, mono: false, loopLength: 0, stretch: 1, pitch: 0, warp: [] as WarpPoint[], tune: [] as TuneNote[], takes: null, colour: null,
} satisfies Partial<AudioClip>;

/** Shortest piece that can be left by trimming and splitting. */
export const MIN_CLIP_SECONDS = 0.01;
export const STRETCH_MIN = 0.25, STRETCH_MAX = 4;

export const newClip = (c: Pick<AudioClip, 'trackId' | 'name' | 'asset' | 'start' | 'length'> & Partial<AudioClip>): AudioClip => ({ ...CLIP_DEFAULTS, id: uid() + uid(), ...c });

// ---------- signal path ----------

/** One effect on a channel. `type` names an entry in audio/fx/registry.ts; one it does not know is kept and passed through. */
export interface Insert {
  id: string;
  type: string;
  on: boolean;
  /** Values in their own units, by parameter id. What is missing has its default. */
  params: Record<string, number>;
  /** How much of the effect is heard beside its own unprocessed input, 0..1. Missing is all of it, and then nothing is added to the path. */
  mix?: number;
  /** An impulse response or another file the effect needs. */
  asset?: string;
  /** Channel whose sound moves this effect instead of its own. Taken after that channel's effects and before its fader, so it also works muted. */
  side?: string;
  /** State of a hosted plugin, as the plugin gave it. */
  state?: unknown;
}

/**
 * What every effect has, whatever its type: `fx:<insert id>:` and one of these names the blend with its input and
 * the switch. No control of an effect can be meant by them, because those are called by letters and digits.
 */
export const BLEND = '~mix', SWITCH = '~on';

/** One control that a macro moves, between two places on the way of its knob, 0..1. `from` may be above `to`. */
export interface MacroMap { insert: string; param: string; from: number; to: number }
/** A knob of a channel that moves several controls of its effects at once. `value` is 0..1. See state/macros.ts. */
export interface Macro { id: string; name: string; value: number; maps: MacroMap[] }

export interface Send { bus: string; level: number; pre: boolean }

/** What a channel does to its sound besides level and pan. Channels without an entry do nothing. */
export interface ChannelStrip {
  inserts: Insert[];
  sends: Send[];
  /** 'master' or a bus id. */
  output: string;
  /** Decibels before the first effect. None is 0. */
  trim?: number;
  /** Turns the wave upside down before the first effect. */
  invert?: boolean;
  /** None when missing. They write into `inserts` and make no sound of their own. */
  macros?: Macro[];
}
export const TRIM_RANGE = 24;
export const EMPTY_STRIP: ChannelStrip = { inserts: [], sends: [], output: 'master' };

/** A channel that is fed by other channels: a group, or the return of an effect that is sent to. */
export interface Bus { id: string; name: string; colour: number; volume: number; pan: number; mute: boolean; solo: boolean }

/**
 * classic: the glue compressor and limiter every StageWrite 3 song was mixed through. clean: nothing but
 * the effects on the master channel.
 */
export type MasterStyle = 'classic' | 'clean';
export interface MasterSettings { style: MasterStyle; volume: number }

// ---------- instruments ----------

/** Sound of a pad or sampler: `asset:<id>` for a file of the user, `sample:<path>` for a bundled recording, `drum:<name>` for a synthesised drum. */
export type SoundRef = string;

export interface Pad {
  /** MIDI note that plays it. */
  note: number;
  name: string;
  sound: SoundRef;
  /** Part of the sound to play, as shares of its length. */
  start: number;
  end: number;
  gain: number;
  pan: number;
  /** Semitones. */
  pitch: number;
  reverse: boolean;
  attack: number;
  release: number;
  /** Plays to its end however short the note is. */
  oneShot: boolean;
  /** Pads with the same number above 0 silence each other. */
  choke: number;
  /** Tone: cutoff of a low-pass, in Hz. */
  tone: number;
  mute: boolean;
  /** While any pad is soloed, only soloed pads sound. */
  solo: boolean;
}
export const PAD_DEFAULTS = { start: 0, end: 1, gain: 1, pan: 0, pitch: 0, reverse: false, attack: 0, release: 0.02, oneShot: true, choke: 0, tone: 20000, mute: false, solo: false };

export interface SynthPatch { type: 'synth'; preset: string; name: string; params: Record<string, number> }
/** Bundled or downloaded recordings of an instrument, by the id of the set. */
export interface SamplesPatch { type: 'samples'; set: string; name: string; params: Record<string, number> }
export interface SamplerPatch { type: 'sampler'; name: string; sound: SoundRef; params: Record<string, number> }
export interface PadsPatch { type: 'pads'; name: string; pads: Pad[] }
/** Part of the keyboard, or of the loudness, that one recording plays. */
export interface Zone {
  sound: SoundRef;
  /** Lowest and highest key and velocity, all included. */
  low: number; high: number; soft: number; loud: number;
  /** Key at which the recording sounds as it was made. */
  root: number;
  /** Semitones, with fractions. */
  tune: number;
  gain: number;
  pan: number;
  /** Seconds between which a held note goes round. Equal means it does not. */
  loopStart: number; loopEnd: number;
  /** Settings of the sampler that are its own, such as its envelope. What is set for the whole instrument comes first. `choke` is a group whose notes silence each other. */
  params?: Record<string, number>;
}
/** Several recordings across the keyboard: made by hand, or read from a SoundFont. */
export interface ZonesPatch { type: 'zones'; name: string; zones: Zone[]; params: Record<string, number> }
export type Patch = SynthPatch | SamplesPatch | SamplerPatch | PadsPatch | ZonesPatch;

// ---------- drum patterns ----------

export interface Step {
  at: number; vel: number;
  /** Chance of being played, 0..1. */
  prob: number;
  /** Times it is struck within its length, 1 when missing. */
  roll?: number;
  /** A roll that gets louder, or softer. Even when missing. */
  ramp?: 1 | -1;
  /** Ticks it sounds after its place, or before it when negative. */
  shift?: number;
  /** Semitones above the pad. */
  pitch?: number;
  /** Moves it to the left or right of where the pad is, -1..1. */
  pan?: number;
}
/** How far off its place a step may sound: half of the longest step. */
export const MAX_SHIFT = 240;
/** `swing` is the share of the swing of the pattern that the lane follows, 1 when missing. */
export interface PatternLane { note: number; steps: Step[]; swing?: number }
/** `steps` sixteenths long, unless `grid` gives another length in ticks for one step, as triplets need. */
export interface Pattern { id: string; name: string; steps: number; grid?: number; swing: number; humanize: number; lanes: PatternLane[] }
/** A pattern on the timeline, repeated for as long as the block lasts. */
export interface PatternBlock { id: string; trackId: string; patternId: string; start: number; length: number; /** Ticks of the pattern that are skipped at its beginning. */ lead?: number }

// ---------- automation, tempo and markers ----------

/** The line from this point to the next: straight, eased at both ends, a step, or bent so that it sets off slowly or fast. */
export type Curve = 'linear' | 'smooth' | 'hold' | 'slow' | 'fast';
export const CURVES: readonly Curve[] = ['linear', 'smooth', 'hold', 'slow', 'fast'];
export interface AutoPoint { id: string; tick: number; /** 0..1 across the range of the target. */ value: number; curve: Curve }
/** `target` is volume, pan, mute, `fx:<insert id>:<param>` with BLEND and SWITCH for what every effect has, `send:<bus id>` or `inst:<param>`. */
export interface AutomationLane { id: string; channel: string; target: string; on: boolean; points: AutoPoint[] }

export interface Marker { id: string; tick: number; name: string }

export interface DawState {
  tempo: TempoPoint[];
  markers: Marker[];
  clips: AudioClip[];
  buses: Bus[];
  /** By channel id: a band channel, a track, a bus or 'master'. */
  strips: Record<string, ChannelStrip>;
  automation: AutomationLane[];
  master: MasterSettings;
  patterns: Pattern[];
  blocks: PatternBlock[];
  /** Channels that play a recording of themselves, to save work. Only while playing: exports use the originals. */
  freezes: Record<string, Freeze>;
  /** Which channels of the band the song has. One that was deleted stays away until the user asks for it. */
  band: BandChannel[];
  /** Channels of the band that the user took out, so that music which needs one does not bring it back. */
  gone?: BandChannel[];
  /** Channels and tracks from top to bottom. Empty is the band and then the tracks; ask `channelOrder`. */
  order: string[];
  looks: Record<string, ChannelLook>;
  stacks: TrackStack[];
  /** Notes about the song that are not lyrics. */
  memo: string;
  /** How the song was generated. It makes no sound, and is only there so that one part can be written anew. */
  recipe?: GenRecipe;
}

export interface Freeze {
  asset: string;
  /** Length of the file, with what rings on after the song. */
  seconds: number;
}

export const DAW_LIMITS = { clips: 4000, buses: 24, inserts: 16, sends: 8, lanes: 200, points: 5000, tempo: 500, markers: 200, patterns: 128, blocks: 2000, pads: 128, steps: 64, params: 128, warp: 2000, tune: 4000, hits: 4000, dips: 1000, zones: 1024, stacks: 32, macros: 8, macroMaps: 16, memo: 20000 };

/** What a song without any studio work has. */
export const emptyDaw = (style: MasterStyle = 'classic'): DawState => ({
  tempo: [], markers: [], clips: [], buses: [], strips: {}, automation: [], master: { style, volume: style === 'classic' ? 0.9 : 1 }, patterns: [], blocks: [], freezes: {}, band: BAND_CHANNELS, order: [], looks: {}, stacks: [], memo: '',
});

const MAX_TICK = 1e9;
const id = (x: unknown) => safeId(x) ?? uid() + uid();
const tick = (x: unknown) => { const n = num(x); return n === undefined || n < 0 || n > MAX_TICK ? null : Math.round(n); };

const colour = (x: unknown) => { const n = num(x); return n === undefined ? null : ((Math.round(n) % 8) + 8) % 8; };

function parseParams(x: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (isObj(x)) for (const [k, v] of Object.entries(x).slice(0, DAW_LIMITS.params)) { const n = num(v); if (n !== undefined && safeId(k)) out[k] = n; }
  return out;
}

export function parseClip(x: unknown): AudioClip | null {
  if (!isObj(x)) return null;
  const asset = safeId(x.asset), trackId = safeId(x.trackId), start = tick(x.start), length = num(x.length);
  if (!asset || !trackId || start === null || length === undefined || length <= 0) return null;
  const long = Math.min(36_000, Math.max(MIN_CLIP_SECONDS, length));
  const warp = listOf(x.warp, DAW_LIMITS.warp, (w) => (isObj(w) && num(w.src) !== undefined && num(w.dst) !== undefined ? { src: Math.max(0, num(w.src)!), dst: Math.max(0, num(w.dst)!) } : null))
    .sort((a, b) => a.src - b.src).filter((w, i, all) => !i || (w.src > all[i - 1].src && w.dst > all[i - 1].dst));
  const used = new Set<string>();
  const tune = listOf(x.tune, DAW_LIMITS.tune, (n) => {
    const from = isObj(n) ? num(n.start) : undefined, to = isObj(n) ? num(n.end) : undefined;
    if (!isObj(n) || from === undefined || to === undefined || from < 0 || to > 36_000 || to - from < 0.001) return null;
    const own = safeId(n.id), name = own && !used.has(own) ? own : uid() + uid();
    used.add(name);
    return { id: name, start: from, end: to, shift: within(n.shift, -TUNE_RANGE, TUNE_RANGE, 0), drift: within(n.drift, 0, 1, 1), vibrato: within(n.vibrato, 0, 1, 1) };
  }).sort((a, b) => a.start - b.start).reduce<TuneNote[]>((all, n) => { if (!all.length || n.start >= all[all.length - 1].end - 1e-6) all.push(n); return all; }, []);
  const hits = listOf(x.hits, DAW_LIMITS.hits, (h): Hit | null => { const at = isObj(h) ? num(h.at) : undefined; return at === undefined || at < 0 || at > 36_000 ? null : { at, ...((h as { hand?: unknown }).hand === true ? { hand: true } : {}), ...((h as { off?: unknown }).off === true ? { off: true } : {}) }; }).sort((a, b) => a.at - b.at);
  const dips = listOf(x.dips, DAW_LIMITS.dips, (d): Dip | null => {
    const from = isObj(d) ? num(d.start) : undefined, to = isObj(d) ? num(d.end) : undefined;
    return from === undefined || to === undefined || from < 0 || to > 36_000 || to - from < 0.001 ? null : { start: from, end: to, db: within((d as { db?: unknown }).db, DIP_FLOOR, 0, 0) };
  }).sort((a, b) => a.start - b.start).reduce<Dip[]>((all, d) => { if (!all.length || d.start >= all[all.length - 1].end) all.push(d); return all; }, []);
  return {
    id: id(x.id), trackId, asset, name: str(x.name, 80, 'Audio'), start, length: long,
    offset: within(x.offset, 0, 36_000, 0), gain: within(x.gain, 0, 16, 1),
    fadeIn: within(x.fadeIn, 0, long, 0), fadeOut: within(x.fadeOut, 0, long, 0),
    mute: bool(x.mute, false), reverse: bool(x.reverse, false), mono: bool(x.mono, false),
    loopLength: within(x.loopLength, 0, 36_000, 0), stretch: within(x.stretch, STRETCH_MIN, STRETCH_MAX, 1), pitch: within(x.pitch, -24, 24, 0),
    warp, tune, takes: safeId(x.takes), colour: colour(x.colour),
    ...(safeId(x.takes) && num(x.take) ? { take: Math.round(within(x.take, 1, DAW_LIMITS.clips, 1)), ...(x.piece === true ? { piece: true } : {}) } : {}),
    ...(hits.length ? { hits } : {}), ...(x.character === 'voice' || x.character === 'drums' ? { character: x.character } : {}), ...(num(x.formants) !== undefined ? { formants: within(x.formants, -12, 12, 0) } : {}), ...(dips.length ? { dips } : {}),
  };
}

export function parseInsert(x: unknown): Insert | null {
  if (!isObj(x)) return null;
  const type = safeId(x.type);
  if (!type) return null;
  const out: Insert = { id: id(x.id), type, on: bool(x.on, true), params: parseParams(x.params) };
  const asset = safeId(x.asset);
  if (asset) out.asset = asset;
  // All of it is the same as no blend at all, and is not kept.
  const mix = num(x.mix);
  if (mix !== undefined && mix < 1) out.mix = Math.max(0, mix);
  const side = safeId(x.side);
  if (side && side !== 'master') out.side = side;
  // Plugins may keep whatever they like, as long as it stays a reasonable size.
  if (x.state !== undefined && x.state !== null) try { if (JSON.stringify(x.state).length < 200_000) out.state = x.state; } catch { /* not plain data */ }
  return out;
}

export function parseStrip(x: unknown): ChannelStrip | null {
  if (!isObj(x)) return null;
  const inserts = unique(listOf(x.inserts, DAW_LIMITS.inserts, parseInsert)), here = new Set(inserts.map((i) => i.id));
  const macros = unique(listOf(x.macros, DAW_LIMITS.macros, (m) => {
    if (!isObj(m)) return null;
    const maps = listOf(m.maps, DAW_LIMITS.macroMaps, (t): MacroMap | null => { const insert = isObj(t) ? safeId(t.insert) : null, param = isObj(t) ? safeId(t.param) : null; return isObj(t) && insert && param && here.has(insert) ? { insert, param, from: unit(t.from, 0), to: unit(t.to, 1) } : null; });
    return maps.length ? { id: id(m.id), name: str(m.name, 40, 'Macro'), value: unit(m.value, 0), maps } : null;
  }));
  return {
    inserts,
    sends: listOf(x.sends, DAW_LIMITS.sends, (s) => { const bus = isObj(s) ? safeId(s.bus) : null; return bus ? { bus, level: unit((s as { level?: unknown }).level, 0.5), pre: bool((s as { pre?: unknown }).pre, false) } : null; }),
    output: safeId(x.output) ?? 'master',
    ...(num(x.trim) ? { trim: within(x.trim, -TRIM_RANGE, TRIM_RANGE, 0) } : {}), ...(x.invert === true ? { invert: true } : {}), ...(macros.length ? { macros } : {}),
  };
}

export function parsePad(x: unknown): Pad | null {
  if (!isObj(x)) return null;
  const note = num(x.note), sound = str(x.sound, 200, '');
  if (note === undefined || note < 0 || note > 127) return null;
  const start = unit(x.start, 0), end = unit(x.end, 1);
  return {
    note: Math.round(note), sound, name: str(x.name, 40, 'Pad'), start: Math.min(start, end), end: Math.max(start, end),
    gain: within(x.gain, 0, 8, 1), pan: within(x.pan, -1, 1, 0), pitch: within(x.pitch, -48, 48, 0), reverse: bool(x.reverse, false),
    attack: within(x.attack, 0, 5, 0), release: within(x.release, 0, 10, PAD_DEFAULTS.release), oneShot: bool(x.oneShot, true),
    choke: Math.round(within(x.choke, 0, 16, 0)), tone: within(x.tone, 20, 20000, 20000), mute: bool(x.mute, false), solo: bool(x.solo, false),
  };
}

function parseZone(x: unknown): Zone | null {
  if (!isObj(x)) return null;
  const sound = str(x.sound, 200, '');
  if (!sound) return null;
  const key = (v: unknown, fallback: number) => Math.round(within(v, 0, 127, fallback));
  const low = key(x.low, 0), high = key(x.high, 127), soft = key(x.soft, 0), loud = key(x.loud, 127), loopStart = within(x.loopStart, 0, 36_000, 0);
  return {
    sound, low: Math.min(low, high), high: Math.max(low, high), soft: Math.min(soft, loud), loud: Math.max(soft, loud), root: key(x.root, 60), tune: within(x.tune, -48, 48, 0),
    gain: within(x.gain, 0, 8, 1), pan: within(x.pan, -1, 1, 0), loopStart, loopEnd: Math.max(loopStart, within(x.loopEnd, 0, 36_000, 0)),
    ...(isObj(x.params) ? { params: parseParams(x.params) } : {}),
  };
}

export function parsePatch(x: unknown): Patch | null {
  if (!isObj(x)) return null;
  const name = str(x.name, 60, 'Sound');
  switch (x.type) {
    case 'synth': return { type: 'synth', name, preset: str(x.preset, 60, ''), params: parseParams(x.params) };
    case 'samples': { const set = safeId(x.set); return set ? { type: 'samples', name, set, params: parseParams(x.params) } : null; }
    case 'sampler': return { type: 'sampler', name, sound: str(x.sound, 200, ''), params: parseParams(x.params) };
    case 'pads': { const seen = new Set<number>(); return { type: 'pads', name, pads: listOf(x.pads, DAW_LIMITS.pads, parsePad).filter((p) => !seen.has(p.note) && !!seen.add(p.note)) }; }
    case 'zones': return { type: 'zones', name, zones: listOf(x.zones, DAW_LIMITS.zones, parseZone), params: parseParams(x.params) };
    default: return null;
  }
}

/** What a step has besides its place, loudness and chance. Nothing is kept that makes no difference. */
export function stepExtras(x: { [K in keyof Omit<Step, 'at' | 'vel' | 'prob'>]?: unknown }): Omit<Step, 'at' | 'vel' | 'prob'> {
  const roll = Math.min(8, Math.round(num(x.roll) ?? 1)), shift = Math.round(within(x.shift, -MAX_SHIFT, MAX_SHIFT, 0)), pitch = Math.round(within(x.pitch, -24, 24, 0) * 100) / 100, pan = Math.round(within(x.pan, -1, 1, 0) * 100) / 100;
  return { ...(roll > 1 ? { roll } : {}), ...(roll > 1 && (x.ramp === 1 || x.ramp === -1) ? { ramp: x.ramp } : {}), ...(shift ? { shift } : {}), ...(pitch ? { pitch } : {}), ...(pan ? { pan } : {}) };
}
/** Ticks a step may last. */
export const GRIDS = [40, 60, 80, 120, 160, 240, 320, 480];

function parsePattern(x: unknown): Pattern | null {
  if (!isObj(x)) return null;
  const steps = Math.round(within(x.steps, 1, DAW_LIMITS.steps, 16));
  const lanes = listOf(x.lanes, DAW_LIMITS.pads, (l): PatternLane | null => {
    const note = isObj(l) ? num(l.note) : undefined;
    if (note === undefined || note < 0 || note > 127) return null;
    const seen = new Set<number>();
    return { note: Math.round(note), steps: listOf((l as { steps?: unknown }).steps, DAW_LIMITS.steps, (s): Step | null => {
      const at = isObj(s) ? num(s.at) : undefined;
      if (at === undefined || at < 0 || at >= steps || seen.has(Math.round(at))) return null;
      seen.add(Math.round(at));
      return { at: Math.round(at), vel: Math.round(within((s as { vel?: unknown }).vel, 1, 127, 100)), prob: unit((s as { prob?: unknown }).prob, 1), ...stepExtras(s as object) };
    }).sort((a, b) => a.at - b.at), ...(unit((l as { swing?: unknown }).swing, 1) < 1 ? { swing: unit((l as { swing?: unknown }).swing, 1) } : {}) };
  });
  return { id: id(x.id), name: str(x.name, 40, 'Pattern'), steps, ...(num(x.grid) !== 120 && GRIDS.includes(num(x.grid) ?? 0) ? { grid: num(x.grid) } : {}), swing: unit(x.swing, 0), humanize: unit(x.humanize, 0), lanes };
}

function parseLook(x: unknown): ChannelLook | null {
  if (!isObj(x)) return null;
  const out: ChannelLook = {}, name = str(x.name, 40, ''), hue = colour(x.colour), icon = safeId(x.icon), stack = safeId(x.stack);
  if (name) out.name = name;
  if (hue !== null) out.colour = hue;
  if (icon) out.icon = icon;
  if (x.hidden === true) out.hidden = true;
  if (stack) out.stack = stack;
  return Object.keys(out).length ? out : null;
}

/** Channels of the band that were taken out. One that the song has is not gone. */
function goneFrom({ gone, band }: Record<string, unknown>): Pick<DawState, 'gone'> {
  const out = Array.isArray(gone) && Array.isArray(band) ? BAND_CHANNELS.filter((b) => (gone as unknown[]).includes(b) && !(band as unknown[]).includes(b)) : [];
  return out.length ? { gone: out } : {};
}

/** Read the studio half of an untrusted song. Links between the parts are checked by `cleanDaw`. */
export function parseDaw(x: Record<string, unknown>): DawState {
  const strips: Record<string, ChannelStrip> = {};
  if (isObj(x.strips)) for (const [k, v] of Object.entries(x.strips)) { const s = safeId(k) ? parseStrip(v) : null; if (s) strips[k] = s; }
  const freezes: Record<string, Freeze> = {};
  if (isObj(x.freezes)) for (const [k, v] of Object.entries(x.freezes)) {
    const asset = isObj(v) ? safeId(v.asset) : null, seconds = isObj(v) ? num(v.seconds) : undefined;
    if (safeId(k) && asset && seconds !== undefined && seconds > 0 && seconds < 86400) freezes[k] = { asset, seconds };
  }
  const looks: Record<string, ChannelLook> = {};
  if (isObj(x.looks)) for (const [k, v] of Object.entries(x.looks)) { const l = safeId(k) ? parseLook(v) : null; if (l) looks[k] = l; }
  const recipe = parseRecipe(x.recipe);
  const m = isObj(x.master) ? x.master : {};
  const style = oneOf<MasterStyle>(m.style, ['classic', 'clean'], 'classic');
  return {
    tempo: unique(listOf(x.tempo, DAW_LIMITS.tempo, (t): TempoPoint | null => { const at = isObj(t) ? tick(t.tick) : null; return at ? { id: id((t as { id?: unknown }).id), tick: at, bpm: within((t as { bpm?: unknown }).bpm, BPM_MIN, BPM_MAX, 120), ...((t as { glide?: unknown }).glide === true ? { glide: true } : {}) } : null; })).sort((a, b) => a.tick - b.tick),
    markers: unique(listOf(x.markers, DAW_LIMITS.markers, (t): Marker | null => { const at = isObj(t) ? tick(t.tick) : null; return at !== null ? { id: id((t as { id?: unknown }).id), tick: at, name: str((t as { name?: unknown }).name, 40, 'Marker') } : null; })).sort((a, b) => a.tick - b.tick),
    clips: unique(listOf(x.clips, DAW_LIMITS.clips, parseClip)),
    buses: unique(listOf(x.buses, DAW_LIMITS.buses, (b): Bus | null => (isObj(b) ? { id: id(b.id), name: str(b.name, 40, 'Bus'), colour: colour(b.colour) ?? 0, volume: unit(b.volume, 0.8), pan: within(b.pan, -1, 1, 0), mute: bool(b.mute, false), solo: bool(b.solo, false) } : null))),
    strips, freezes, looks, ...(recipe ? { recipe } : {}),
    // Songs from before the band could be deleted have all of it.
    ...goneFrom(x),
    band: Array.isArray(x.band) ? BAND_CHANNELS.filter((b) => (x.band as unknown[]).includes(b)) : BAND_CHANNELS,
    order: [...new Set(listOf(x.order, 1000, safeId))],
    stacks: unique(listOf(x.stacks, DAW_LIMITS.stacks, (s): TrackStack | null => (isObj(s) ? { id: id(s.id), name: str(s.name, 40, 'Folder'), colour: colour(s.colour) ?? 0, closed: bool(s.closed, false), ...(safeId(s.bus) ? { bus: safeId(s.bus)! } : {}), ...(s.linked === true ? { linked: true as const } : {}) } : null))),
    memo: typeof x.memo === 'string' ? x.memo.slice(0, DAW_LIMITS.memo) : '',
    automation: unique(listOf(x.automation, DAW_LIMITS.lanes, (l): AutomationLane | null => {
      if (!isObj(l)) return null;
      const channel = safeId(l.channel), target = str(l.target, 200, '');
      if (!channel || !target) return null;
      return { id: id(l.id), channel, target, on: bool(l.on, true), points: unique(listOf(l.points, DAW_LIMITS.points, (q): AutoPoint | null => { const at = isObj(q) ? tick(q.tick) : null; return at === null ? null : { id: id((q as { id?: unknown }).id), tick: at, value: unit((q as { value?: unknown }).value, 0.5), curve: oneOf<Curve>((q as { curve?: unknown }).curve, CURVES, 'linear') }; })).sort((a, b) => a.tick - b.tick) };
    })),
    master: { style, volume: unit(m.volume, style === 'classic' ? 0.9 : 1) },
    patterns: unique(listOf(x.patterns, DAW_LIMITS.patterns, parsePattern)),
    blocks: unique(listOf(x.blocks, DAW_LIMITS.blocks, (b): PatternBlock | null => {
      if (!isObj(b)) return null;
      const trackId = safeId(b.trackId), patternId = safeId(b.patternId), start = tick(b.start), length = tick(b.length), lead = tick(b.lead);
      return trackId && patternId && start !== null && length ? { id: id(b.id), trackId, patternId, start, length, ...(lead ? { lead } : {}) } : null;
    })),
  };
}

/** True when sound sent to `to` would come back to `from`, also by moving an effect. */
export function wouldFeedBack(strips: Record<string, ChannelStrip>, from: string, to: string): boolean {
  const seen = new Set<string>();
  const walk = (at: string): boolean => {
    if (at === from) return true;
    if (at === 'master' || seen.has(at)) return false;
    seen.add(at);
    const s = strips[at];
    return (!!s && (walk(s.output) || s.sends.some((x) => walk(x.bus)))) || Object.entries(strips).some(([id, x]) => x.inserts.some((i) => i.side === at) && walk(id));
  };
  return walk(to);
}

/**
 * Drop what points at nothing: clips and patterns of tracks that are gone, sends to missing buses, and
 * any connection that would feed a bus back into itself.
 */
export function cleanDaw(d: DawState, tracks: readonly { id: string }[]): DawState {
  const trackIds = new Set(tracks.map((t) => t.id)), patternIds = new Set(d.patterns.map((p) => p.id));
  const buses = d.buses.filter((b) => !trackIds.has(b.id)), busIds = new Set(buses.map((b) => b.id));
  const known = new Set([...d.band, 'click', 'master', ...trackIds, ...busIds]), stacks = new Set(d.stacks.map((s) => s.id));
  const strips: Record<string, ChannelStrip> = {};
  for (const [id, s] of Object.entries(d.strips)) if (known.has(id)) strips[id] = { ...s, inserts: s.inserts.map(({ side: _side, ...i }) => i), output: 'master', sends: [] };
  // Connections go back in one at a time, so a file with a loop in it loses only the last link of the loop.
  for (const id of Object.keys(strips)) {
    const s = d.strips[id];
    if (id === 'master') continue;
    const fits = (bus: string) => busIds.has(bus) && !wouldFeedBack(strips, id, bus);
    if (fits(s.output)) strips[id] = { ...strips[id], output: s.output };
    const seen = new Set<string>();
    for (const x of s.sends) if (!seen.has(x.bus) && fits(x.bus)) { seen.add(x.bus); strips[id] = { ...strips[id], sends: [...strips[id].sends, x] }; }
  }
  for (const id of Object.keys(strips)) d.strips[id].inserts.forEach((i, k) => {
    if (i.side && i.side !== 'click' && known.has(i.side) && !wouldFeedBack(strips, i.side, id)) strips[id] = { ...strips[id], inserts: strips[id].inserts.map((x, n) => (n === k ? { ...x, side: i.side } : x)) };
  });
  return {
    ...d, buses, strips,
    stacks: d.stacks.some((s) => s.bus && !busIds.has(s.bus)) ? d.stacks.map(({ bus, ...s }) => (bus && busIds.has(bus) ? { ...s, bus } : s)) : d.stacks,
    freezes: Object.fromEntries(Object.entries(d.freezes).filter(([id]) => trackIds.has(id) || d.band.some((b) => b === id))),
    order: d.order.filter((id) => trackIds.has(id) || d.band.some((b) => b === id)),
    looks: Object.fromEntries(Object.entries(d.looks).filter(([id]) => known.has(id)).map(([id, l]) => { const { stack, ...rest } = l; return [id, stack && !stacks.has(stack) ? rest : l]; })),
    clips: d.clips.filter((c) => trackIds.has(c.trackId)),
    blocks: d.blocks.filter((b) => trackIds.has(b.trackId) && patternIds.has(b.patternId)),
    automation: d.automation.filter((l) => known.has(l.channel)),
  };
}

/** Every file of the asset store a song uses. */
export function assetsOf(p: Pick<DawState, 'clips' | 'strips'> & Partial<Pick<DawState, 'freezes'>> & { tracks: readonly { patch: Patch | null }[] }): Set<string> {
  const out = new Set(p.clips.map((c) => c.asset));
  const ref = (s: SoundRef) => { if (s.startsWith('asset:')) out.add(s.slice(6)); };
  for (const { patch } of p.tracks) if (patch?.type === 'sampler') ref(patch.sound); else if (patch?.type === 'pads') patch.pads.forEach((x) => ref(x.sound)); else if (patch?.type === 'zones') patch.zones.forEach((x) => ref(x.sound));
  for (const s of Object.values(p.strips)) for (const i of s.inserts) if (i.asset) out.add(i.asset);
  for (const f of Object.values(p.freezes ?? {})) out.add(f.asset);
  return out;
}
