// Musical time. Everything note-level is stored in ticks so no edit is ever tied to a 16th grid.
// A "quarter" is always a quarter note, whatever the time signature's beat unit is.

export const PPQ = 480;
/** Ticks in a sixteenth note: one drum step. */
export const STEP_TICKS = PPQ / 4;

export interface TimeSignature { num: number; den: 2 | 4 | 8 | 16 }

export const COMMON_TIME: TimeSignature = { num: 4, den: 4 };
export const TIME_SIGNATURES: TimeSignature[] = [
  { num: 2, den: 4 }, { num: 3, den: 4 }, { num: 4, den: 4 }, { num: 5, den: 4 }, { num: 6, den: 4 }, { num: 2, den: 2 },
  { num: 3, den: 8 }, { num: 5, den: 8 }, { num: 6, den: 8 }, { num: 7, den: 8 }, { num: 9, den: 8 }, { num: 12, den: 8 },
];

export const tsLabel = (ts: TimeSignature) => `${ts.num}/${ts.den}`;
export const sameTs = (a: TimeSignature, b: TimeSignature) => a.num === b.num && a.den === b.den;

/** 6/8, 9/8 and 12/8 are felt in dotted quarters. */
export const isCompound = (ts: TimeSignature) => ts.den === 8 && ts.num > 3 && ts.num % 3 === 0;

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
