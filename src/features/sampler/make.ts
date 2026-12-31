// New tracks from sounds. Everything slow happens first, so the song changes once and one undo takes it all back.
import { analyse } from '../../audio/analysis/run';
import { loadAsset } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { setUi, type Studio } from '../../app/studio';
import { getAsset } from '../../state/assets';
import { plainName } from '../../state/clips';
import type { Patch } from '../../state/daw';
import { addTrack, LIMITS, newTrack } from '../../state/project';
import { attackSlices, equalSlices, padsFromSlices } from '../../state/slices';
import { touchSound } from './library';
import { newSampler } from './params';

/** The shortest piece a cut may leave, in seconds. */
export const LEAST = 0.01;

/** Add a track that plays a patch, and select it. False when the song has no room. */
export function addPatchTrack({ api, toast }: Pick<Studio, 'api' | 'toast'>, name: string, patch: Patch): boolean {
  const track = { ...newTrack('piano', name.slice(0, LIMITS.trackName)), patch }, before = api.current();
  if (before.tracks.length >= LIMITS.tracks) { toast(`A song holds up to ${LIMITS.tracks} tracks. Delete one to make room.`); return false; }
  const after = api.update((p) => addTrack(p, track));
  setUi({ trackId: track.id });
  toast(`Added the track “${track.name}”`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  return true;
}

const MISSING = 'This sound is no longer on this device.';

/** Opening and cutting a long sound takes a while, and another song may be open by then. */
function stillOpen({ api, toast }: Studio, songId: string): boolean {
  if (api.current().id === songId) return true;
  toast('Another song was opened, so no track was added.');
  return false;
}

export async function makeSamplerTrack(studio: Studio, assetId: string): Promise<boolean> {
  const song = studio.api.current().id;
  const info = await getAsset(assetId);
  if (!info) { studio.toast(MISSING); return false; }
  const name = plainName(info.name);
  if (!stillOpen(studio, song)) return false;
  void touchSound(assetId);
  return addPatchTrack(studio, name, newSampler(`asset:${assetId}`, name));
}

/** Cut at the attacks, or into sixteen equal parts when there are none to speak of. */
export async function chopToPads(assetId: string) {
  const info = await getAsset(assetId), buffer = info && await loadAsset(assetId, engine.ensure().sampleRate);
  if (!info || !buffer) return null;
  const found = attackSlices(await analyse(buffer, { kind: 'attacks', sensitivity: 0.5 }), 0.03 / buffer.duration);
  return padsFromSlices(`asset:${assetId}`, plainName(info.name), found.length > 1 ? found : equalSlices(16));
}

export async function makePadsTrack(studio: Studio, assetId: string): Promise<boolean> {
  const song = studio.api.current().id, made = await chopToPads(assetId);
  if (!stillOpen(studio, song)) return false;
  if (!made) { studio.toast(MISSING); return false; }
  void touchSound(assetId);
  const done = addPatchTrack(studio, made.patch.name, made.patch);
  if (done && made.left) studio.toast(`There is room for ${made.patch.pads.length} pads. ${made.left} more pieces were left out.`);
  return done;
}
