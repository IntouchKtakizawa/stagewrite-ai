// What is kept on this device, and how much of it.
import { listAssets, storageRoom } from '../../state/assets';
import { storedTexts } from '../../state/library';

export interface SpaceUsed {
  /** Bytes of songs, versions, templates and deleted songs, or null when they could not be counted. */
  songs: number | null;
  audio: number;
  files: number;
  /** Bytes left for this site, or null when the browser does not say. */
  left: number | null;
  /** Did the browser promise not to clear anything by itself? */
  kept: boolean | null;
}

/** Below this there is a warning, since a minute of recording takes about 17 MB. */
export const LOW_SPACE = 200 * 2 ** 20;

export async function spaceUsed(): Promise<SpaceUsed> {
  const [texts, assets, room] = await Promise.all([storedTexts().catch(() => null), listAssets().catch(() => []), storageRoom()]);
  return {
    songs: texts && texts.reduce((n, t) => n + t.length, 0), audio: assets.reduce((n, a) => n + a.size, 0), files: assets.length,
    left: room && Math.max(0, room.quota - room.used), kept: room && room.persisted,
  };
}

/** Why something could not be stored or read, for the user. */
export function storageProblem(e: unknown): string {
  const x = e as Error | undefined;
  if (x?.name === 'QuotaExceededError') return 'This device has no room left for StageWrite. Free some space in Settings, under Storage and backup.';
  return x?.message || 'Try again.';
}
