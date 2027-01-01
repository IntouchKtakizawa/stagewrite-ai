import { SWITCH, type AutomationLane, type Bus, type ChannelStrip, type MasterSettings, type Patch } from '../state/daw';
import { soundsOf } from './library/assign';
import { BAND_CHANNELS, type Project } from '../state/schema';
import type { ChannelMix } from './master';

type Parts = Pick<Project, 'tracks' | 'playback'> & Partial<Pick<Project, 'buses' | 'strips' | 'automation'>>;

/**
 * Final channel levels with mute and solo applied. Any solo silences everything that is not soloed,
 * except what the soloed channels need to be heard: the buses they go through, and the channels that
 * feed a soloed bus.
 */
export function mixLevels(p: Parts): Record<string, ChannelMix> {
  const { mix, mute, solo, pan = {} } = p.playback;
  const { buses = [], strips = {}, automation = [] } = p;
  const soloed = new Set([...p.tracks.filter((t) => t.solo).map((t) => t.id), ...BAND_CHANNELS.filter((c) => solo[c]), ...buses.filter((b) => b.solo).map((b) => b.id)]);
  const busIds = new Set(buses.map((b) => b.id));
  const heard = new Set(soloed), sending = new Set<string>();
  if (soloed.size && buses.length) {
    const down = (id: string) => { const s = strips[id]; if (s) for (const to of [s.output, ...s.sends.map((x) => x.bus)]) if (busIds.has(to) && !heard.has(to)) { heard.add(to); down(to); } };
    [...soloed].forEach(down);
    const soloBuses = [...soloed].filter((id) => busIds.has(id));
    const reaches = (id: string, seen = new Set<string>()): 'out' | 'send' | null => {
      const s = strips[id];
      if (!s || seen.has(id)) return null;
      seen.add(id);
      if (soloBuses.includes(s.output) || (busIds.has(s.output) && reaches(s.output, seen) === 'out')) return 'out';
      return s.sends.some((x) => soloBuses.includes(x.bus)) ? 'send' : null;
    };
    for (const id of [...p.tracks.map((t) => t.id), ...BAND_CHANNELS, ...busIds]) if (!heard.has(id)) { const r = reaches(id); if (r === 'out') heard.add(id); else if (r === 'send') sending.add(id); }
  }
  const lanes = new Set(automation.filter((l) => l.on && l.points.length).map((l) => `${l.channel} ${l.target}`));
  const channel = (id: string, volume: number, pan: number, muted: boolean): ChannelMix => {
    // So is one whose mute is automated: the line opens and closes it after its effects.
    const silent = (muted && !lanes.has(`${id} mute`)) || (soloed.size > 0 && !heard.has(id) && !sending.has(id));
    // A channel whose level is automated is only switched on and off here; the line sets its level.
    const out: ChannelMix = { gain: silent ? 0 : lanes.has(`${id} volume`) ? 1 : volume, pan };
    if (silent) out.silent = true;
    if (!silent && sending.has(id)) out.dry = false;
    return out;
  };
  const all: Record<string, ChannelMix> = {
    ...Object.fromEntries(BAND_CHANNELS.map((c) => [c, channel(c, mix[c], pan[c] ?? 0, mute[c])])),
    click: { gain: mix.click, pan: 0 },
    preview: { gain: 0.8, pan: 0 },
    ...Object.fromEntries(p.tracks.map((t) => [t.id, channel(t.id, t.volume, t.pan, t.mute)])),
    ...Object.fromEntries(buses.map((b) => [b.id, channel(b.id, b.volume, b.pan, b.mute)])),
  };
  // What a solo silences may still move an effect of what is heard.
  return withKeys({ strips, buses, automation }, all, soloed.size ? wholeLevels(p) : all);
}
/** Levels of the song with nothing soloed. What moves an effect does so whatever is soloed at the moment. */
export const wholeLevels = (p: Parts): Record<string, ChannelMix> => mixLevels({ ...p, tracks: p.tracks.map((t) => ({ ...t, solo: false })), buses: (p.buses ?? []).map((b) => ({ ...b, solo: false })), playback: { ...p.playback, solo: { chords: false, bass: false, drums: false } } });

