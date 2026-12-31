// How a bar is felt: its groups of beats, and how strong each moment is.
import { barTicks, groupsOf, groupStarts, type TimeSignature } from '../timing';

export { groupsOf, groupStarts };

/** The felt beat where the bar divides in two, or null when it is a single beat. */
export function middleOf(ts: TimeSignature): number | null {
  const starts = groupStarts(ts);
  if (starts.length < 2) return null;
  const half = barTicks(ts) / 2;
  // An uneven bar puts its longer part first: 3/4 divides 2+1.
  return starts.find((s) => s >= half) ?? starts[starts.length - 1];
}

/** 3: first beat of the bar, 2: the middle of an even bar, 1: any other felt beat, 0: between beats. */
export function strength(tick: number, ts: TimeSignature): 0 | 1 | 2 | 3 {
  const bar = barTicks(ts);
  const t = ((tick % bar) + bar) % bar;
  if (t === 0) return 3;
  if (t * 2 === bar && middleOf(ts) === t && groupsOf(ts).length >= 4) return 2;
  return groupStarts(ts).includes(t) ? 1 : 0;
}

export const floorBar = (tick: number, ts: TimeSignature) => Math.floor(tick / barTicks(ts)) * barTicks(ts);
export const ceilBar = (tick: number, ts: TimeSignature) => Math.ceil(tick / barTicks(ts)) * barTicks(ts);
