// Sounds of tracks that have a patch: synthesisers, samplers, pads and drum kits.
import { assetsOf, type Patch } from '../../state/daw';
import { loadAsset } from '../clips/buffers';
import type { Voice } from '../voices';

export interface PatchNote { pitch: number; time: number; dur: number; /** 0..1 */ vel: number; /** Seconds into the note, when playback starts in the middle of it. */ offset?: number }

/** Get everything ready that these patches play. Returns what could not be loaded. */
export async function loadPatches(patches: readonly Patch[], ctx: BaseAudioContext): Promise<string[]> {
  const files = [...assetsOf({ clips: [], strips: {}, tracks: patches.map((patch) => ({ patch })) })];
  const got = await Promise.all(files.map((id) => loadAsset(id, ctx.sampleRate).catch(() => null)));
  return files.filter((_, i) => !got[i]);
}

/** Null when the patch has nothing to play for this note, or its sound is not ready. */
export function startPatch(_ctx: BaseAudioContext, _dest: AudioNode, _patch: Patch, _n: PatchNote): Voice[] {
  return [];
}
