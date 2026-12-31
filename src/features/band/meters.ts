// Channel meters. One animation loop writes to every meter on screen; React is not involved.
import { useCallback, useSyncExternalStore } from 'react';
import { engine } from '../../audio/engine';
import { meterPos } from './taper';

/** Peak of each channel, 0..1, when the engine can measure channels. */
type Metered = typeof engine & { channelLevel?: (id: string) => number };
export const hasChannelMeters = () => typeof (engine as Metered).channelLevel === 'function';

const meters = new Map<HTMLElement, { id: string; held: number }>();
const FALL = 0.93;
let raf = 0;

/** A stereo meter: the level falls slowly and its highest point stays for a moment. */
interface Stereo { id: string; now: [number, number]; held: [number, number]; until: [number, number] }
const stereo = new Map<HTMLElement, Stereo>();
const HOLD = 1400, HOLD_FALL = 0.95;

/** The loudest a channel has been over full level since somebody looked, by channel. */
let clipped: Readonly<Record<string, number>> = {};
const clipListeners = new Set<() => void>();
const setClipped = (next: typeof clipped) => { clipped = next; clipListeners.forEach((l) => l()); };
export const clearClip = (id?: string) => { const { [id ?? '']: _gone, ...rest } = clipped; setClipped(id ? rest : {}); };
/** How far over full level a channel went, or undefined when it did not. Stays until it is cleared. */
export const useClip = (id: string) => useSyncExternalStore((l) => { clipListeners.add(l); return () => { clipListeners.delete(l); }; }, () => clipped[id]);

function frameStereo(now: number): boolean {
  let alive = false;
  for (const [el, m] of stereo) {
    const { left, right, peak } = engine.levels(m.id);
    [left, right].forEach((v, c) => {
      m.now[c] = Math.max(v, m.now[c] * FALL);
      if (m.now[c] < 0.001) m.now[c] = 0;
      if (v >= m.held[c] && v > 0) { m.held[c] = v; m.until[c] = now + HOLD; }
      else if (now > m.until[c]) m.held[c] = m.held[c] < 0.001 ? 0 : m.held[c] * HOLD_FALL;
      if (m.now[c] || m.held[c]) alive = true;
      el.style.setProperty(c ? '--r' : '--l', meterPos(m.now[c]).toFixed(3));
      el.style.setProperty(c ? '--hr' : '--hl', meterPos(m.held[c]).toFixed(3));
    });
    // A little room, so a sound at exactly full level does not light it.
    if (peak > 1.0005 && peak > (clipped[m.id] ?? 0)) setClipped({ ...clipped, [m.id]: peak });
  }
  return alive;
}
const buffer = new Float32Array(1024);

function masterPeak() {
  if (!engine.analyser) return 0;
  engine.analyser.getFloatTimeDomainData(buffer);
  let peak = 0;
  for (const v of buffer) peak = Math.max(peak, Math.abs(v));
  return peak;
}
const levelOf = (id: string) => (id === 'master' ? masterPeak() : (engine as Metered).channelLevel?.(id) ?? 0);

function frame(now: number) {
  let alive = frameStereo(now) || engine.playing;
  for (const [el, m] of meters) {
    m.held = Math.max(levelOf(m.id), m.held * FALL);
    if (m.held < 0.001) m.held = 0; else alive = true;
    el.style.setProperty('--level', meterPos(m.held).toFixed(3));
  }
  raf = alive && meters.size + stereo.size ? requestAnimationFrame(frame) : 0;
}
const wake = () => { if (!raf && meters.size + stereo.size) raf = requestAnimationFrame(frame); };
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

/** Ref for a stereo meter: `--l` and `--r` follow the level, `--hl` and `--hr` the held peak. */
export function useStereoMeter(id: string) {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    stereo.set(el, { id, now: [0, 0], held: [0, 0], until: [0, 0] });
    wake();
    return () => { stereo.delete(el); };
  }, [id]);
}