type Paths = Pick<Project, 'strips' | 'buses'> & Partial<Pick<Project, 'automation'>>;
/** Channels whose effects are at work when the ones in `heard` are: those that move their effects, and what those are made of. */
export function keysOf({ strips: given, buses, automation = [] }: Paths, heard: Iterable<string>): Set<string> {
  const strips = lit(given, automation), busIds = new Set(buses.map((b) => b.id)), out = new Set<string>(), seen = new Set<string>();
  const need = (id: string) => {
    if (out.has(id)) return;
    out.add(id);
    if (busIds.has(id)) for (const [from, s] of Object.entries(strips)) if (from !== 'master' && (s.output === id || s.sends.some((x) => x.bus === id))) need(from);
    look(id);
  };
  const look = (id: string) => { if (seen.has(id)) return; seen.add(id); for (const i of strips[id]?.inserts ?? []) if (i.on && i.side) need(i.side); };
  for (const id of heard) look(id);
  look('master');
  return out;
}
/**
 * Levels in which a part of the song is silent, with the silent channels that move the effects of the rest
 * kept at work. They go to nothing but the buses that need them, at the levels they have in `whole`.
 */
export function withKeys(paths: Paths, mix: Record<string, ChannelMix>, whole: Record<string, ChannelMix>): Record<string, ChannelMix> {
  if (!Object.values(paths.strips).some((s) => s.inserts.some((i) => i.side))) return mix;
  const keys = keysOf(paths, Object.keys(mix).filter((id) => !mix[id].silent)), only = paths.buses.map((b) => b.id).filter((id) => keys.has(id));
  const out = { ...mix };
  for (const id of keys) if (mix[id] && !mix[id].silent) out[id] = { ...mix[id], key: true }; else if (mix[id]) out[id] = { ...(whole[id]?.silent || !whole[id] ? mix[id] : { gain: whole[id].gain, pan: whole[id].pan }), key: true, only: only.filter((b) => mix[b]?.silent) };
  return out;
}

/** Everything about a song that shapes how its channels are wired, apart from their levels. */
export interface DeskSpec {
  strips: Record<string, ChannelStrip>;
  buses: readonly Bus[];
  master: MasterSettings;
  lanes: readonly AutomationLane[];
  /** Channels that carry stereo sound of the user rather than the built-in voices. */
  stereo: readonly string[];
  /** Instruments of the channels that have one, for the lines that move their knobs. */
  patches?: Readonly<Record<string, Patch>>;
}
/** What of a song decides how it is wired. The last three say which channels recorded instruments play, and are only missing where none can. */
export type Wired = Pick<Project, 'tracks' | 'strips' | 'buses' | 'master' | 'automation'> & Partial<Pick<Project, 'playback' | 'band' | 'performance'>>;
const led = (l: AutomationLane) => l.on && l.points.length > 0;
/** The strips with every effect switched on that a line switches, because it may be heard: it is built, its file is needed and it rings on. The same object when there is none. */
export function lit(strips: Record<string, ChannelStrip>, lanes: readonly AutomationLane[]): Record<string, ChannelStrip> {
  const ids = new Set(lanes.filter((l) => led(l) && l.target.startsWith('fx:') && l.target.endsWith(`:${SWITCH}`)).map((l) => l.target.slice(3, -SWITCH.length - 1)));
  return ids.size && Object.values(strips).some((s) => s.inserts.some((i) => !i.on && ids.has(i.id))) ? Object.fromEntries(Object.entries(strips).map(([k, s]) => [k, { ...s, inserts: s.inserts.map((i) => (!i.on && ids.has(i.id) ? { ...i, on: true } : i)) }])) : strips;
}
export const deskOf = (p: Wired & { /** More channels with stereo sound. */ stereo?: readonly string[] }): DeskSpec => { const patches = soundsOf(p); return {
  strips: lit(p.strips, p.automation), buses: p.buses, master: p.master, lanes: p.automation, stereo: [...new Set([...(p.stereo ?? []), ...p.tracks.filter((t) => t.kind !== 'instrument').map((t) => t.id), ...Object.keys(patches)])],
  patches,
}; };
