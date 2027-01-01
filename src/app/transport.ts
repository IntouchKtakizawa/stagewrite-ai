// React's view of the transport. Nothing here re-renders on every frame: components that draw a
// moving playhead use usePlayhead(), which writes to the DOM directly.
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { engine, type Position } from '../audio/engine';

export type TransportStatus = 'stopped' | 'loading' | 'playing';
export type PlayScope = 'song' | 'section';

interface State { status: TransportStatus; scope: PlayScope; pos: Position | null; /** Percent of the recorded instruments that have arrived, while playback waits for them. */ arrived: number | null }
let state: State = { status: 'stopped', scope: 'song', pos: null, arrived: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

engine.subscribe((pos) => set({ pos, status: engine.playing ? 'playing' : state.status === 'loading' ? 'loading' : 'stopped' }));

engine.onloading = (share) => { const arrived = Math.floor(share * 100); if (arrived !== state.arrived) set({ arrived }); };

export const setTransportStatus = (status: TransportStatus) => set({ status, arrived: null });
export const setPlayScope = (scope: PlayScope) => set({ scope });
export const getTransport = () => state;

/** Subscribe to part of the transport. The selector must return a primitive or a stable reference. */
export function useTransport<T>(select: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

/**
 * Call `draw` with the playhead tick: every frame while playing, and once whenever it moves while
 * stopped. `draw` should set a style or paint a canvas, never set React state.
 */
export function usePlayhead(draw: (tick: number) => void) {
  const ref = useRef(draw);
  useEffect(() => { ref.current = draw; });
  const redraw = useCallback(() => ref.current(engine.tick), []);
  useEffect(() => {
    let raf = 0;
    const loop = () => { redraw(); if (engine.playing) raf = requestAnimationFrame(loop); };
    const kick = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); };
    kick();
    let wasPlaying = engine.playing;
    const off = subscribe(() => { if (engine.playing !== wasPlaying || !engine.playing) { wasPlaying = engine.playing; kick(); } });
    return () => { off(); cancelAnimationFrame(raf); };
  }, [redraw]);
  // Zooming or scrolling re-renders the owner; keep the line in place then too.
  useEffect(redraw);
}
