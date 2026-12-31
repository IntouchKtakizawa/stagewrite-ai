// Channel meters. One animation loop reads every channel once and writes to every meter on screen; React
// is not involved. A channel that nobody looks at is not measured at all.
import { useCallback, useSyncExternalStore } from 'react';
import { engine } from '../../audio/engine';
import type { Level } from '../../audio/desk';
import { gainToDb, meterPos } from './taper';

/** Peak of each channel, 0..1, when the engine can measure channels. */
type Metered = typeof engine & { channelLevel?: (id: string) => number };
export const hasChannelMeters = () => typeof (engine as Metered).channelLevel === 'function';

const meters = new Map<HTMLElement, { id: string; held: number }>();
const FALL = 0.93;
let raf = 0;

/** A stereo meter: the level falls slowly, its highest point stays for a moment, and the average moves as slowly as the ear judges. */
interface Stereo { id: string; now: [number, number]; held: [number, number]; until: [number, number]; power: [number, number]; at: number }
const stereo = new Map<HTMLElement, Stereo>();
const HOLD = 1400, HOLD_FALL = 0.95;
/** Seconds over which the average is taken. */
const AVERAGE = 0.3;

// ---------- reading ----------

/** Looks a little further back than the last time, so that nothing falls between two frames, however late one is. */
const OVERLAP = 0.006;
const readings = new Map<string, { frame: number; clock: number; level: Level }>();
/** Level of a channel since the frame before. Everything that asks in the same frame gets the same answer. */
export function readLevel(id: string, frame: number): Level {
  const was = readings.get(id), clock = engine.ctx?.currentTime ?? 0;
  if (was && (was.frame === frame || was.clock === clock)) { was.frame = frame; return was.level; }
  const level = engine.levels(id, was && clock > was.clock ? clock - was.clock + OVERLAP : undefined);
  readings.set(id, { frame, clock, level });
  return level;
}
const watchers = new Map<string, number>();
/** Say that a channel is looked at, until the returned function is called. */
export function watchLevel(id: string): () => void {
  watchers.set(id, (watchers.get(id) ?? 0) + 1);
  return () => {
    watchers.set(id, watchers.get(id)! - 1);
    // Later, because a meter that is drawn again is taken away first.
    queueMicrotask(() => { if (watchers.get(id) === 0) { watchers.delete(id); readings.delete(id); engine.unmeter(id); } });
  };
}

// ---------- highest levels ----------

/** What a channel did over full level: how far, how often, and where in the song each time began. */
export interface Clip { peak: number; times: number; at: readonly number[] }
const CLIPS_KEPT = 50;
/** Milliseconds under full level after which the next time counts as another. */
const APART = 300;
let clipped: Readonly<Record<string, Clip>> = {};
const lastOver = new Map<string, number>();
const clipListeners = new Set<() => void>();
const setClipped = (next: typeof clipped) => { clipped = next; clipListeners.forEach((l) => l()); };
const subscribeClips = (l: () => void) => { clipListeners.add(l); return () => { clipListeners.delete(l); }; };
/** Highest level of each channel since it was cleared, and the places that show it as a number. */
const tops = new Map<string, number>();
const numbers = new Map<HTMLElement, string>();

export function clearClip(id?: string) {
  if (id) { tops.delete(id); lastOver.delete(id); } else { tops.clear(); lastOver.clear(); }
  numbers.forEach((_, el) => writeTop(el));
  const { [id ?? '']: _gone, ...rest } = clipped;
  setClipped(id ? rest : {});
}
/** How far over full level a channel went, or undefined when it did not. Stays until it is cleared. */
export const useClip = (id: string) => useSyncExternalStore(subscribeClips, () => clipped[id]);
export const getClips = () => clipped;
export const useClips = () => useSyncExternalStore(subscribeClips, getClips);

let song: string | null = null;
/** Channels of another song may have the same names. */
export function metersOf(id: string) { if (song !== id) { if (song !== null) clearClip(); song = id; } }

/** Short enough for a narrow strip: whole numbers from ten down. */
export function topLabel(peak: number): string {
  const db = gainToDb(peak);
  if (db < -60) return '–';
  const s = Math.abs(db) >= 9.95 ? Math.abs(db).toFixed(0) : Math.abs(db).toFixed(1);
  return s === '0.0' ? s : `${db < 0 ? '−' : '+'}${s}`;
}
function writeTop(el: HTMLElement) { const text = topLabel(tops.get(numbers.get(el)!) ?? 0); if (el.textContent !== text) el.textContent = text;
  // Nothing has sounded since it was cleared, so there is nothing to clear.
  el.closest('button')?.setAttribute('aria-disabled', String(text === '–')); }

