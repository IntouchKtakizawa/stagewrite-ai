// Which sound plays each part, and the mix they start in: levels, places, effects, echoes and the filters that
// open and close with the song. All of it is ordinary mixer data that the user can change.
import { KITS, kitPatch } from '../../audio/instruments/kits';
import { getPreset, isPreset, presetPatch, SOUNDS } from '../../audio/instruments/presets';
import { patchOf } from '../../audio/library/assign';
import { infoOf } from '../../audio/library/catalogue';
import type { LibraryInfo } from '../../audio/library/types';
import type { InstrumentId } from '../../audio/presets';
import { effectOf } from '../../audio/fx/registry';
import { fillParams, toUnit } from '../../audio/fx/types';
import type { AutoPoint, AutomationLane, Bus, ChannelStrip, Insert, Patch, Track } from '../../state/schema';
import { pickWeighted } from '../compose/random';
import { clamp, isPeak, rand, type Ctx } from './place';
import { HAT2 } from './drums';
import { paletteFor } from './palettes';
import { MOOD, STYLE, type Fx, type Style } from './styles';
import { ROLES, type GenMood, type GenSettings, type Role, type StyleId } from './types';

export const ROLE_LABEL: Record<Role, string> = { drums: 'Drums', percussion: 'Percussion', bass: 'Bass', chords: 'Chords', pad: 'Pad', lead: 'Lead', counter: 'Counter melody', arp: 'Arpeggio', texture: 'Texture', transitions: 'Transitions' };
const INSTRUMENT: Record<Role, InstrumentId> = { drums: 'piano', percussion: 'piano', bass: 'synthbass', chords: 'piano', pad: 'pad', lead: 'lead', counter: 'strings', arp: 'lead', texture: 'pad', transitions: 'pad' };

// ---------- sounds ----------

const kitOf = (id: string) => KITS.find((k) => k.id === id.replace(/^kit-/, ''));
const needsKit = (role: Role) => role === 'drums' || role === 'percussion';
const TUNED: readonly Role[] = ['bass', 'chords', 'pad', 'lead', 'counter', 'arp'];
/** Some recorded instruments have the name of a synthesised one. In a song they are told apart by this. */
const REC = 'rec-';
/** How a recorded instrument is named among the sounds of a generated song. */
export const recordedName = (id: string) => (infoOf(id) && isPreset(id) ? REC + id : id);
/** Instruments of the library whose recordings are too thin for a part that stands in front. */
const THIN = new Set(['trumpet', 'clarinet', 'piano-soft']);
/** Styles with a player on the bass. The others keep the bass they have always had. */
const LIVE_BASS = new Set<StyleId>(['indie', 'neosoul']);
/** An instrument of the library, for the parts that play notes. */
const recordedFor = (role: Role, id: string) => { const i = TUNED.includes(role) && (id.startsWith(REC) || !isPreset(id)) ? infoOf(id.startsWith(REC) ? id.slice(REC.length) : id) : undefined; return i && i.family !== 'drums' && (role !== 'bass' || i.family === 'bass') ? i : undefined; };
/** Whether a part can be played with a sound: a kit for the drums, a preset for everything else, and either one for transitions. */
export const canPlay = (role: Role, id: string) => (needsKit(role) ? !!kitOf(id) : isPreset(id) || !!recordedFor(role, id) || (role === 'transitions' && !!kitOf(id)));

export function soundFor(role: Role, set: GenSettings, seed: number): string {
  const own = set.sounds[role];
  if (own && canPlay(role, own)) return own;
  const list = (paletteFor(set, seed).sounds[role] ?? STYLE[set.style].sounds[role]).split(' ').map((x) => { const [id, moods] = x.split(':'); return { id, moods: moods?.split(',') as GenMood[] | undefined }; });
  const fits = list.filter((x) => !x.moods || x.moods.includes(set.mood));
  // A sound that was named for the mood says more than one that always works.
  const { id } = pickWeighted(fits.length ? fits : list, (x) => (x.moods ? 2.2 : 1), rand(seed, 'sound', role));
  // What was recorded is not imitated.
  return TUNED.includes(role) && !THIN.has(id) && (role !== 'bass' || LIVE_BASS.has(set.style)) ? recordedName(id) : id;
}

