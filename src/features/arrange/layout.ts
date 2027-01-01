// Timeline geometry as pure functions: ticks to pixels, what is visible, what is under the pointer.
import type { Arrangement, Segment } from '../../audio/arrange';
import { barAt, gridSize, metreAt, snapToGrid, tickOfBar, type GridSize, type Metres } from '../../music/metre';
import { barTicks, beatTicks, pulseTicks, sameTs, type TimeSignature } from '../../music/timing';

export interface Span { start: number; end: number }

/** Zoom is kept as pixels per bar of the song's metre, because that is what a person sees. */
export const ZOOM_MIN = 2;
export const ZOOM_MAX = 640;
export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/** The zoom at which the whole song fits, leaving a little air after it. */
export const fitZoom = (total: number, ts: TimeSignature, width: number) => clampZoom(Math.max(1, width - 48) / (Math.max(1, total) / barTicks(ts)));
/** First view of a song: all of it when that is readable, otherwise a readable part. */
export const openingZoom = (total: number, ts: TimeSignature, width: number) => Math.min(220, Math.max(28, fitZoom(total, ts, width)));

/** Scroll position that keeps the tick under `x` (pixels from the left of the view) in place while zooming. */
export const zoomScroll = (scroll: number, x: number, from: number, to: number) => Math.max(0, ((scroll + x) * to) / from - x);

export interface SectionBlock { index: number; id: string; start: number; end: number; pass: number; repeat: number }
/** One block per section, covering all of its repeats. */
export function sectionBlocks(segments: readonly Segment[]): SectionBlock[] {
  const out: SectionBlock[] = [];
  for (const s of segments) {
    const last = out[out.length - 1];
    if (last && last.index === s.sectionIndex) { last.end = s.start + s.length; last.repeat++; }
    else out.push({ index: s.sectionIndex, id: s.sectionId, start: s.start, end: s.start + s.length, pass: s.length, repeat: 1 });
  }
  return out;
}

/** Items of a list sorted by start that touch the span. */
export function visible<T extends { start: number }>(items: readonly T[], span: Span, endOf: (x: T) => number): T[] {
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (endOf(items[mid]) <= span.start) lo = mid + 1; else hi = mid; }
  const out: T[] = [];
  for (let i = lo; i < items.length && items[i].start < span.end; i++) out.push(items[i]);
  return out;
}

export interface RulerMark { tick: number; bar: number; label: boolean; /** Set where the metre changes. */ metre?: TimeSignature }
/** Bar lines in view. Bars are counted through the whole song, like the position display. */
export function rulerMarks(span: Span, metres: Metres, zoom: number): RulerMark[] {
  const every = [1, 2, 4, 8, 16, 32, 64].find((n) => n * zoom >= 34) ?? 128;
  // Below a few pixels per bar, lines for every bar would only be grey noise.
  const step = zoom >= 7 ? 1 : every;
  const out: RulerMark[] = [];
  for (let i = Math.max(0, Math.floor(barAt(metres, Math.max(0, span.start)).bar / step) * step), tick = tickOfBar(metres, i); tick <= span.end; i += step, tick = tickOfBar(metres, i)) out.push({ tick, bar: i + 1, label: i % every === 0 });
  if (metres.length > 1) for (const [i, m] of metres.entries()) {
    if (m.tick < span.start || m.tick > span.end) continue;
    const at = out.findIndex((x) => x.tick >= m.tick), here = { tick: m.tick, bar: m.bar + 1, label: true, ...(i && sameTs(metres[i - 1].ts, m.ts) ? {} : { metre: m.ts }) };
    if (at < 0) out.push(here); else out.splice(at, out[at].tick === m.tick ? 1 : 0, here);
  }
  // The metre is written beside its bar number. The next number waits until there is room, and so does one just before it.
  const px = (ticks: number) => (ticks / barTicks(metres[0].ts)) * zoom;
  for (const m of out.filter((x) => x.metre)) for (const x of out) if (!x.metre && x.label && (x.tick > m.tick ? px(x.tick - m.tick) < 58 : px(m.tick - x.tick) < 22)) x.label = false;
  return out;
}

