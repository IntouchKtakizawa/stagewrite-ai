// Ways to listen that belong to this device and to this visit. Neither is kept, so that nobody opens the
// app tomorrow and wonders why it is quiet or mono. Nothing here reaches the song or an export.
import { useSyncExternalStore } from 'react';
import { engine } from '../../audio/engine';

export interface Monitoring { dim: boolean; mono: boolean }
let state: Monitoring = { dim: false, mono: false };
const listeners = new Set<() => void>();
export const getMonitoring = () => state;
export function setMonitoring(patch: Partial<Monitoring>) {
  state = { ...state, ...patch };
  engine.setDim(state.dim); engine.setMono(state.mono);
  listeners.forEach((l) => l());
}
export const useMonitoring = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getMonitoring);
