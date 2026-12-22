// Master volume belongs to the listener, not to the song, so it is kept on the device.
import { useSyncExternalStore } from 'react';
import { engine } from '../../audio/engine';

const KEY = 'sw3:master';
export const MASTER_DEFAULT = 0.9;
export function parseMaster(raw: string | null): number {
  const v = raw === null || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : MASTER_DEFAULT;
}
const read = () => { try { return parseMaster(localStorage.getItem(KEY)); } catch { return MASTER_DEFAULT; } };

let level = read();
const listeners = new Set<() => void>();
// Runs when the app loads, so the level counts even if the mixer is never opened.
engine.setMaster(level);

export function setMaster(v: number) {
  level = Math.min(1, Math.max(0, v));
  engine.setMaster(level);
  try { localStorage.setItem(KEY, String(level)); } catch { /* the level still applies until the page closes */ }
  listeners.forEach((l) => l());
}
export const useMaster = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => level);
