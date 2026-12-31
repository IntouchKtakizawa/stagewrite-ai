// A sampler or pads that play a loop at the tempo of the song, at the pitch it has.
import type { Studio } from '../../app/studio';
import { engine } from '../../audio/engine';
import { fitTo } from '../../audio/loops/fit';
import { tempoOf } from '../../music/tempo';
import type { Patch } from '../../state/daw';
import type { Track } from '../../state/project';
import { copyAt, sayFit } from './inTime';
import { refreshLibrary, tempoOfSound, type Sound } from './library';
import { setPatch } from './patch';
import { sameSong } from './place';

/** The same instrument with another file in the place of one. Cuts and loops are shares of the sound, so they stay right. */
export function swapSound(patch: Patch, from: string, to: string): Patch {
  const a = `asset:${from}`, b = `asset:${to}`;
  if (patch.type === 'sampler') return patch.sound === a ? { ...patch, sound: b } : patch;
  return patch.type === 'pads' && patch.pads.some((p) => p.sound === a) ? { ...patch, pads: patch.pads.map((p) => (p.sound === a ? { ...p, sound: b } : p)) } : patch;
}

/** Why it cannot be done, or null. */
export function whyNoMatch(sound: Sound | undefined, bpm: number): string | null {
  const tempo = sound && tempoOfSound(sound.meta);
  if (!sound) return 'Choose a sound first.';
  if (!tempo) return 'Give the sound a tempo first, in its details under Sounds.';
  const fit = fitTo({ seconds: sound.info.seconds, bpm: tempo.bpm, key: null }, { bpm, key: { tonic: 0, mode: 'major' } });
  return !fit ? 'The tempo of the sound is too far from that of the song.' : fit.stretch === 1 ? 'It has the tempo of the song.' : null;
}
export async function matchTempo(studio: Studio, track: Track, sound: Sound): Promise<void> {
  const { api, toast } = studio, p = api.current(), tempo = tempoOfSound(sound.meta), bpm = tempoOf(p).bpmAt(engine.tick);
  const fit = tempo && fitTo({ seconds: sound.info.seconds, bpm: tempo.bpm, key: null }, { bpm, key: { tonic: 0, mode: 'major' } });
  if (!fit) return;
  try {
    // Not cut to whole beats: the cuts of the pads would move.
    const made = await copyAt(sound.info.id, { ...fit, beats: null }, bpm);
    if (!sameSong(studio, p.id)) return;
    if (!made) { toast('This sound is no longer on this device.'); return; }
    await refreshLibrary();
    const after = setPatch(studio, track.id, (x) => swapSound(x, sound.info.id, made.id));
    toast(`“${sound.info.name}” plays${sayFit(fit, bpm).replace(/^,/, '')} now`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  } catch { toast('The tempo could not be changed. There may be no room left on this device.', undefined, true); }
}
