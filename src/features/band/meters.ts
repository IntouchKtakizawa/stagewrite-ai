// Channel meters. One animation loop reads every channel once and draws every meter that can be seen; React
// is not involved. A channel that nobody looks at is not measured at all. Nothing here reads the layout, and
// a meter moves by a canvas or a transform of its own, so that the page around it is not laid out or styled again.
import { useCallback, useSyncExternalStore } from 'react';
import { engine } from '../../audio/engine';
import type { Level } from '../../audio/desk';
import { gainToDb, meterPos } from './taper';

/** Peak of each channel, 0..1, when the engine can measure channels. */
type Metered = typeof engine & { channelLevel?: (id: string) => number };
export const hasChannelMeters = () => typeof (engine as Metered).channelLevel === 'function';

const meters = new Map<HTMLCanvasElement, { id: string; held: number; drawn: number }>();
/** What a level keeps of itself after one frame of a quick screen. Slower screens take several of these steps at once. */
const FALL = 0.93, STEP = 1000 / 60;
let raf = 0;

/** A stereo meter: the level falls slowly, its highest point stays for a moment, and the average moves as slowly as the ear judges. */
interface Stereo { id: string; now: [number, number]; held: [number, number]; until: [number, number]; power: [number, number]; at: number; drawn: string }
const stereo = new Map<HTMLCanvasElement, Stereo>();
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
function writeTop(el: HTMLElement) {
  const text = topLabel(tops.get(numbers.get(el)!) ?? 0);
  if (el.textContent === text) return;
  if (el.firstChild) el.firstChild.nodeValue = text; else el.textContent = text;
  // Nothing has sounded since it was cleared, so there is nothing to clear.
  el.closest('button')?.setAttribute('aria-disabled', String(text === '–'));
}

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

// ---------- what can be seen ----------

const unseen = new WeakSet<Element>();
const sizes = new WeakMap<Element, { w: number; h: number }>();
/** Both tell about an element by themselves, after the page is laid out. Asking it for its place would lay it out in between. */
const sight = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((seen) => {
  for (const { target, isIntersecting } of seen) if (isIntersecting) unseen.delete(target); else unseen.add(target);
  wake();
});
const sizer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((all) => {
  for (const { target, contentRect: { width, height } } of all) {
    const c = target as HTMLCanvasElement, w = Math.round(width * devicePixelRatio), h = Math.round(height * devicePixelRatio);
    sizes.set(c, { w, h });
    const m = stereo.get(c), bar = meters.get(c);
    if (m) m.drawn = '';
    if (bar) bar.drawn = -1;
  }
  wake();
});

// ---------- drawing ----------

