// Zoom and scroll live outside React state, because phones unmount the arrangement whenever another pane is shown.
import { useSyncExternalStore } from 'react';

export interface ArrangeZoom {
  /** Pixels per bar, 'open' for a readable first view, or 'fit' to keep the whole song in view. */
  zoom: number | 'open' | 'fit';
  /** Turn pages with the playhead. */
  follow: boolean;
}
const FOLLOW = 'sw3:follow';
const readFollow = () => { try { return localStorage.getItem(FOLLOW) !== 'off'; } catch { return true; } };
let state: ArrangeZoom = { zoom: 'open', follow: readFollow() };
const listeners = new Set<() => void>();

export const scrollMemory = { song: '', left: 0, top: 0 };
export function setArrange(patch: Partial<ArrangeZoom>) {
  state = { ...state, ...patch };
  if (patch.follow !== undefined) try { localStorage.setItem(FOLLOW, patch.follow ? 'on' : 'off'); } catch { /* not essential */ }
  listeners.forEach((l) => l());
}
export const useArrange = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);
