// Where the metre changes along a song. Bars are counted through the whole song, so everything that names a bar,
// draws a bar line or snaps to one asks here. A song in one metre has a single entry at its start.
import { barTicks, beatTicks, groupStarts, pulseTicks, sameTs, STEP_TICKS, tsLabel, type TimeSignature } from './timing';

export interface Metre {
  /** Song tick from which it holds. */
  tick: number;
  ts: TimeSignature;
  /** Bars before it. A bar that the change cuts short counts as one. */
  bar: number;
}
export type Metres = readonly Metre[];

/** Metres of parts that follow one another. An entry is made where the metre changes, and where a part begins off the
    bar because the one before stopped inside it: bars are counted from there again. */
export function metresFrom(parts: readonly { start: number; ts: TimeSignature }[], fallback: TimeSignature): Metres {
  const out: Metre[] = [];
  for (const { start, ts } of parts) {
    const last = out[out.length - 1];
    if (!last) out.push({ tick: 0, ts, bar: 0 });
    else if (!sameTs(last.ts, ts) || (start - last.tick) % barTicks(last.ts)) out.push({ tick: start, ts, bar: last.bar + Math.ceil((start - last.tick) / barTicks(last.ts) - 1e-6) });
  }
  return out.length ? out : [{ tick: 0, ts: fallback, bar: 0 }];
}

/** The metre that holds at a tick. */
export function metreAt(metres: Metres, tick: number): Metre {
  let i = metres.length - 1;
  while (i > 0 && metres[i].tick > tick) i--;
  return metres[i];
}

/** The bar a tick is in, counted from 0, and where that bar begins. */
export function barAt(metres: Metres, tick: number): { bar: number; start: number; ts: TimeSignature } {
  const m = metreAt(metres, tick), len = barTicks(m.ts), n = Math.max(0, Math.floor((tick - m.tick) / len));
  return { bar: m.bar + n, start: m.tick + n * len, ts: m.ts };
}

/** Where the bar with this number, counted from 0, begins. */
export function tickOfBar(metres: Metres, bar: number): number {
  let i = metres.length - 1;
  while (i > 0 && metres[i].bar > bar) i--;
  return metres[i].tick + (bar - metres[i].bar) * barTicks(metres[i].ts);
}

/** Where the bar after a tick begins: a change of metre may come first. */
export const nextBar = (metres: Metres, tick: number): number => tickOfBar(metres, barAt(metres, tick).bar + 1);

/** Bars up to a tick, a part of one counting as one. */
export function barsUntil(metres: Metres, total: number): number {
  const m = metreAt(metres, Math.max(0, total - 1));
  return m.bar + Math.max(0, Math.ceil((total - m.tick) / barTicks(m.ts)));
}

/** Bar, beat and sixteenth, all counted from 1, as shown in the transport display. */
export function positionAt(metres: Metres, tick: number) {
  const t = Math.max(0, Math.floor(tick)), { bar, start, ts } = barAt(metres, t), inBar = t - start, beat = beatTicks(ts);
  return { bar: bar + 1, beat: Math.floor(inBar / beat) + 1, sixteenth: Math.floor((inBar % beat) / STEP_TICKS) + 1 };
}

/** Every metre that is used, in the order they are heard. */
export const metresLabel = (metres: Metres): string => [...new Set(metres.map((m) => tsLabel(m.ts)))].join(', ');

/** What a drag sticks to: whole bars, the beats that are felt, or written beats. */
export type GridSize = 'bar' | 'pulse' | 'beat';
export const gridSize = (ts: TimeSignature, size: GridSize) => (size === 'bar' ? barTicks(ts) : size === 'pulse' ? pulseTicks(ts) : beatTicks(ts));

/** The nearest line of the grid. It starts again at every entry, which is a line itself. */
export function snapToGrid(metres: Metres, tick: number, size: GridSize): number {
  const m = metreAt(metres, tick), unit = gridSize(m.ts, size), at = m.tick + Math.round((tick - m.tick) / unit) * unit;
  const next = metres[metres.indexOf(m) + 1];
  return next && Math.abs(next.tick - tick) <= Math.abs(at - tick) ? next.tick : at;
}

/**
 * The time signatures to write for programs that count bars from them. A bar that is cut short gets a signature of its
 * own, so that the bar lines after it are where they are here.
 */
export function writtenSignatures(metres: Metres): { tick: number; ts: TimeSignature }[] {
  return metres.flatMap(({ tick, ts }, i) => {
    const next = metres[i + 1], over = next ? (next.tick - tick) % barTicks(ts) : 0;
    const same = i > 0 && sameTs(metres[i - 1].ts, ts) && (tick - metres[i - 1].tick) % barTicks(ts) === 0;
    const out = same ? [] : [{ tick, ts }], unit = over % beatTicks(ts) === 0 ? ts.den : 16;
    const num = over / ((beatTicks(ts) * ts.den) / unit);
    if (over && Number.isInteger(num)) {
      const short = { tick: next!.tick - over, ts: { num, den: unit } as TimeSignature };
      if (short.tick === tick) out[0] = short; else out.push(short);
    }
    return out;
  });
}

/** How strongly the metronome sounds: the first beat of a bar, a felt beat, or a beat within a felt one, as in 7/8. */
export type Click = 'bar' | 'beat' | 'small';
/** Every click from one place in a bar to another, in ticks from the start of a bar. Bars follow each other. */
export function clicksIn(ts: TimeSignature, from: number, to: number): { at: number; level: Click }[] {
  const pulse = pulseTicks(ts), bar = barTicks(ts), felt = new Set(groupStarts(ts)), out: { at: number; level: Click }[] = [];
  for (let at = Math.max(0, Math.ceil(from / pulse)) * pulse; at < to; at += pulse) out.push({ at, level: at % bar === 0 ? 'bar' : felt.has(at % bar) ? 'beat' : 'small' });
  return out;
}

/** What is counted before playing from a place: a whole bar, and when that is inside a bar, also its beats up to there. */
export function countInOf(metres: Metres, tick: number): { ts: TimeSignature; ticks: number; clicks: { at: number; level: Click }[] } {
  const { ts, start } = barAt(metres, tick), ticks = barTicks(ts) + Math.max(0, tick - start);
  return { ts, ticks, clicks: clicksIn(ts, 0, ticks) };
}
