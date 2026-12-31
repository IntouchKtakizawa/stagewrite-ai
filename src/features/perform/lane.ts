// What the lane under the piano roll does to pedals and wheels, and which of them it shows.
import { useSyncExternalStore } from 'react';
import { BEND_MAX, BEND_RANGE, CLOSE, isDown, lineValue, restOf } from '../../audio/controls';
import type { Project } from '../../state/project';
import { CONTROL, type ControlPoint } from '../../state/schema';
import { paint, type Stretch } from './take';

export const LANES = [
  { control: CONTROL.sustain, label: 'Sustain pedal' }, { control: CONTROL.bend, label: 'Pitch bend' }, { control: CONTROL.modulation, label: 'Modulation' },
  { control: CONTROL.expression, label: 'Expression' }, { control: CONTROL.pressure, label: 'Pressure' },
];

interface LaneState { open: boolean; control: number }
const KEY = 'sw5:lane';
function saved(): LaneState {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return { open: x.open === true, control: LANES.find((l) => l.control === x.control)?.control ?? CONTROL.sustain };
  } catch { return { open: false, control: CONTROL.sustain }; }
}
let state = saved();
const listeners = new Set<() => void>();
export function setLane(s: Partial<LaneState>) {
  state = { ...state, ...s };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* not essential */ }
  listeners.forEach((l) => l());
}
export const useLane = (): LaneState => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);

export const valueAt = (points: readonly ControlPoint[], control: number, tick: number): number => lineValue({ control, points: points.filter((x) => x.control === control) }, tick);

/** Change one control between two places only: after that it stands where it stood before. */
export function between(points: readonly ControlPoint[], control: number, from: number, to: number, length: number, steps: readonly { tick: number; value: number }[]): ControlPoint[] {
  const a = Math.max(0, Math.round(from)), b = Math.min(length, Math.round(to));
  if (b <= a) return [...points];
  const back = b < length ? [{ control, from: b, to: b + 1, value: valueAt(points, control, b) }] : [], inside = steps.filter((s) => s.tick >= a && s.tick < b);
  return paint(points, [...inside.map((s, i): Stretch => ({ control, from: s.tick, to: inside[i + 1]?.tick ?? b, value: s.value })), ...back]);
}

/** Steps along a straight line, close enough together to sound like one. */
export function slope(from: { tick: number; value: number }, to: { tick: number; value: number }): { tick: number; value: number }[] {
  const [a, b] = from.tick <= to.tick ? [from, to] : [to, from], width = Math.round(b.tick) - Math.round(a.tick), n = Math.max(1, Math.floor(width / (CLOSE * 2)));
  return Array.from({ length: n + 1 }, (_, i) => ({ tick: Math.round(a.tick + (width * i) / n), value: a.value + ((b.value - a.value) * i) / n }));
}

/** A hand is not exact enough to find the middle of a pitch wheel, so it holds on to it a little. */
export const settle = (control: number, value: number): number => (control === CONTROL.sustain ? Number(isDown(value)) : control === CONTROL.bend && Math.abs(value - 0.5) < 0.04 ? 0.5 : Math.min(1, Math.max(0, value)));

export function valueText(control: number, value: number, range = BEND_RANGE): string {
  if (control === CONTROL.sustain) return isDown(value) ? 'Down' : 'Up';
  if (control !== CONTROL.bend) return `${Math.round(value * 100)}%`;
  const semis = (value - restOf(control)) * 2 * range;
  return Math.abs(semis) < 0.005 ? 'Centre' : `${semis > 0 ? '+' : '-'}${Math.abs(semis).toFixed(2)} semitones`;
}

export const setBendRange = (p: Project, trackId: string, semitones: number): Project => {
  const n = Math.min(BEND_MAX, Math.max(1, Math.round(semitones)));
  return { ...p, tracks: p.tracks.map((track) => {
    if (track.id !== trackId) return track;
    const { bend: _was, ...t } = track;
    return n === BEND_RANGE ? t : { ...t, bend: n };
  }) };
};
