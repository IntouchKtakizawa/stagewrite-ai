// Automation that is played in by hand, and edits of a whole stretch of a line. All of it is plain data:
// which control is in whose hand, and when, is kept in features/mixer/useAutomation.ts.
import { laneValue } from '../audio/automation';
import { PPQ } from '../music/timing';
import { uid } from '../music/theory';
import { DAW_LIMITS, type AutomationLane, type AutoPoint, type Curve } from './daw';
import { addLane, laneOf } from './mixer';
import type { Project } from './project';
import { lineIn } from './ripple';

/**
 * What a line does while its control is moved by hand and the song plays. Read: the hand is heard, and
 * nothing is kept. Touch: kept until the hand lets go. Latch: the last value goes on until the song stops
 * or the loop turns. Write: as Latch, and the lines of level and pan are written anew from the start.
 */
export type Mode = 'read' | 'touch' | 'latch' | 'write';

/** Where a control stood at a moment, 0..1 as lines are kept. */
export interface Sample { tick: number; value: number }

/** Ticks of the ramp into something new, about 10 ms: too short to hear as a movement, long enough not to click. */
export const EASE_IN = PPQ / 48;
/** Ticks in which a control goes back to its line after the hand has let go: a sixteenth. */
export const GLIDE = PPQ / 4;

const freshId = () => uid() + uid();
const unit = (v: number) => Math.min(1, Math.max(0, v));

/** Add where a control stands now. After a rest, it stood still until just before. */
export function addSample(samples: Sample[], tick: number, value: number): void {
  const at = Math.max(0, Math.round(tick)), last = samples[samples.length - 1];
  if (last && at <= last.tick) { last.value = value; return; }
  if (last && last.value !== value && at - last.tick > 2 * EASE_IN) samples.push({ tick: at - EASE_IN, value: last.value });
  samples.push({ tick: at, value });
}

/**
 * Leave out the samples that a straight line between the others passes near enough. `height` is the scale
 * on which near is judged, as far as a fader moves, because the ear hears levels that way.
 */
