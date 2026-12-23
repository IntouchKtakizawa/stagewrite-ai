// How a bar is felt: its groups of beats, and how strong each moment is.
import { barTicks, beatTicks, isCompound, type TimeSignature } from '../timing';

/** Lengths of the felt beats in one bar, in ticks. 7/8 is 2+2+3 and 5/8 is 2+3. */
export function groupsOf(ts: TimeSignature): number[] {
  const u = beatTicks(ts);
  if (isCompound(ts)) return Array.from({ length: ts.num / 3 }, () => u * 3);
  if (ts.den <= 4) return Array.from({ length: ts.num }, () => u);
  const size = ts.den === 8 ? 2 : 4;
  if (ts.num <= size + 1) return ts.den === 16 && ts.num === 5 ? [u * 3, u * 2] : [u * ts.num];
  const out = Array.from({ length: Math.floor(ts.num / size) }, () => u * size);
  const left = ts.num % size;
  if (left === 1) { if (size === 2) out[out.length - 1] += u; else out.splice(-1, 1, u * 3, u * 2); }
  else if (left) out.push(u * left);
  return out;
}

/** Start of each felt beat within the bar. */
export function groupStarts(ts: TimeSignature): number[] {
  let at = 0;
  return groupsOf(ts).map((g) => { const s = at; at += g; return s; });
}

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
