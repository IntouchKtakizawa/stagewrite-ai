// Zoom and scroll live outside React state, because phones unmount the arrangement whenever another pane is shown.
import { useSyncExternalStore } from 'react';
import { SNAPS, type SnapChoice } from './snap';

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
  /** What moving, trimming and placing on the timeline stick to. */
  snap: SnapChoice;
  /** A region that is moved keeps its distance from the grid. */
  relative: boolean;
  /** Recordings that come to overlap fade into each other. */
  cross: boolean;
  /** What dragging on the timeline does. */
  tool: Tool;
}
export type Tool = 'move' | 'select' | 'slip';
const FOLLOW = 'sw3:follow';
const readFollow = () => { try { return localStorage.getItem(FOLLOW) !== 'off'; } catch { return true; } };
const TALL = 'sw3:tall-tracks';
const readTall = () => { try { return localStorage.getItem(TALL) === 'on'; } catch { return false; } };
const SNAP = 'sw3:arrange-snap', RELATIVE = 'sw3:arrange-relative', CROSS = 'sw3:arrange-crossfade';
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const keep = (key: string, v: string) => { try { localStorage.setItem(key, v); } catch { /* not essential */ } };
let state: ArrangeZoom = {
  zoom: 'open', follow: readFollow(), tall: readTall(), automation: false, targets: {},
  snap: SNAPS.find((s) => s.id === read(SNAP))?.id ?? 'smart', relative: read(RELATIVE) === 'on', cross: read(CROSS) !== 'off', tool: 'move',
};
const listeners = new Set<() => void>();

export const scrollMemory = { song: '', left: 0, top: 0 };
export function setArrange(patch: Partial<ArrangeZoom>) {
  state = { ...state, ...patch };
  if (patch.follow !== undefined) try { localStorage.setItem(FOLLOW, patch.follow ? 'on' : 'off'); } catch { /* not essential */ }
  if (patch.tall !== undefined) try { localStorage.setItem(TALL, patch.tall ? 'on' : 'off'); } catch { /* not essential */ }
  if (patch.snap !== undefined) keep(SNAP, patch.snap);
  if (patch.relative !== undefined) keep(RELATIVE, patch.relative ? 'on' : 'off');
  if (patch.cross !== undefined) keep(CROSS, patch.cross ? 'on' : 'off');
  listeners.forEach((l) => l());
}
export const getArrange = () => state;
export const chooseTarget = (song: string, channel: string, target: string) => setArrange({ targets: { ...state.targets, [`${song}/${channel}`]: target } });
export const useArrange = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);
