import { useSyncExternalStore } from 'react';
import { DropoutWatch, NO_DROPOUTS, type Dropouts, type Stats } from './watch';
import { engine } from '../../audio/engine';

interface State { drops: Dropouts; open: boolean }
let state: State = { drops: NO_DROPOUTS, open: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export function useHealth<T>(select: (s: State) => T): T { return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => select(state)); }
export const openHealth = () => set({ open: true });
export const closeHealth = () => set({ open: false });

export const currentDrops = () => state.drops;

const watch = new DropoutWatch();
export const clearDropouts = () => { watch.clear(); set({ drops: NO_DROPOUTS }); };

/** True where the browser counts dropouts itself. */
export const countsDropouts = () => typeof AudioContext !== 'undefined' && 'playbackStats' in AudioContext.prototype;

/** Look after playback until the returned function is called. */
export function watchPlayback(): () => void {
  let of: AudioContext | null = null;
  watch.begin();
  const look = () => {
    const ctx = engine.ctx as (AudioContext & { playbackStats?: Stats }) | null;
    // While another app holds the audio, both clocks and counters mean nothing.
    if (!ctx || ctx.state !== 'running' || !engine.playing) { watch.begin(); return; }
    if (ctx !== of) { of = ctx; watch.begin(); }
    const s = ctx.playbackStats, drops = watch.read({ time: ctx.currentTime, wall: performance.now() / 1000, stats: s ? { underrunEvents: s.underrunEvents, underrunDuration: s.underrunDuration } : null });
    if (drops !== state.drops) set({ drops });
  };
  const timer = setInterval(look, 1000);
  return () => clearInterval(timer);
}