export function patchFor(role: Role, id: string, set: GenSettings): Patch {
  const kit = needsKit(role) || !isPreset(id) ? kitOf(id) : undefined;
  if (kit) {
    const patch = kitPatch(kit), hat = patch.pads.find((p) => p.note === 42);
    // Rolls of three need a second closed hat beside the first. It is the same sound.
    return role === 'drums' && hat ? { ...patch, pads: [...patch.pads.filter((p) => p.note !== HAT2), { ...hat, note: HAT2, name: 'Hat roll' }].sort((a, b) => a.note - b.note) } : patch;
  }
  const info = recordedFor(role, id), recorded = info && patchOf(info.id);
  if (recorded) return recorded;
  const patch = presetPatch(getPreset(id));
  // A short release lets a gap between two notes end the slide. Touching notes still glide.
  return role === 'bass' && id.startsWith('bass-boom') ? { ...patch, params: { ...patch.params, release: 0.05, glide: set.style === 'drill' ? 0.11 : 0.07 } } : patch;
}
export const homeOf = (preset: string) => SOUNDS.find((s) => s.id === preset)?.home ?? 60;

// ---------- levels ----------

const LEVEL: Record<Role, number> = { drums: 0.46, percussion: 0.38, bass: 0.45, chords: 0.43, pad: 0.35, lead: 0.46, counter: 0.38, arp: 0.38, texture: 0.3, transitions: 0.38 };
/**
 * Decibels before the effects of a part. Every sound is as loud as the next for one note, but a kit plays many
 * at once and a single line loses its lows here, so the faders could not stay in the middle without this.
 */
const TRIM: Record<Role, number> = { drums: 0, percussion: 2, bass: 9, chords: 6, pad: 1, lead: 8, counter: 5, arp: 7, texture: 0, transitions: 0 };
/** Styles whose percussion is a few light strokes. It would be lost beside an 808 at the level of a full set of congas. */
const SPARSE = new Set<StyleId>(['rap', 'trap', 'drill', 'boombap', 'lofi', 'rnb', 'melodicrap', 'neosoul', 'altrnb', 'indie', 'pop', 'cinematic']);
const QUIET_KITS: Record<string, number> = { dusty: 3, brushes: 4, seventies: 2.5, boombap: 4, lofi: 4, rnb: 2, drill: 2, house: -2, techno: -2, festival: -1 };
const SIDE: Record<Role, number> = { drums: 0, percussion: 0.18, bass: 0, chords: -0.14, pad: 0, lead: 0.08, counter: 0.34, arp: -0.36, texture: 0, transitions: 0 };
/** How much goes to the room and to the echo. */
const WET: Record<Role, [room: number, echo: number]> = { drums: [0.06, 0], percussion: [0.14, 0.04], bass: [0, 0], chords: [0.2, 0.06], pad: [0.3, 0], lead: [0.24, 0.2], counter: [0.3, 0.14], arp: [0.2, 0.24], texture: [0.3, 0], transitions: [0.3, 0.1] };
/** Lows that a part leaves to the kick and the bass, in Hz. */
const CUT: Partial<Record<Role, number>> = { percussion: 180, chords: 130, pad: 190, lead: 170, counter: 190, arp: 260, texture: 160 };

export function trackFor(role: Role, set: GenSettings, seed: number): Track {
  const id = soundFor(role, set, seed), patch = patchFor(role, id, set), pads = patch.type === 'pads';
  const level = role === 'bass' ? LEVEL.bass * (0.72 + 0.5 * set.bassWeight) : LEVEL[role];
  return {
    id: `gen-${role}`, name: ROLE_LABEL[role], kind: pads ? 'drum' : 'instrument', instrument: INSTRUMENT[role], patch, colour: ROLES.indexOf(role) % 8,
    volume: Math.round(level * 100) / 100, pan: SIDE[role], mute: false, solo: false, clef: role === 'bass' ? 'bass' : 'treble',
  };
}

// ---------- effects ----------

const insert = (id: string, [type, params]: Fx, side?: string): Insert => ({ id, type, on: true, params: fillParams(effectOf(type)?.params ?? [], params), ...(side ? { side } : {}) });

export const ROOM = 'gen-room', ECHO = 'gen-echo';
export const busesFor = (): Bus[] => [
  { id: ROOM, name: 'Reverb', colour: 4, volume: 0.8, pan: 0, mute: false, solo: false },
  { id: ECHO, name: 'Delay', colour: 5, volume: 0.7, pan: 0, mute: false, solo: false },
];

/** Parts whose filter moves with the song. A piano or a guitar is not played through one. */
const sweeps = (style: Style, role: Role, sound: string) => style.sweep.includes(role) && !recordedFor(role, sound);

