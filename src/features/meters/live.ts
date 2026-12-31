// The loudness of the song while it plays. Measuring goes on only while a component shows it, and begins
// again with every start of the song.
import { useEffect, useSyncExternalStore } from 'react';
import { engine } from '../../audio/engine';
import { LoudnessRun, type Reading } from '../../audio/metering/steps';

export interface Live extends Reading { /** This browser cannot measure. */ failed: boolean }
const NOTHING: Live = { ...new LoudnessRun().read(), failed: false };
let run = new LoudnessRun(), state = NOTHING, users = 0, off = () => {};
const listeners = new Set<() => void>();
const set = (next: Live) => { state = next; listeners.forEach((l) => l()); };
const drawers = new Set<(pairs: Float32Array) => void>();
/** Drawings that follow the sound, called about thirty times a second with left and right in turn. */
export const onPairs = (draw: (pairs: Float32Array) => void) => { drawers.add(draw); return () => { drawers.delete(draw); }; };

export function restartLoudness() { run = new LoudnessRun(); set({ ...run.read(), failed: state.failed }); }
export const getLive = () => state;

function begin() {
  restartLoudness();
  let playing = engine.playing;
  const stop = engine.listenMaster({
    step(s) { run.add(s); set({ ...run.read(), failed: false }); },
    pairs(p) { if (!document.hidden) drawers.forEach((d) => d(p)); },
    failed() { set({ ...state, failed: true }); },
  }), unsubscribe = engine.subscribe(() => { if (engine.playing && !playing) restartLoudness(); playing = engine.playing; });
  off = () => { stop(); unsubscribe(); };
}
/** Keep measuring while the calling component is on the page. */
export function useMeasuring() { useEffect(() => { if (!users++) begin(); return () => { if (!--users) off(); }; }, []); }
export const useLive = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getLive);
