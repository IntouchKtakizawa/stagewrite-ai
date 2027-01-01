// Reads automation lines. The desk turns the result into ramps on the audio clock, a stretch at a time.
import { PPQ } from '../music/timing';
import type { AutomationLane, AutoPoint, Curve } from '../state/daw';

const ease = (x: number) => x * x * (3 - 2 * x);

/** Index of the last point at or before `tick`, or -1. */
function before(points: readonly AutoPoint[], tick: number): number {
  let lo = 0, hi = points.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (points[mid].tick <= tick) lo = mid + 1; else hi = mid; }
  return lo - 1;
}

/** How far a line has come when it is `x` of the way to its next point. */
const bend = (curve: Curve, x: number) => (curve === 'smooth' ? ease(x) : curve === 'slow' ? x * x * x : curve === 'fast' ? 1 - (1 - x) ** 3 : x);

/** Value of the line at a place, 0..1. Level before the first point and after the last. */
export function laneValue(l: Pick<AutomationLane, 'points'>, tick: number): number {
  const { points } = l, i = before(points, tick);
  if (i < 0) return points[0]?.value ?? 0;
  const a = points[i], b = points[i + 1];
  if (!b || a.curve === 'hold') return a.value;
  const x = (tick - a.tick) / (b.tick - a.tick);
  return a.value + (b.value - a.value) * bend(a.curve, x);
}

export interface Ramp { tick: number; value: number; /** Jump there instead of moving in a straight line. */ jump: boolean }

/** Where a line that only knows on and off changes sides: at its steps, and where a slope passes the middle. */
export function laneSwitches(l: Pick<AutomationLane, 'points'>, from: number, to: number): { tick: number; on: boolean }[] {
  const out: { tick: number; on: boolean }[] = [];
  let at = from, was = laneValue(l, from), on = was >= 0.5;
  for (const r of laneRamps(l, from, to, true)) {
    if (r.value >= 0.5 !== on) { on = !on; out.push({ tick: r.jump ? r.tick : at + ((r.tick - at) * (0.5 - was)) / (r.value - was), on }); }
    at = r.tick; was = r.value;
  }
  return out;
}

/** How often a bent line gets a corner. */
const GRID = PPQ / 16;

/**
 * Corners of the line after `from` up to and including `to`. `bent` asks for corners along straight
 * pieces too, for parameters whose scale is not even.
 */
export function laneRamps(l: Pick<AutomationLane, 'points'>, from: number, to: number, bent = false): Ramp[] {
  const { points } = l, out: Ramp[] = [];
  if (!points.length || to <= from) return out;
  let at = from;
  for (let i = before(points, from); at < to; i++) {
    const a = points[i], b = points[i + 1], end = Math.min(to, b?.tick ?? to);
    if (a && b && a.curve !== 'hold' && a.value !== b.value && (bent || a.curve !== 'linear')) for (let t = Math.floor(at / GRID + 1) * GRID; t < end; t += GRID) out.push({ tick: t, value: laneValue(l, t), jump: false });
    if (b && end === b.tick) {
      const held = !a || a.curve === 'hold';
      // The value just before the point, then the point itself, so a step stays a step.
      out.push({ tick: end, value: held ? a?.value ?? b.value : b.value, jump: false });
      if (held && a && a.value !== b.value) out.push({ tick: end, value: b.value, jump: true });
    } else out.push({ tick: end, value: laneValue(l, end), jump: false });
    at = end;
  }
  return out;
}
