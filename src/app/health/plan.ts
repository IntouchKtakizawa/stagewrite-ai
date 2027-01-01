// Which channels are the most work to play, and what would help. How much work an effect is was measured
// once (tests/bench/costs.mjs), because no browser tells how busy its audio thread is. It is an estimate,
// good for putting channels in order and for nothing else, and the interface calls it one.
import type { Arrangement } from '../../audio/arrange';
import { getPreset } from '../../audio/instruments/presets';
import { mixLevels } from '../../audio/mix';
import type { Quality as Settings } from '../../audio/quality';
/** What can be made lighter without another set of recordings being fetched in the middle of a song. */
type Quality = Pick<Settings, 'detail' | 'buffer'>;
import { assetsOf, type Patch } from '../../state/daw';
import { isFrozen } from '../../state/freeze';
import { channelName, stripOf } from '../../state/mixer';
import { BAND_CHANNELS, type Project } from '../../state/project';
import COSTS from './costs.json';

const EFFECT: Readonly<Record<string, number>> = COSTS.effects, VOICE: Readonly<Record<string, number>> = COSTS.voices;
/** For an effect that was not measured, such as a hosted plugin. */
const UNKNOWN = 20;
/** Under this, playing a recording instead would save next to nothing. */
const WORTH = 6;
/** Channels to freeze at one go. */
const AT_ONCE = 4;

const voiceCost = (patch: Patch | undefined | null) => (patch?.type === 'synth' ? VOICE[getPreset(patch.preset).engine] ?? VOICE.recorded : VOICE.recorded);

export interface Work { id: string; name: string; /** Share of the work of all channels, 0..1. */ share: number; cost: number; frozen: boolean; /** Buses and the master cannot be frozen, nor a channel that plays nothing or lacks a file. */ freezable: boolean; /** A sound file of it is not on this device. */ lacks: boolean }

/** Whether a channel needs one of the files in `gone`. An effect that is off needs nothing. */
const lacksFile = (p: Project, id: string, gone: ReadonlySet<string>) => gone.size > 0
  && [...assetsOf({ clips: p.clips.filter((c) => c.trackId === id), strips: { [id]: { ...stripOf(p, id), inserts: stripOf(p, id).inserts.filter((i) => i.on) } }, tracks: p.tracks.filter((t) => t.id === id) })].some((a) => gone.has(a));

/** Every channel that takes work, heaviest first. `arr` is the song as it is played now, without frozen notes, `gone` the files that are not on this device. */
export function workOf(p: Project, arr: Pick<Arrangement, 'notes' | 'total'>, gone: ReadonlySet<string> = new Set()): Work[] {
  const held = new Map<string, number>(), mix = mixLevels(p);
  for (const n of arr.notes) held.set(n.channel, (held.get(n.channel) ?? 0) + n.dur);
  const ids = [...BAND_CHANNELS.filter((id) => p.band.includes(id)), ...p.tracks.map((t) => t.id)], buses = [...p.buses.map((b) => b.id), 'master'];
  const all = [...ids, ...buses].map((id) => {
    const frozen = isFrozen(p, id), patch = p.tracks.find((t) => t.id === id)?.patch;
    const effects = frozen ? 0 : stripOf(p, id).inserts.reduce((n, i) => n + (i.on ? EFFECT[i.type] ?? UNKNOWN : 0), 0);
    // Notes that sound at once, on average. A muted channel still runs its effects.
    const voices = frozen || !arr.total ? 0 : ((held.get(id) ?? 0) / arr.total) * voiceCost(patch);
    const lacks = !frozen && lacksFile(p, id, gone), plays = held.has(id) || p.clips.some((c) => c.trackId === id);
    return { id, name: id === 'master' ? 'Master' : channelName(p, id), cost: effects + voices, frozen, lacks, freezable: !buses.includes(id) && !frozen && !lacks && plays && !mix[id]?.silent };
  }).filter((w) => w.cost > 0 || w.frozen);
  const sum = all.reduce((n, w) => n + w.cost, 0) || 1;
  return all.map((w) => ({ ...w, share: w.cost / sum })).sort((a, b) => b.cost - a.cost);
}

export interface Plan { quality: Partial<Quality> | null; freeze: Work[] }
/**
 * What to do about dropouts. The settings come first: they cost nothing and act at once. Only when they
 * are at their lightest already are the heaviest channels frozen.
 */
export function planFor(work: readonly Work[], quality: Quality): Plan {
  if (quality.detail !== 'light' || quality.buffer !== 'playback') return { quality: { detail: 'light', buffer: 'playback' }, freeze: [] };
  return { quality: null, freeze: work.filter((w) => w.freezable && w.cost >= WORTH).slice(0, AT_ONCE) };
}