export function thin(samples: readonly Sample[], height: (v: number) => number, near: number): Sample[] {
  if (samples.length < 3) return [...samples];
  const keep = new Uint8Array(samples.length), todo: [number, number][] = [[0, samples.length - 1]];
  keep[0] = keep[samples.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop()!, from = samples[a], to = samples[b];
    let worst = near, at = 0;
    for (let i = a + 1; i < b; i++) {
      const x = samples[i], off = Math.abs(height(from.value + ((to.value - from.value) * (x.tick - from.tick)) / (to.tick - from.tick)) - height(x.value));
      if (off > worst) { worst = off; at = i; }
    }
    if (at) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return samples.filter((_, i) => keep[i]);
}
/** The same for a control with names instead of numbers, which jumps from one to the next. */
const steps = (samples: readonly Sample[]) => samples.filter((x, i) => !i || x.value !== samples[i - 1].value);

/**
 * Put new points in place of a stretch of a line. Outside it the line stays as it is: it is ramped into just
 * before `from`, and reached again `glide` ticks after `to`. Without a glide the new points have the last word.
 */
export function splice(l: Pick<AutomationLane, 'points'>, from: number, to: number, points: readonly AutoPoint[], glide: number | null, curve: Curve = 'linear'): AutoPoint[] {
  const there = l.points.length > 0, jumps = curve === 'hold', start = Math.max(0, from - (jumps ? 0 : EASE_IN));
  const before = there && start > 0 ? lineIn(l, 0, start) : [];
  if (before.length && !jumps) before.push({ id: freshId(), tick: start, value: laneValue(l, start), curve: 'linear' });
  const back = to + Math.max(1, glide ?? 0), after = there && glide !== null ? lineIn(l, back, Infinity) : [];
  const last = points[points.length - 1];
  return [...before, ...points.slice(0, -1), ...(last ? [after.length && !jumps ? { ...last, curve: 'linear' as const } : last] : []), ...after];
}

/** How far a thinned line may be from what the hand did, as a share of the way of a fader or knob: 0.1 dB near full level. */
export const NEAR = 0.005;
export interface Stroke {
  channel: string; target: string; samples: readonly Sample[];
  /** Go back to the old line at the end. Otherwise that only happens when the old line goes on after it. */
  back: boolean;
  /** The control has names instead of numbers. */
  jumps?: boolean;
}
/** Write what a hand did into the line of its control, and start a line when there is none. */
export function writeStroke(p: Project, s: Stroke, height: (v: number) => number): Project {
  if (!s.samples.length) return p;
  const begun = addLane(p, s.channel, s.target), l = laneOf(begun, s.channel, s.target);
  if (!l) return p;
  const from = s.samples[0].tick, to = s.samples[s.samples.length - 1].tick, curve: Curve = s.jumps ? 'hold' : 'linear';
  const goesOn = s.back || l.points.some((q) => q.tick > to), glide = goesOn ? (s.jumps ? 0 : GLIDE) : null;
  let points: AutoPoint[] = [];
  // A line has room for so many points. A very long and busy one is drawn a little more coarsely.
  for (let near = NEAR; near < 1; near *= 2) {
    points = splice(l, from, to, (s.jumps ? steps(s.samples) : thin(s.samples, height, near)).map((x) => ({ id: freshId(), tick: x.tick, value: unit(x.value), curve })), glide, curve);
    if (points.length <= DAW_LIMITS.points) break;
  }
  if (points.length > DAW_LIMITS.points) return p;
  return withPoints(begun, l.id, points, true);
}

const withPoints = (p: Project, laneId: string, points: AutoPoint[], on?: boolean): Project => (points.length > DAW_LIMITS.points ? p : { ...p, automation: p.automation.map((l) => (l.id === laneId ? { ...l, on: on ?? l.on, points } : l)) });

// ---------- a stretch of a line ----------

/** A piece of a line, from its own start. Heights and not values, so that it fits any control. */
export interface Stretch { length: number; points: readonly { tick: number; height: number; curve: Curve }[] }

export function copyStretch(l: Pick<AutomationLane, 'points'>, from: number, to: number, height: (v: number) => number): Stretch | null {
  if (to <= from || !l.points.length) return null;
  const inside = lineIn(l, from, to + 1).filter((q) => q.tick <= to), last = inside[inside.length - 1];
  // The cut ends in a point of its own, which says where the line stood there.
  const points = last.tick < to ? [...inside, { ...last, tick: to, value: laneValue(l, to) }] : inside;
  return { length: to - from, points: points.map((q) => ({ tick: q.tick - from, height: height(q.value), curve: q.curve })) };
}

/** Put a copied piece on a line, in place of what is there. */
export function pasteStretch(p: Project, channel: string, target: string, at: number, s: Stretch, value: (height: number) => number): Project {
  const next = addLane(p, channel, target), l = laneOf(next, channel, target), from = Math.max(0, Math.round(at));
  if (!l) return p;
  return withPoints(next, l.id, splice(l, from, from + s.length, s.points.map((q) => ({ id: freshId(), tick: from + q.tick, value: unit(value(q.height)), curve: q.curve })), EASE_IN));
}

/** Take out what a line does in a stretch. It goes straight from where it was before to where it is after. */
export function clearStretch(p: Project, laneId: string, from: number, to: number): Project {
  const l = p.automation.find((x) => x.id === laneId);
  if (!l || to <= from || !l.points.some((q) => q.tick > from && q.tick < to)) return p;
  const end = (tick: number): AutoPoint => ({ id: freshId(), tick, value: laneValue(l, tick), curve: 'linear' });
  const before = from > 0 ? lineIn(l, 0, from).filter((q) => q.tick < from - 1 || l.points.some((x) => x.id === q.id)) : [];
  return withPoints(p, laneId, [...before, end(from), ...lineIn(l, to, Infinity)]);
}

/** Make the moves of the chosen points larger or smaller around their middle, as far as each has room. */
export function scalePoints(p: Project, laneId: string, ids: ReadonlySet<string>, by: number, height: (v: number) => number, value: (height: number) => number): Project {
  const l = p.automation.find((x) => x.id === laneId), chosen = l?.points.filter((q) => ids.has(q.id)).map((q) => height(q.value)) ?? [];
  if (chosen.length < 2 || by === 1) return p;
  const middle = (Math.min(...chosen) + Math.max(...chosen)) / 2;
  return withPoints(p, laneId, l!.points.map((q) => (ids.has(q.id) ? { ...q, value: unit(value(unit(middle + (height(q.value) - middle) * by))) } : q)));
}
