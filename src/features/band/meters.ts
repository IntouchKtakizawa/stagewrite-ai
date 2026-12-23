// Channel meters. One animation loop writes to every meter on screen; React is not involved.
import { useCallback } from 'react';
import { engine } from '../../audio/engine';
import { meterPos } from './taper';

/** Peak of each channel, 0..1, when the engine can measure channels. */
type Metered = typeof engine & { channelLevel?: (id: string) => number };
export const hasChannelMeters = () => typeof (engine as Metered).channelLevel === 'function';

const meters = new Map<HTMLElement, { id: string; held: number }>();
const FALL = 0.93;
let raf = 0;
const buffer = new Float32Array(1024);

function masterPeak() {
  if (!engine.analyser) return 0;
  engine.analyser.getFloatTimeDomainData(buffer);
  let peak = 0;
  for (const v of buffer) peak = Math.max(peak, Math.abs(v));
  return peak;
}
const levelOf = (id: string) => (id === 'master' ? masterPeak() : (engine as Metered).channelLevel?.(id) ?? 0);

function frame() {
  let alive = engine.playing;
  for (const [el, m] of meters) {
    m.held = Math.max(levelOf(m.id), m.held * FALL);
    if (m.held < 0.001) m.held = 0; else alive = true;
    el.style.setProperty('--level', meterPos(m.held).toFixed(3));
  }
  raf = alive && meters.size ? requestAnimationFrame(frame) : 0;
}
const wake = () => { if (!raf && meters.size) raf = requestAnimationFrame(frame); };
engine.subscribe(wake);

/** Ref for an element whose `--level` should follow a channel ('master' is the whole mix). */
export function useMeter(id: string) {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    meters.set(el, { id, held: 0 });
    wake();
    return () => { meters.delete(el); };
  }, [id]);
}