let colours: Record<'low' | 'mid' | 'hot' | 'mark' | 'ok', string> | null = null;
/** Asked for once, and again when day turns into night. */
function paint() {
  if (colours) return colours;
  const css = getComputedStyle(document.documentElement), of = (name: string) => css.getPropertyValue(name).trim();
  return colours = { low: of('--meter-low'), mid: of('--meter-mid'), hot: of('--meter-hot'), mark: of('--stage-text'), ok: of('--ok') };
}
if (typeof MutationObserver !== 'undefined') new MutationObserver(() => { colours = null; meters.forEach((m) => { m.drawn = -1; }); wake(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

/** A canvas made ready to be drawn on, or null while it has no size. */
function clean(c: HTMLCanvasElement) {
  const size = sizes.get(c);
  if (!size?.w || !size.h) return null;
  const { w, h } = size;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}
function drawBar(c: HTMLCanvasElement, at: number) {
  const on = clean(c);
  if (!on) return;
  on.g.fillStyle = paint().ok;
  on.g.fillRect(0, Math.round(on.h * (1 - at)), on.w, on.h);
}

/** Per side: the peak, half as bright, the average in front of it, and a line for the peak that is held. */
function drawStereo(c: HTMLCanvasElement, m: Stereo) {
  const size = sizes.get(c);
  if (!size?.h) return;
  const up = (v: number) => Math.round(meterPos(v) * size.h);
  const rows = [0, 1].map((s) => [up(m.now[s]), up(Math.sqrt(m.power[s])), up(m.held[s])]), drawn = rows.join();
  if (drawn === m.drawn) return;
  m.drawn = drawn;
  const on = clean(c);
  if (!on) return;
  const { g, w, h } = on, dot = devicePixelRatio, gap = Math.max(1, Math.round(dot)), wide = (w - gap) / 2, { low, mid, hot, mark } = paint();
  const scale = g.createLinearGradient(0, h, 0, 0);
  scale.addColorStop(0.58, low); scale.addColorStop(0.72, mid); scale.addColorStop(0.88, mid); scale.addColorStop(0.97, hot);
  rows.forEach(([peak, average, held], s) => {
    const x = s * (wide + gap);
    g.globalAlpha = 0.5; g.fillStyle = scale; g.fillRect(x, h - peak, wide, peak);
    g.globalAlpha = 1; g.fillStyle = low; g.fillRect(x, h - average, wide, average);
    if (held) { g.fillStyle = mark; g.fillRect(x, h - held, wide, 1.5 * dot); }
  });
}

function frameStereo(now: number, show: boolean): boolean {
  let alive = false;
  const noted = new Set<string>();
  for (const [el, m] of stereo) {
    const { left, right, peak, powerL, powerR } = readLevel(m.id, now), gone = Math.max(0, now - m.at), share = 1 - Math.exp(-Math.min(1, gone / 1000) / AVERAGE);
    m.at = now;
    [left, right].forEach((v, c) => {
      m.now[c] = Math.max(v, m.now[c] * FALL ** (gone / STEP));
      if (m.now[c] < 0.001) m.now[c] = 0;
      if (v >= m.held[c] && v > 0) { m.held[c] = v; m.until[c] = now + HOLD; }
      else if (now > m.until[c]) m.held[c] = m.held[c] < 0.001 ? 0 : m.held[c] * HOLD_FALL ** (gone / STEP);
      m.power[c] += ((c ? powerR : powerL) - m.power[c]) * share;
      if (m.power[c] < 1e-6) m.power[c] = 0;
      if (m.now[c] || m.held[c] || m.power[c]) alive = true;
    });
    if (show && !unseen.has(el)) drawStereo(el, m);
    // Counted for every channel, seen or not: the light has to be on when somebody looks.
    if (!noted.has(m.id)) { noted.add(m.id); noteLevel(m.id, peak, now, engine.tick); }
  }
  for (const id of noting.keys()) if (!noted.has(id)) { noted.add(id); noteLevel(id, readLevel(id, now).peak, now, engine.tick); }
  if (show && noted.size) numbers.forEach((_, el) => writeTop(el));
  return alive;
}

/** Average time between frames, and the time of the last frame in which meters were drawn. */
let gap = STEP, last = 0, drew = 0;
/** How long the meters of a computer that is late with its frames wait, so that the playhead and the controls go first. They are read in every frame all the same: a reading reaches back only a little further than a late frame. */
export const meterWait = (between: number) => Math.min(100, Math.max(0, (between - 20) * 5));

function frame(now: number) {
  raf = requestAnimationFrame(frame);
  const gone = last ? now - last : STEP, show = now - drew >= meterWait(gap) - 2;
  if (last) gap += (Math.min(100, gone) - gap) * 0.1;
  last = now;
  if (show) drew = now;
  let alive = frameStereo(now, show) || engine.playing;
  for (const [el, m] of meters) {
    m.held = Math.max(Math.min(1, readLevel(m.id, now).peak), m.held * FALL ** (gone / STEP));
    if (m.held < 0.001) m.held = 0; else alive = true;
    const at = Math.round(meterPos(m.held) * 100) / 100;
    if (show && at !== m.drawn && !unseen.has(el)) { m.drawn = at; drawBar(el, at); }
  }
  for (const draw of others) if (draw(now, gone, show)) alive = true;
  // What was drawn last has to be the end of the fall.
  if ((!alive && show) || !any()) { cancelAnimationFrame(raf); raf = 0; last = drew = 0; }
}
const any = () => meters.size + stereo.size + noting.size + others.size > 0;
function wake() { if (!raf && any()) raf = requestAnimationFrame(frame); }
engine.subscribe(wake);

type Other = (now: number, gone: number, show: boolean) => boolean;
const others = new Set<Other>();
/** Read another kind of meter with the rest, with the milliseconds since the last time, and draw it if it is to `show`. It says whether it still moves. */
export function onMeters(draw: Other): () => void {
  others.add(draw);
  wake();
  return () => { others.delete(draw); };
}
/** A lying meter with a mark on it, both 0..1, on a scale that begins to be loud at `mid` and at `hot`. */
export function drawAcross(c: HTMLCanvasElement, level: number, mark: number, mid: number, hot: number) {
  if (!sizes.has(c)) sizer?.observe(c);
  const on = clean(c);
  if (!on) return;
  const { g, w, h } = on, css = paint(), to = level * w, wide = 4 * devicePixelRatio;
  ([[0, css.low], [mid * w, css.mid], [hot * w, css.hot]] as const).forEach(([from, colour]) => { if (to > from) { g.fillStyle = colour; g.fillRect(from, 0, to - from, h); } });
  if (mark > 0.01) { g.fillStyle = css.mark; g.fillRect(mark * w - wide, 0, wide, h); }
}

/** Ref for a canvas with one bar as high as the level of a channel. */
export function useMeter(id: string) {
  return useCallback((el: HTMLCanvasElement | null) => {
    if (!el) return;
    meters.set(el, { id, held: 0, drawn: -1 });
    sight?.observe(el); sizer?.observe(el);
    const off = watchLevel(id);
    wake();
    return () => { meters.delete(el); sight?.unobserve(el); sizer?.unobserve(el); off(); };
  }, [id]);
}

/** Ref for a stereo meter, a canvas of any size. */
export function useStereoMeter(id: string) {
  return useCallback((el: HTMLCanvasElement | null) => {
    if (!el) return;
    stereo.set(el, { id, now: [0, 0], held: [0, 0], until: [0, 0], power: [0, 0], at: performance.now(), drawn: '' });
    sight?.observe(el); sizer?.observe(el);
    const off = watchLevel(id);
    wake();
    return () => { stereo.delete(el); sight?.unobserve(el); sizer?.unobserve(el); off(); };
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
