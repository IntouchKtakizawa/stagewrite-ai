// Putting something from the browser on the timeline, wherever it was dropped or asked for.
import { setUi, type Studio } from '../../app/studio';
import { starterOf } from '../../audio/loops/starter';
import { getAsset, type AssetInfo } from '../../state/assets';
import { placeAssets } from '../../state/clips';
import { soundFor } from './inTime';
import { touchSound } from './library';
import { placeStarter } from './starterSounds';

export type Placer = Pick<Studio, 'api' | 'toast'>;
/** Another song may be open by the time a sound is ready. */
export function sameSong({ api, toast }: Placer, songId: string): boolean {
  if (api.current().id === songId) return true;
  toast('Another song was opened, so nothing was added.');
  return false;
}
export function placeClip({ api, toast }: Placer, info: AssetInfo, tick: number, to: string | null, says = '') {
  const before = api.current(), made = placeAssets(before, [info], tick, to);
  if (!made.ids.length) { toast('The song has no room for another track or recording.'); return; }
  const after = api.update((p) => (p === before ? made.project : placeAssets(p, [info], tick, to).project));
  setUi({ clipIds: new Set(made.ids), trackId: made.trackIds[0] });
  toast(`Added “${info.name}” to the timeline${says}`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
}
/** `to` is an audio track, or null for a new one. */
export async function placeFromBrowser(studio: Placer, id: string, tick: number, to: string | null): Promise<void> {
  const { api, toast } = studio, song = api.current().id, starter = starterOf(id);
  if (starter) { await placeStarter(studio, starter, tick, to); return; }
  try {
    const info = await getAsset(id);
    if (!info) { toast('This sound is not on this device any more.'); return; }
    const { info: fitted, says } = await soundFor(info, api.current(), tick);
    if (!sameSong(studio, song)) return;
    placeClip(studio, fitted, tick, to, says);
    void touchSound(id);
  } catch { toast('This sound could not be brought to the tempo of the song. There may be no room left on this device. Turn off “In time with the song” to add it as it is.', undefined, true); }
}
