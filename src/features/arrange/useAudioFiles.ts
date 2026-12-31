// What the timeline needs to know about files in the asset store: their details and their waveforms.
// Both are kept outside React, so scrolling never asks the database twice.
import { useEffect, useSyncExternalStore } from 'react';
import { loadPeaks } from '../../audio/clips/buffers';
import { getAsset, onAssets, type AssetInfo, type Peaks } from '../../state/assets';

export interface AudioFile { info: AssetInfo | null; peaks: Peaks | null; state: 'loading' | 'ready' | 'missing' }
const LOADING: AudioFile = { info: null, peaks: null, state: 'loading' };
const files = new Map<string, AudioFile>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => { version++; listeners.forEach((l) => l()); };

async function load(id: string) {
  files.set(id, files.get(id) ?? LOADING);
  const info = await getAsset(id).catch(() => null);
  if (!info) { files.set(id, { info: null, peaks: null, state: 'missing' }); changed(); return; }
  const peaks = await loadPeaks(id).catch(() => null);
  files.set(id, { info, peaks, state: 'ready' });
  changed();
}
// A file that was missing may have been brought back by an import or a package.
onAssets(() => { for (const [id, f] of files) if (f.state === 'missing') void load(id); });

export const audioFile = (id: string): AudioFile => files.get(id) ?? LOADING;
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Loads what the listed files need and draws again when any of them arrives. */
export function useAudioFiles(ids: readonly string[]): number {
  const key = ids.join();
  useEffect(() => { for (const id of key ? key.split(',') : []) if (!files.has(id)) void load(id); }, [key]);
  return useSyncExternalStore(subscribe, () => version);
}
