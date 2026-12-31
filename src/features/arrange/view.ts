// Zoom and scroll live outside React state, because phones unmount the arrangement whenever another pane is shown.
import { useSyncExternalStore } from 'react';

export interface ArrangeZoom {
  /** Pixels per bar, 'open' for a readable first view, or 'fit' to keep the whole song in view. */
  zoom: number | 'open' | 'fit';
  /** Turn pages with the playhead. */
  follow: boolean;
  /** Taller tracks. */
  tall: boolean;
  /** Lines of automation are shown, and edited in place of regions. */
  automation: boolean;
  /** Which control is shown on each channel, by song and channel. */
  targets: Readonly<Record<string, string>>;
}
const FOLLOW = 'sw3:follow';
const readFollow = () => { try { return localStorage.getItem(FOLLOW) !== 'off'; } catch { return true; } };
const TALL = 'sw3:tall-tracks';
const readTall = () => { try { return localStorage.getItem(TALL) === 'on'; } catch { return false; } };
let state: ArrangeZoom = { zoom: 'open', follow: readFollow(), tall: readTall(), automation: false, targets: {} };
const listeners = new Set<() => void>();

export const scrollMemory = { song: '', left: 0, top: 0 };
export function setArrange(patch: Partial<ArrangeZoom>) {
  state = { ...state, ...patch };
  if (patch.follow !== undefined) try { localStorage.setItem(FOLLOW, patch.follow ? 'on' : 'off'); } catch { /* not essential */ }
  if (patch.tall !== undefined) try { localStorage.setItem(TALL, patch.tall ? 'on' : 'off'); } catch { /* not essential */ }
  listeners.forEach((l) => l());
}
export const chooseTarget = (song: string, channel: string, target: string) => setArrange({ targets: { ...state.targets, [`${song}/${channel}`]: target } });
export const useArrange = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);