/**
 * Decibels that a sound needs to stand at its place in the mix, for what is written for it here: a chord of a guitar
 * that rings is heard as another loudness than one of an organ. Measured by tests/beats/levels.spec.ts.
 */
const LIFT: Partial<Record<Role, Record<string, number>>> = {
  chords: { 'bell-fm-ice': 4.5, 'brass-neon': 2.5, 'choir-stab': 0.5, 'chords-deep': 4, 'chords-future-soft': 3, 'chords-neon': 3, 'ep-ballad': 3.5, 'ep-bark': 6, 'ep-bell-keys': 6, 'ep-dust': 3, 'ep-glass': 6.5, 'ep-hollow': 3.5, 'ep-lofi': 5, 'ep-mellow': 8, 'ep-phase': 4, 'ep-silk': 4.5, 'ep-velvet': 4, 'glass-harp': 5.5, 'grand-salamander': 2.5, 'gtr-harmonics': 5.5, 'guitar-electric': 6, 'guitar-jazz': 7, 'guitar-nylon': 5.5, 'guitar-steel': 5, 'hand-chimes': 4, harp: 6.5, 'keys-digital': 5.5, 'keys-house-stab': 1, 'keys-poly': -4.5, 'keys-square': 1, 'lead-super': 0, 'lead-super-dark': 2, 'organ-house': 0, 'pad-super': 5, 'piano-dance': 4, 'piano-night': -4, 'piano-upright': 1.5, 'pluck-saw': 2, 'stab-hard': 5.5, 'stab-minor': 3.5, 'stab-orchestra': -0.5, 'stab-rave': 1, 'stab-synthwave': 0.5, 'stab-techno': 2.5, 'string-section': 4, vibraphone: 5 },
  pad: { 'choir-night': -2.5, 'ep-mellow': 8, 'organ-flutes': -3.5, 'pad-air': -1, 'pad-dark': 0.5, 'pad-dust': -1.5, 'pad-fm-metal': 2.5, 'pad-glass': 5, 'pad-gloss': 1, 'pad-haze': 5.5, 'pad-hollow': 0, 'pad-neon': 4, 'pad-night': 1, 'pad-notch': 4, 'pad-polar': -0.5, 'pad-pulse': -3, 'pad-silk': 2, 'pad-space': 1.5, 'pad-super': 3.5, 'pad-sweep': 3, 'pad-tape': 0, 'pad-voices': 0, 'pad-warm': 2, 'string-section': 4, 'strings-dust': 1, 'strings-low': -1.5, 'strings-machine': -2, 'strings-night': 1.5, 'strings-warm': 3.5, 'viola-section': 4.5 },
  lead: { 'bell-haunt': 0.5, 'bell-night': 4, 'bell-tiny': 4.5, celesta: 4.5, cello: 3, flute: 3, 'french-horn': 2, gamelan: 1.5, glockenspiel: 2.5, 'guitar-electric': 3, 'guitar-jazz': 6.5, 'guitar-nylon': 4.5, 'hand-chimes': 2.5, kalimba: 4, 'kalimba-buzz': 3, 'lead-acid': 1.5, 'lead-brassy': 1.5, 'lead-chip-arp': -2.5, 'lead-fm-bite': 0, 'lead-fm-clean': -3, 'lead-future': 0, 'lead-gloss': -0.5, 'lead-growl': 4, 'lead-neon': 1.5, 'lead-octave': -1.5, 'lead-resonant': 1, 'lead-saw': -2.5, 'lead-silk': -2.5, 'lead-soft': -2, 'lead-solo': 1, 'lead-square': -2, 'lead-super': 0, 'lead-sync': 1, 'lead-theremin': -2, 'lead-whistle': -1.5, 'pluck-drill': 1.5, 'pluck-fm-ping': 3, 'pluck-glass': 0, 'pluck-night': 1, 'pluck-resonant': 2, 'pluck-reversed': 3.5, 'pluck-square': 0, 'pluck-trance': 2, 'pluck-tropical': 0.5, 'pluck-wood': 2, 'sax-alto': 4.5, 'trumpet-muted': 0, vibraphone: 5, violin: 4, 'voice-cut': 0.5 },
  counter: { 'bell-neon': 4.5, 'bell-night': 4, cello: 1.5, 'choir-ee': 4.5, 'choir-night': -0.5, flute: 3, 'flute-dust': 0.5, glockenspiel: 8, 'gtr-neck': 5.5, horn: -3.5, 'keys-digital': 2.5, 'lead-voice': 2, 'lead-whistle': 0.5, 'pad-polar': 0, 'pluck-glass': 3.5, 'pluck-resonant': 2, 'sax-alto': 1, 'sax-tenor': -0.5, 'singing-bowl': 5, 'strings-octaves': 2.5, 'strings-pluck': 6.5, violin: 1.5, 'voice-solo': 1 },
};
/** The same for a sound that was not measured. */
const USUAL: Partial<Record<Role, number>> = { chords: 3, pad: 1, lead: 1, counter: 2 };
const liftOf = (role: Role, sound: string) => LIFT[role]?.[sound.replace(/^rec-/, '')] ?? USUAL[role] ?? 0;

