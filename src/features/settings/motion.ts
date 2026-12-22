// Less movement, chosen here for people whose system does not offer it. The system setting always counts too.
import { useSyncExternalStore } from 'react';

export type Motion = 'system' | 'reduced';
const KEY = 'sw3:motion';
const read = (): Motion => { try { return localStorage.getItem(KEY) === 'reduced' ? 'reduced' : 'system'; } catch { return 'system'; } };
let motion = read();
const listeners = new Set<() => void>();
const apply = () => { document.documentElement.dataset.motion = motion; };
// Runs when the app loads, before anything moves.
if (typeof document !== 'undefined') apply();

export function setMotion(m: Motion) {
  motion = m;
  apply();
  try { localStorage.setItem(KEY, m); } catch { /* applies until the page closes */ }
  listeners.forEach((l) => l());
}
export const useMotion = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => motion);
