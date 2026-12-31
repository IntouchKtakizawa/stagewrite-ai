// How loud this device plays belongs to the listener, not to the song, so it is kept on the device. The
// master fader of the mixer is part of the song.
import { useSyncExternalStore } from 'react';
import { engine } from '../../audio/engine';

const KEY = 'sw4:monitor';
export const MASTER_DEFAULT = 1;
/** StageWrite 3 kept the master fader here, at 0.9 for full level. */
const OLD_KEY = 'sw3:master', OLD_FULL = 0.9;
export function parseMaster(raw: string | null): number {
  const v = raw === null || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : MASTER_DEFAULT;
}
const read = () => { try { const old = localStorage.getItem(OLD_KEY), now = localStorage.getItem(KEY); return parseMaster(now ?? (old ? String(Number(old) / OLD_FULL) : null)); } catch { return MASTER_DEFAULT; } };

let level = read();
const listeners = new Set<() => void>();
// Runs when the app loads, so the level counts even if the mixer is never opened.
engine.setMonitor(level);

export function setMaster(v: number) {
  level = Math.min(1, Math.max(0, v));
  engine.setMonitor(level);
  try { localStorage.setItem(KEY, String(level)); } catch { /* the level still applies until the page closes */ }
  listeners.forEach((l) => l());
}
export const useMaster = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => level);
