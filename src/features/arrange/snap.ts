// What things on the timeline stick to: a choice of the user, or lines that suit the zoom.
import { barAt, tickOfBar, type Metres } from '../../music/metre';
import { barTicks, beatTicks, PPQ, pulseTicks } from '../../music/timing';
import { gridAt, type Grid, type Span } from './layout';

export type SnapChoice = 'smart' | 'off' | 'bar' | 'beat' | '1/8' | '1/16' | '1/32' | '1/4T' | '1/8T' | '1/16T';
export const SNAPS: readonly { id: SnapChoice; label: string; short: string; ticks?: number }[] = [
  { id: 'smart', label: 'Smart, by the zoom', short: 'Smart' }, { id: 'off', label: 'Off', short: 'Off' },
  { id: 'bar', label: 'Bar', short: 'Bar' }, { id: 'beat', label: 'Beat', short: 'Beat' },
  { id: '1/8', label: '1/8', short: '1/8', ticks: PPQ / 2 }, { id: '1/16', label: '1/16', short: '1/16', ticks: PPQ / 4 }, { id: '1/32', label: '1/32', short: '1/32', ticks: PPQ / 8 },
  { id: '1/4T', label: '1/4 triplet', short: '1/4T', ticks: (PPQ * 2) / 3 }, { id: '1/8T', label: '1/8 triplet', short: '1/8T', ticks: PPQ / 3 }, { id: '1/16T', label: '1/16 triplet', short: '1/16T', ticks: PPQ / 6 },
];
/** Far enough in, Smart goes below the beat. Pixels per bar. */
const FINE = 400, FINER = 600;

/** Length of a line at a place, or null where the grid of the zoom is used. */
function divisionOf(choice: SnapChoice, zoom: number): number | 'bar' | 'beat' | null {
  if (choice === 'bar' || choice === 'beat') return choice;
  if (choice === 'smart') return zoom >= FINER ? PPQ / 4 : zoom >= FINE ? PPQ / 2 : null;
  return SNAPS.find((s) => s.id === choice)?.ticks ?? null;
}
const unitOf = (metres: Metres, tick: number, size: number | 'bar' | 'beat') => { const { ts } = barAt(metres, tick); return size === 'bar' ? barTicks(ts) : size === 'beat' ? pulseTicks(ts) : size; };

export function gridFor(metres: Metres, zoom: number, choice: SnapChoice): Grid {
  // Without a grid the keys still need a step to move by.
  if (choice === 'off') return { snap: Math.round, unitAt: () => PPQ / 4 };
  const size = divisionOf(choice, zoom);
  if (size === null) return gridAt(metres, zoom);
  return {
    unitAt: (tick) => unitOf(metres, tick, size),
    // Lines are counted from each bar, so that triplets and short bars never drift.
    snap: (tick) => {
      const { bar, start } = barAt(metres, tick), next = tickOfBar(metres, bar + 1), unit = unitOf(metres, tick, size), at = start + Math.round((tick - start) / unit) * unit;
      return at > next || Math.abs(next - tick) <= Math.abs(at - tick) ? next : at;
    },
  };
}
/** Off lets go of the edges of sections and regions as well. */
export const sticks = (choice: SnapChoice) => choice !== 'off';

/** Where a region lands that was dragged from `start` by `d` ticks. `edges` are other places it sticks to. */
export function landing(start: number, d: number, grid: Grid, edges: readonly number[], relative: boolean): number {
  if (relative) { const off = start - grid.snap(start); return Math.max(0, Math.round(grid.snap(start - off + d) + off)); }
  let best = grid.snap(start + d);
  for (const e of edges) if (Math.abs(e - start - d) < Math.abs(best - start - d)) best = e;
  return Math.max(0, Math.round(best));
}

/** Lines between those that are drawn anyway, when the chosen grid is finer and there is room for it. */
export function fineMarks(span: Span, metres: Metres, zoom: number, ppt: number, choice: SnapChoice): number[] {
  const size = divisionOf(choice, zoom);
  if (typeof size !== 'number' || size * ppt < 6) return [];
  const out: number[] = [];
  for (let bar = barAt(metres, Math.max(0, span.start)).bar, start = tickOfBar(metres, bar); start < span.end; bar++) {
    const next = tickOfBar(metres, bar + 1), beat = beatTicks(barAt(metres, start).ts);
    for (let t = size; start + t < next; t += size) if (t % beat && start + t >= span.start && start + t <= span.end) out.push(start + t);
    start = next;
  }
  return out;
}