/** What makes an instrument sit in a mix: less mud below, a place for the voice in the middle, and air above. */
function toneOf(role: Role, info: LibraryInfo | undefined, set: GenSettings): Record<string, number> {
  const voice = (role === 'lead' ? 0.6 : 1) * set.space * 2, box = info?.family === 'piano' || info?.family === 'guitar', body = box ? -3.5 : info?.family === 'strings' ? -2.5 : info ? -1.5 : -3;
  return { f3: 280, q3: 0.9, g3: role === 'chords' || role === 'pad' ? body : body / 2, f5: 1400, g5: 0, f6: 2800, q6: 0.8, g6: Math.round(-1.5 * voice * 10) / 10, f7: 6500, g7: box ? 4 : info ? 2.5 : 1.5 };
}

/** Hz at which the filter of a part rests when the song is at its fullest. */
const openAt = (set: GenSettings) => clamp(9000 * 2 ** (MOOD[set.mood].open + (set.energy - 0.5) * 1.2), 1200, 18000);

export function stripsFor(set: GenSettings, roles: readonly Role[], seed: number): Record<string, ChannelStrip> {
  const style = STYLE[set.style], mood = MOOD[set.mood], beat = 60000 / set.bpm, out: Record<string, ChannelStrip> = {}, drums = roles.includes('drums') ? 'gen-drums' : undefined;
  for (const role of roles) {
    const id = `gen-${role}`, inserts: Insert[] = [], sound = soundFor(role, set, seed), real = recordedFor(role, sound), cut = real && (role === 'chords' || role === 'lead' || role === 'counter') ? Math.min(CUT[role]!, real.family === 'guitar' || real.family === 'piano' ? 95 : 130) : CUT[role];
    // Beside the chords a pad is two low notes: it keeps more of its lows, and needs more level to be heard.
    const low = role === 'pad' && roles.includes('chords');
    if (cut) inserts.push(insert(`${id}-cut`, ['filter', { type: 1, cutoff: low ? Math.min(cut, 130) : cut, mix: 100 }]));
    const tone = TUNED.includes(role) && role !== 'bass' ? toneOf(role, real, set) : null;
    if (tone) inserts.push(insert(`${id}-eq`, ['eq8', { on1: 0, on2: 0, ...tone }]));
    // A hand that plays from soft to loud is held together a little, far less than a voice would be.
    if (real && role !== 'bass' && role !== 'pad') inserts.push(insert(`${id}-hold`, ['compressor', { threshold: -24, ratio: 2, attack: 18, release: 160, knee: 12, makeup: 1.5, mix: 70 }]));
    if (sweeps(style, role, sound)) inserts.push(insert(`${id}-filter`, ['filter', { type: 0, cutoff: openAt(set), res: set.mood === 'aggressive' ? 18 : 8, mix: 100 }]));
    // The colours in the tables were chosen for synthesisers. A recorded instrument has its own.
    for (const [i, fx] of (real ? [] : style.fx[role] ?? []).entries()) inserts.push(insert(`${id}-${fx[0]}${i || ''}`, fx));
    // Chords and pads give way to the kick, and in styles with an 808 the bass does too, for a moment.
    const duck = role === 'chords' || role === 'pad' || role === 'arp' || role === 'texture' ? style.duck : role === 'bass' ? (style.bass === 'boom' || style.bass === 'slide' ? 0.12 : style.duck * 0.3) : 0;
    if (drums && duck > 0.1) inserts.push(insert(`${id}-duck`, ['compressor', { threshold: -14 - 12 * duck, ratio: 2 + 3 * duck, attack: 2, release: Math.round(beat * (role === 'bass' ? 0.25 : 0.45)), highcut: 90 }], drums));
    const [room, echo] = WET[role], sends = [{ bus: ROOM, level: Math.round(clamp(room * mood.space) * 100) / 100, pre: false }, { bus: ECHO, level: Math.round(clamp(echo * (0.6 + mood.space * 0.4)) * 100) / 100, pre: false }].filter((s) => s.level > 0);
    // Techno has little but drums in its strong passages, so a riser at the usual level would be louder than the drop.
    const trim = real && role !== 'bass' ? TRIM[role] + liftOf(role, sound) : role === 'drums' ? QUIET_KITS[sound.replace(/^kit-/, '')] ?? 0 : role === 'bass' && sound.startsWith('bass-boom') ? 0 : TRIM[role] + liftOf(role, sound) + (role === 'percussion' && SPARSE.has(set.style) ? 5 : role === 'transitions' && set.style === 'techno' ? -5 : 0);
    const gain = trim + (low ? 3 : 0);
    out[id] = { inserts, sends, output: 'master', ...(gain ? { trim: gain } : {}) };
  }
  const time = Math.min(1900, (beat / 4) * style.delay.steps);
  out[ROOM] = { inserts: [insert('gen-reverb', ['reverb', { ...style.reverb, decay: clamp((style.reverb.decay ?? 2) * (0.6 + mood.space * 0.4), 0.3, 8), mix: 100 }])], sends: [], output: 'master' };
  out[ECHO] = { inserts: [insert('gen-delay', ['delay', { left: time, right: Math.min(1950, time * 1.02), feedback: style.delay.feedback, cross: 60, lowcut: 300, highcut: 5200, mix: 100 }])], sends: [], output: 'master' };
  const tone: Fx[] = mood.open ? [['eq3', { high: Math.round(mood.open * 15) / 10, highHz: 6500 }]] : [];
  // What sticks out is caught, and the song fills the room below the ceiling. The last loudness is left to mastering,
  // where the voice is in the song as well.
  out.master = { inserts: [...tone, ...(style.fx.master ?? []), ['limiter', { gain: 3.5, ceiling: -1 }] satisfies Fx].map((fx, i) => insert(`gen-master-${fx[0]}${i}`, fx)), sends: [], output: 'master' };
  return out;
}

