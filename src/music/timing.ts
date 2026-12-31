// Musical time. Everything note-level is stored in ticks so no edit is ever tied to a 16th grid.
// A "quarter" is always a quarter note, whatever the time signature's beat unit is.

export const PPQ = 480;
/** Ticks in a sixteenth note: one drum step. */
export const STEP_TICKS = PPQ / 4;

export interface TimeSignature {
  num: number;
  den: 2 | 4 | 8 | 16;
  /** Units in each felt beat of an x/8 or x/16 bar, such as [2, 2, 3]. Songs from before it was stored have none. */
  groups?: readonly number[];
}

export const COMMON_TIME: TimeSignature = { num: 4, den: 4 };
export const TIME_SIGNATURES: TimeSignature[] = [
  { num: 2, den: 4 }, { num: 3, den: 4 }, { num: 4, den: 4 }, { num: 5, den: 4 }, { num: 6, den: 4 }, { num: 2, den: 2 },
  { num: 3, den: 8 }, { num: 5, den: 8 }, { num: 6, den: 8 }, { num: 7, den: 8 }, { num: 9, den: 8 }, { num: 12, den: 8 },
];

export const tsLabel = (ts: TimeSignature) => `${ts.num}/${ts.den}`;

/** Units in each felt beat of an x/8 or x/16 bar when none are stored. */
export function usualGroups(num: number): number[] {
  if (num % 3 === 0) return Array<number>(num / 3).fill(3);
  if (num <= 2) return [num];
  if (num === 4 || num === 16) return Array<number>(num / 2).fill(2);
  if (num === 7) return [2, 2, 3];
  if (num === 10) return [3, 2, 3, 2];
  const twos = num % 3 === 1 ? 2 : 1;
  return [...Array<number>((num - twos * 2) / 3).fill(3), ...Array<number>(twos).fill(2)];
}
/** Written beats in each felt beat of the bar. Every beat is its own in x/2 and x/4. */
export const groupUnits = (ts: TimeSignature): readonly number[] => (ts.den < 8 ? Array<number>(ts.num).fill(1) : ts.groups ?? usualGroups(ts.num));
/** Lengths of the felt beats in one bar, in ticks. */
export const groupsOf = (ts: TimeSignature): number[] => groupUnits(ts).map((n) => n * beatTicks(ts));
/** Start of each felt beat within the bar. */
export function groupStarts(ts: TimeSignature): number[] {
  let at = 0;
  return groupsOf(ts).map((g) => { const s = at; at += g; return s; });
}
const GROUPINGS: Record<number, number[][]> = {
  5: [[3, 2], [2, 3]], 7: [[2, 2, 3], [2, 3, 2], [3, 2, 2]], 8: [[3, 3, 2], [3, 2, 3], [2, 3, 3], [2, 2, 2, 2]], 9: [[3, 3, 3], [2, 2, 2, 3]],
};
/** The ways a bar of this metre can be felt, the usual one first. A single one when there is nothing to choose. */
export const groupings = (ts: TimeSignature): readonly (readonly number[])[] => (ts.den < 8 ? [] : GROUPINGS[ts.num] ?? [usualGroups(ts.num)]);
/** The metre with its felt beats stored, as every metre is that is chosen by hand. */
export const chosenTs = (ts: TimeSignature): TimeSignature => (ts.den < 8 || ts.num < 4 || ts.groups ? ts : { ...ts, groups: usualGroups(ts.num) });
export const groupsLabel = (groups: readonly number[]) => groups.join('+');
/** "7/8 (2+3+2)" where the grouping is not the usual one, otherwise "7/8". */
export const tsFullLabel = (ts: TimeSignature) => (ts.den >= 8 && ts.groups && groupsLabel(ts.groups) !== groupsLabel(usualGroups(ts.num)) ? `${tsLabel(ts)} (${groupsLabel(ts.groups)})` : tsLabel(ts));
/** The same length of bar, felt in the same way. */
export const sameTs = (a: TimeSignature, b: TimeSignature) => a.num === b.num && a.den === b.den && (a.groups === b.groups || groupsLabel(groupUnits(a)) === groupsLabel(groupUnits(b)));

/** 6/8, 9/8 and 12/8 are felt in dotted quarters. */
export const isCompound = (ts: TimeSignature) => ts.den === 8 && ts.num > 3 && ts.num % 3 === 0 && (!ts.groups || ts.groups.every((n) => n === 3));

export const beatTicks = (ts: TimeSignature) => (PPQ * 4) / ts.den;
export const barTicks = (ts: TimeSignature) => ts.num * beatTicks(ts);
export const barQuarters = (ts: TimeSignature) => (ts.num * 4) / ts.den;
export const stepsPerBar = (ts: TimeSignature) => barTicks(ts) / STEP_TICKS;
/** Ticks between metronome clicks and transport lights. */
export const pulseTicks = (ts: TimeSignature) => (isCompound(ts) ? beatTicks(ts) * 3 : beatTicks(ts));
export const pulsesPerBar = (ts: TimeSignature) => barTicks(ts) / pulseTicks(ts);

export const ticksToSeconds = (ticks: number, bpm: number) => (ticks / PPQ) * (60 / bpm);
export const secondsToTicks = (s: number, bpm: number) => (s * bpm * PPQ) / 60;

/** Bar, beat and sixteenth, all counted from 1, as shown in the transport display. */
export function barBeat(tick: number, ts: TimeSignature) {
  const t = Math.max(0, Math.floor(tick));
  const inBar = t % barTicks(ts);
  return {
    bar: Math.floor(t / barTicks(ts)) + 1,
    beat: Math.floor(inBar / beatTicks(ts)) + 1,
    sixteenth: Math.floor((inBar % beatTicks(ts)) / STEP_TICKS) + 1,
  };
}

export const GRID_VALUES = [
  { value: '1/1', label: '1/1', ticks: PPQ * 4 },
  { value: '1/2', label: '1/2', ticks: PPQ * 2 },
  { value: '1/4', label: '1/4', ticks: PPQ },
  { value: '1/4T', label: '1/4 triplet', ticks: (PPQ * 2) / 3 },
  { value: '1/8', label: '1/8', ticks: PPQ / 2 },
  { value: '1/8T', label: '1/8 triplet', ticks: PPQ / 3 },
  { value: '1/16', label: '1/16', ticks: PPQ / 4 },
  { value: '1/16T', label: '1/16 triplet', ticks: PPQ / 6 },
  { value: '1/32', label: '1/32', ticks: PPQ / 8 },
] as const;
export type GridValue = (typeof GRID_VALUES)[number]['value'];
export const gridTicks = (g: GridValue): number => GRID_VALUES.find((x) => x.value === g)!.ticks;

export const snap = (tick: number, grid: number) => Math.round(tick / grid) * grid;
export const snapFloor = (tick: number, grid: number) => Math.floor(tick / grid) * grid;
