// How much work playback may be on this computer. Chosen by the user, kept on this device, and never part
// of a song or of an export: those are always made in full.
import { useSyncExternalStore } from 'react';

/** light: distortion at twice the sample rate instead of four times, and fewer notes at once. */
export type Detail = 'full' | 'light';
/** How long the browser gathers sound before it plays it. Longer is steadier and answers later. */
export type Buffer = 'interactive' | 'balanced' | 'playback';
export interface Quality { detail: Detail; buffer: Buffer }

const KEY = 'sw4:quality';
const DETAILS: readonly Detail[] = ['full', 'light'], BUFFERS: readonly Buffer[] = ['interactive', 'balanced', 'playback'];
function read(): Quality {
  let x: Partial<Quality> = {};
  try { x = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* the defaults */ }
  return { detail: DETAILS.find((d) => d === x.detail) ?? 'full', buffer: BUFFERS.find((b) => b === x.buffer) ?? 'interactive' };
}
let now = read();
const listeners = new Set<() => void>();
export const getQuality = () => now;
export const onQuality = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function setQuality(patch: Partial<Quality>) {
  now = { ...now, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* applies until the page closes */ }
  listeners.forEach((l) => l());
}
export const useQuality = () => useSyncExternalStore(onQuality, getQuality);

/** Notes that may sound at once while playing. */
export const maxVoices = () => (now.detail === 'light' ? 32 : typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4 ? 56 : 96);
