// One description of every channel, so the arrangement and the mixer always agree.
import { BASS_STYLES, DRUM_PRESETS, instrumentLabel } from '../../audio/presets';
import { BAND_CHANNELS, channelVolume, type Project, type Track } from '../../state/project';

export interface Channel {
  id: string;
  name: string;
  /** What plays it. */
  sound: string;
  colour: string;
  band: boolean;
  /** What a track holds: notes, recordings or drum patterns. The band counts as notes, and a bus holds nothing. */
  kind: Track['kind'] | 'bus';
  volume: number;
  mute: boolean;
  solo: boolean;
}

export const trackColour = (index: number) => `var(--track-${index % 8})`;
/** What plays a track, in words: a loaded sound goes before the plain instrument. */
export const trackSound = (t: Pick<Track, 'kind' | 'patch' | 'instrument'>) => (t.kind === 'audio' ? 'Audio' : t.patch?.name ?? (t.kind === 'drum' ? 'No kit' : instrumentLabel(t.instrument)));
/** The colour a track was given, or the one of its place in the song. */
const colourOf = (t: Track, index: number) => trackColour(t.colour ?? index);
const BAND_NAMES = { chords: 'Chords', bass: 'Bass', drums: 'Drums' };

export function bandSound(p: Project, id: 'chords' | 'bass' | 'drums'): string {
  const pb = p.playback;
  if (id === 'chords') return instrumentLabel(pb.instrument);
  if (id === 'bass') return BASS_STYLES.find((b) => b.value === pb.bass)?.label ?? 'Off';
  return !pb.drumsOn ? 'Off' : DRUM_PRESETS[pb.drumPreset]?.label ?? 'Custom beat';
}

const live = (p: Project, id: string, sound: string) => (id in p.freezes ? `Frozen: ${sound}` : sound);
/** Band first, then the written tracks, in song order. */
export const listChannels = (p: Project): Channel[] => [
  ...BAND_CHANNELS.map((id) => ({ id, name: BAND_NAMES[id], sound: live(p, id, bandSound(p, id)), colour: 'var(--faint)', band: true, kind: 'instrument' as const, volume: p.playback.mix[id], mute: p.playback.mute[id], solo: p.playback.solo[id] })),
  ...p.tracks.map((t, i) => ({ id: t.id, name: t.name, sound: live(p, t.id, trackSound(t)), colour: colourOf(t, i), band: false, kind: t.kind, volume: t.volume, mute: t.mute, solo: t.solo })),
];

/** The buses, which only the mixer shows. */
/** The whole mix, for places that list it with the rest. */
export const masterChannel = (p: Project): Channel => ({ id: 'master', name: 'Master', sound: 'Mix', colour: 'var(--accent)', band: false, kind: 'bus', volume: channelVolume(p, 'master'), mute: false, solo: false });
export const listBuses = (p: Project): Channel[] => p.buses.map((b) => ({ id: b.id, name: b.name, sound: 'Bus', colour: trackColour(b.colour), band: false, kind: 'bus' as const, volume: b.volume, mute: b.mute, solo: b.solo }));
