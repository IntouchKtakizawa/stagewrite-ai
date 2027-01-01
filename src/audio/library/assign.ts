// Which recorded instrument plays a channel. In a song that is performed, the built-in instruments are played by
// recordings of the library; the sound they had before version 6 stays available. Songs without a performance
// never come past here with anything but the patches of their tracks.
import type { Patch, SamplesPatch } from '../../state/daw';
import { OLD_SOUND, type Performance } from '../../state/performance';
import type { Project } from '../../state/schema';
import type { DrumVoice, InstrumentId } from '../presets';
import { infoOf } from './catalogue';
import type { LibraryInfo } from './types';

/** Recordings that play a built-in instrument, unless the channel names others. Synthesisers have none: they are meant to be synthesisers. */
export const BUILT_IN: Readonly<Partial<Record<InstrumentId | 'drums', string>>> = {
  piano: 'grand-salamander', epiano: 'wurly-ep200', organ: 'organ-drawbar', vibraphone: 'vibraphone', strings: 'string-section',
  'guitar-clean': 'guitar-electric', 'guitar-nylon': 'guitar-nylon', 'guitar-jazz': 'guitar-jazz', ukulele: 'ukulele', bass: 'bass-finger', drums: 'kit-virtuosity',
};
/** Keys of the drums of the band, as General MIDI has them. */
export const DRUM_KEYS: Readonly<Record<DrumVoice | 'crash', readonly number[]>> = { kick: [36], snare: [38], hat: [42], open: [46], ride: [51], tom: [48, 45, 43], crash: [49] };

/** Whether recordings can play a channel of the band: a kit for the beat, and anything but a kit for the rest. */
export const suits = (channel: string, info: Pick<LibraryInfo, 'family'>) => (channel === 'drums') === (info.family === 'drums');

const made = new Map<string, SamplesPatch>();
/** Always the same object for the same set, so that nothing is thought to have changed. */
export function patchOf(set: string): SamplesPatch | null {
  const info = infoOf(set);
  if (!info) return null;
  let p = made.get(set);
  if (!p) made.set(set, p = { type: 'samples', set, name: info.name, params: {} });
  return p;
}
/** What plays an instrument in this song, or null for the sound from before version 6. */
export function recordedFor(performance: Performance | undefined, channel: string, instrument: InstrumentId | 'drums'): SamplesPatch | null {
  if (!performance) return null;
  const own = performance.channels[channel]?.set ?? (performance.song.set === OLD_SOUND ? OLD_SOUND : undefined);
  if (own === OLD_SOUND) return null;
  const set = (own && infoOf(own) ? own : undefined) ?? BUILT_IN[instrument];
  return set ? patchOf(set) : null;
}

/** The recordings that were chosen for a channel in place of those of its instrument. Null for the usual ones, and for the sound from before version 6. */
export const chosenFor = (performance: Performance | undefined, channel: string): SamplesPatch | null => { const set = performance?.channels[channel]?.set; return set && set !== OLD_SOUND ? patchOf(set) : null; };

type Parts = Pick<Project, 'tracks'> & Partial<Pick<Project, 'playback' | 'band' | 'performance'>>;
/** The sounds of all channels that do not use the built-in instruments of before version 6. */
export function soundsOf(p: Parts): Record<string, Patch> {
  const out: Record<string, Patch> = {};
  for (const t of p.tracks) { const s = soundOfTrack(p, t); if (s) out[t.id] = s; }
  if (p.performance && p.playback) for (const c of p.band ?? []) { const s = recordedFor(p.performance, c, c === 'chords' ? p.playback.instrument : c); if (s) out[c] = s; }
  return out;
}
/** What a track is heard with when it is played by hand or tried out. */
export const soundOfTrack = (p: Pick<Project, 'performance'>, t: Project['tracks'][number]): Patch | null => t.patch ?? (t.kind === 'instrument' ? recordedFor(p.performance, t.id, t.instrument) : null);
/** What plays a channel, as far as it has a sound of its own. */
export const soundOfChannel = (p: Parts, id: string): Patch | null => soundsOf(p)[id] ?? null;