// ---------- automation ----------

/** Filters that open towards the strong passages, and a pad that swells and fades. */
export function movesFor(ctx: Ctx, roles: readonly Role[]): AutomationLane[] {
  const { places, style, set } = ctx, full = openAt(set), def = effectOf('filter')!.params.find((d) => d.id === 'cutoff')!, out: AutomationLane[] = [];
  const line = (id: string, channel: string, target: string, of: (p: Ctx['places'][number]) => [number, number]) => {
    const points: AutoPoint[] = [], add = (tick: number, value: number, curve: AutoPoint['curve']) => points.push({ id: `${id}-${points.length}`, tick, value: Math.round(clamp(value) * 1000) / 1000, curve });
    for (const p of places) { const [a, b] = of(p), at = p.starts[0]; if (at === undefined) continue; add(at, a, a === b ? 'hold' : 'smooth'); if (a !== b) add(at + p.ticks - 1, b, 'hold'); }
    out.push({ id, channel, target, on: true, points });
  };
  const share = (p: Ctx['places'][number]): [number, number] => {
    switch (p.kind) {
      case 'intro': return [0.1, 0.32];
      case 'build': return [0.14, 0.95];
      case 'pre': return [0.4, 0.85];
      case 'breakdown': return [0.5, 0.22];
      case 'outro': return [0.5, 0.1];
      case 'bridge': return [0.3, 0.55];
      case 'verse': return [0.42 + p.nth * 0.06, 0.52 + p.nth * 0.06];
      default: return [1, 1];
    }
  };
  for (const role of style.sweep) if (roles.includes(role) && sweeps(style, role, soundFor(role, set, ctx.seed))) line(`gen-sweep-${role}`, `gen-${role}`, `fx:gen-${role}-filter:cutoff`, (p) => share(p).map((x) => toUnit(def, full * 2 ** (-3.6 * (1 - Math.min(1, x))))) as [number, number]);
  const swell = (['pad', 'texture', 'chords'] as const).find((r) => roles.includes(r));
  if (swell) { const v = LEVEL[swell]; line(`gen-swell-${swell}`, `gen-${swell}`, 'volume', (p) => (p.kind === 'intro' ? [v * 0.45, v] : p.kind === 'outro' ? [v, v * 0.25] : p.kind === 'build' || p.kind === 'pre' ? [v * 0.6, v] : isPeak(p.kind) ? [v, v] : [v * 0.85, v * 0.85])); }
  return out;
}
