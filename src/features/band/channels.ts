// One description of every channel, so the arrangement and the mixer always agree.
import { chosenFor } from '../../audio/library/assign';
import { BASS_STYLES, DRUM_PRESETS, instrumentLabel } from '../../audio/presets';
import { BAND_CHANNELS, bandName, channelVolume, type Project, type Track } from '../../state/project';
import { stackBus, stackOf, units } from '../../state/stacks';
import { iconOf, type IconId } from './icons';

export interface Channel {
  id: string;
  name: string;
  /** What plays it. */
  sound: string;
  colour: string;
  band: boolean;
  /** What a track holds: notes, recordings or drum patterns. The band counts as notes, a bus holds nothing, a stack is the row of a folder, and a take is a row under its track. */
  kind: Track['kind'] | 'bus' | 'stack' | 'take';
  icon: IconId;
  volume: number;
  mute: boolean;
  solo: boolean;
  /** The folder it is shown in. */
  stack?: string;
  /** Of a folder: everything in it, whether it is folded, and its bus when it has one. */
  members?: string[]; closed?: boolean; bus?: string;
  /** Of a row of takes. */
  take?: { track: string; number: number };
}

export const trackColour = (index: number) => `var(--track-${index % 8})`;
/** What plays a track, in words: a loaded sound goes before the plain instrument. */
export const trackSound = (t: Pick<Track, 'kind' | 'patch' | 'instrument'>) => (t.kind === 'audio' ? 'Audio' : t.patch?.name ?? (t.kind === 'drum' ? 'No kit' : instrumentLabel(t.instrument)));
/** The colour a track was given, or the one of its place in the song. */
const colourOf = (t: Track, index: number) => trackColour(t.colour ?? index);

export function bandSound(p: Project, id: 'chords' | 'bass' | 'drums'): string {
  // Recordings that were chosen for it are heard in place of its instrument.
  const pb = p.playback, name = chosenFor(p.performance, id)?.name, by = (what: string) => (name ? `${name}, ${what}` : what);
  if (id === 'chords') return name ?? instrumentLabel(pb.instrument);
  if (id === 'bass') return pb.bass === 'off' ? 'Off' : by(BASS_STYLES.find((b) => b.value === pb.bass)?.label ?? 'Off');
  return !pb.drumsOn ? 'Off' : by(DRUM_PRESETS[pb.drumPreset]?.label ?? 'Custom beat');
}

const live = (p: Project, id: string, sound: string) => (id in p.freezes ? `Frozen: ${sound}` : sound);
/** The band and the tracks, in the order the user gave them, with those of a folder together. */
export function listChannels(p: Project): Channel[] {
  const all = new Map(describe(p).map((c) => [c.id, c]));
  return units(p).flatMap((u) => u.ids.map((id) => ({ ...all.get(id)!, ...(u.stack ? { stack: u.stack.id } : {}) })));
}
/** What a hidden channel does is still heard. One that is soloed shows itself, because it silences the rest. */
export const inView = (p: Project, c: Channel) => !p.looks[c.id]?.hidden || c.solo;
/** What there is to see: every folder with a row of its own, without what is hidden or folded away. */
export function listRows(p: Project): Channel[] {
  const all = new Map(listChannels(p).map((c) => [c.id, c]));
  return units(p).flatMap(({ stack, ids }): Channel[] => {
    const seen = ids.map((id) => all.get(id)!).filter((c) => inView(p, c));
    if (!stack || !seen.length) return seen;
    const bus = stackBus(p, stack), own = bus ? [bus] : seen;
    return [{
      id: stack.id, name: stack.name, sound: `${ids.length} ${ids.length === 1 ? 'track' : 'tracks'}${bus ? ', one bus' : ''}`, colour: trackColour(stack.colour), band: false, kind: 'stack', icon: 'folder',
      volume: bus?.volume ?? 1, mute: own.every((c) => c.mute), solo: own.every((c) => c.solo), members: ids, closed: stack.closed, ...(bus ? { bus: bus.id } : {}),
    }, ...(stack.closed ? [] : seen)];
  });
}
/** Where a channel is shown: in its own row, or in that of the folder it is folded away in. */
export const rowOf = (p: Project, rows: readonly Channel[], id: string | null) => { const own = rows.findIndex((c) => c.id === id); return own >= 0 || !id ? own : rows.findIndex((c) => c.closed && c.id === stackOf(p, id)?.id); };
const describe = (p: Project): Channel[] => [
  ...BAND_CHANNELS.map((id) => ({ id, name: bandName(p, id), sound: live(p, id, bandSound(p, id)), colour: p.looks[id]?.colour === undefined ? 'var(--faint)' : trackColour(p.looks[id].colour!), band: true, kind: 'instrument' as const, icon: iconOf(p, id), volume: p.playback.mix[id], mute: p.playback.mute[id], solo: p.playback.solo[id] })),
  ...p.tracks.map((t, i) => ({ id: t.id, name: t.name, sound: live(p, t.id, trackSound(t)), colour: colourOf(t, i), band: false, kind: t.kind, icon: iconOf(p, t.id), volume: t.volume, mute: t.mute, solo: t.solo })),
];

/** The buses, which only the mixer shows. */
/** The whole mix, for places that list it with the rest. */
export const masterChannel = (p: Project): Channel => ({ id: 'master', name: 'Master', sound: 'Mix', colour: 'var(--accent)', band: false, kind: 'bus', icon: 'wave', volume: channelVolume(p, 'master'), mute: false, solo: false });
export const listBuses = (p: Project): Channel[] => p.buses.map((b) => ({ id: b.id, name: b.name, sound: 'Bus', colour: trackColour(b.colour), band: false, kind: 'bus' as const, icon: 'wave' as const, volume: b.volume, mute: b.mute, solo: b.solo }));