/** Keep what a reading says about the highest level. Exported for its test. */
export function noteLevel(id: string, peak: number, now: number, tick: number) {
  if (peak > (tops.get(id) ?? 0)) tops.set(id, peak);
  // A little room, so a sound at exactly full level does not light it.
  if (peak <= 1.0005) return;
  const was = clipped[id], again = now - (lastOver.get(id) ?? -Infinity) > APART;
  lastOver.set(id, now);
  if (!was || again || peak > was.peak) setClipped({ ...clipped, [id]: { peak: Math.max(peak, was?.peak ?? 0), times: (was?.times ?? 0) + (again ? 1 : 0), at: again && (was?.at.length ?? 0) < CLIPS_KEPT ? [...(was?.at ?? []), tick] : was?.at ?? [] } });
}

/** Channels whose highest level is wanted though no meter of theirs is on the page. */
const noting = new Map<string, number>();
export function noteChannels(ids: readonly string[]): () => void {
  const offs = ids.map((id) => { noting.set(id, (noting.get(id) ?? 0) + 1); return watchLevel(id); });
  wake();
  return () => { offs.forEach((off) => off()); for (const id of ids) { const n = noting.get(id)! - 1; if (n) noting.set(id, n); else noting.delete(id); } };
}

// ---------- drawing ----------

function frameStereo(now: number): boolean {
  let alive = false;
  const noted = new Set<string>();
  for (const [el, m] of stereo) {
    const { left, right, peak, powerL, powerR } = readLevel(m.id, now), share = 1 - Math.exp(-Math.min(1, (now - m.at) / 1000) / AVERAGE);
    m.at = now;
    [left, right].forEach((v, c) => {
      m.now[c] = Math.max(v, m.now[c] * FALL);
      if (m.now[c] < 0.001) m.now[c] = 0;
      if (v >= m.held[c] && v > 0) { m.held[c] = v; m.until[c] = now + HOLD; }
      else if (now > m.until[c]) m.held[c] = m.held[c] < 0.001 ? 0 : m.held[c] * HOLD_FALL;
      m.power[c] += ((c ? powerR : powerL) - m.power[c]) * share;
      if (m.power[c] < 1e-6) m.power[c] = 0;
      if (m.now[c] || m.held[c] || m.power[c]) alive = true;
      el.style.setProperty(c ? '--r' : '--l', meterPos(m.now[c]).toFixed(3));
      el.style.setProperty(c ? '--hr' : '--hl', meterPos(m.held[c]).toFixed(3));
      el.style.setProperty(c ? '--ar' : '--al', meterPos(Math.sqrt(m.power[c])).toFixed(3));
    });
    if (!noted.has(m.id)) { noted.add(m.id); noteLevel(m.id, peak, now, engine.tick); }
  }
  for (const id of noting.keys()) if (!noted.has(id)) { noted.add(id); noteLevel(id, readLevel(id, now).peak, now, engine.tick); }
  if (noted.size) numbers.forEach((_, el) => writeTop(el));
  return alive;
}

function frame(now: number) {
  let alive = frameStereo(now) || engine.playing;
  for (const [el, m] of meters) {
    m.held = Math.max(Math.min(1, readLevel(m.id, now).peak), m.held * FALL);
    if (m.held < 0.001) m.held = 0; else alive = true;
    el.style.setProperty('--level', meterPos(m.held).toFixed(3));
  }
  raf = alive && meters.size + stereo.size + noting.size ? requestAnimationFrame(frame) : 0;
}
const wake = () => { if (!raf && meters.size + stereo.size + noting.size) raf = requestAnimationFrame(frame); };
engine.subscribe(wake);

/** Ref for an element whose `--level` should follow a channel ('master' is the whole mix). */
export function useMeter(id: string) {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    meters.set(el, { id, held: 0 });
    const off = watchLevel(id);
    wake();
    return () => { meters.delete(el); off(); };
  }, [id]);
}

/** Ref for a stereo meter: `--l` and `--r` follow the peak, `--al` and `--ar` the average, `--hl` and `--hr` the held peak. */
export function useStereoMeter(id: string) {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    stereo.set(el, { id, now: [0, 0], held: [0, 0], until: [0, 0], power: [0, 0], at: performance.now() });
    const off = watchLevel(id);
    wake();
    return () => { stereo.delete(el); off(); };
  }, [id]);
}

/** Ref for an element that shows the highest level of a channel since it was cleared, in dB. */
export function useTop(id: string) {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    numbers.set(el, id);
    writeTop(el);
    return () => { numbers.delete(el); };
  }, [id]);
}