/** Beat lines between the bars, only when there is room for them. */
export function beatMarks(span: Span, metres: Metres, ppt: number): number[] {
  const out: number[] = [];
  metres.forEach(({ tick, ts }, i) => {
    const bar = barTicks(ts), pulse = pulseTicks(ts), beat = beatTicks(ts), end = Math.min(span.end, (metres[i + 1]?.tick ?? Infinity) - 1);
    const step = beat * ppt >= 14 ? beat : pulse * ppt >= 9 ? pulse : 0;
    if (step) for (let t = Math.max(0, Math.floor((span.start - tick) / step) * step); tick + t <= end; t += step) if (t % bar) out.push(tick + t);
  });
  return out;
}

/** What a drag sticks to. The lines of the grid follow the metre, so how far apart they are depends on the place. */
export interface Grid { snap: (tick: number) => number; unitAt: (tick: number) => number }
/** Grid that a dragged loop edge or the playhead sticks to at this zoom. */
export function gridAt(metres: Metres, zoom: number): Grid {
  const size: GridSize = zoom >= 200 ? 'beat' : zoom >= 90 ? 'pulse' : 'bar';
  return { snap: (tick) => snapToGrid(metres, tick, size), unitAt: (tick) => gridSize(metreAt(metres, tick).ts, size) };
}

/** Nearest grid line or section edge. Sections may start off the bar, so their edges count too. */
export function snapTick(tick: number, grid: Grid, edges: readonly number[], total: number): number {
  let best = grid.snap(tick);
  for (const e of edges) if (Math.abs(e - tick) < Math.abs(best - tick)) best = e;
  return Math.min(total, Math.max(0, best));
}

/** Two ends of a drag in either direction, at least one grid step long and inside the song. */
export function dragRegion(from: number, to: number, unit: number, total: number): Span {
  const start = Math.min(from, to), end = Math.max(from, to);
  if (end > start) return { start, end };
  const e = Math.min(total, start + unit);
  return { start: Math.max(0, e - unit), end: e };
}

/** The part of a loop that is still inside the song, or null when the song has shrunk past it. */
export function clampLoop(region: Span | null, total: number): Span | null {
  if (!region || region.start >= total) return null;
  return region.end > total ? { start: region.start, end: total } : region;
}

/** Where a dragged block would land: the list index it would have after the move. */
export function dropIndex(blocks: readonly Span[], from: number, tick: number): number {
  let to = 0;
  for (let i = 0; i < blocks.length; i++) if (i !== from && tick > (blocks[i].start + blocks[i].end) / 2) to++;
  return to;
}
/** Tick at which to draw the insertion line for a move from `from` to `to`. */
export const dropEdge = (blocks: readonly Span[], from: number, to: number) => (to > from ? blocks[to]?.end : blocks[to]?.start) ?? 0;

export const segmentsOf = (a: Pick<Arrangement, 'segments'>, sectionIndex: number): Span | null => {
  const s = a.segments.filter((x) => x.sectionIndex === sectionIndex);
  return s.length ? { start: s[0].start, end: s[s.length - 1].start + s[s.length - 1].length } : null;
};

/** The most of a chord name that fits a block. Leaving off an extension is better than cutting a letter in half.
    `smallOnly` keeps a row in one size once any of its names needs the small one. */
export function fitChordName(symbol: string, width: number, smallOnly = false): { text: string; small: boolean } | null {
  const m = /^([A-G][#b]?)(m(?!aj))?(.*?)(\/[A-G][#b]?)?$/.exec(symbol);
  if (!m) return null;
  const [, root, minor = '', rest, slash = ''] = m;
  const wide = (t: string, ext: string, size: number) => size * ([...t].reduce((n, c) => n + (c === 'm' ? 0.98 : c === '#' || c === 'b' ? 0.55 : 0.74), 0) + ext.length * 0.44);
  for (const text of [symbol, root + minor + rest, root + minor]) {
    const ext = text === root + minor ? '' : rest + (text === symbol ? slash : '');
    for (const small of smallOnly ? [true] : [false, true]) if (wide(root + minor, ext, small ? 11.5 : 15) + (small ? 5 : 11) <= width) return { text, small };
  }
  return null;
}

/** What a section plays goes where its section goes. */
export const follows = (name: string) => `${name} follows the section. Duplicate the section to copy it.`;
