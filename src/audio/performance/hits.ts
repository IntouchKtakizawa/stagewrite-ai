// What everything that is struck has in common: which drum a note is, rolls, and where in the bar a stroke falls.
import { isCompound, PPQ, STEP_TICKS } from '../../music/timing';
import { barAt } from './human';
import { scale } from './lines';
import type { Part, PerformedNote } from './types';

export type Kind = 'kick' | 'snare' | 'hat' | 'foot' | 'open' | 'ride' | 'tom' | 'crash' | 'other';
const GM: Readonly<Record<number, Kind>> = {
  35: 'kick', 36: 'kick', 37: 'snare', 38: 'snare', 39: 'snare', 40: 'snare', 42: 'hat', 44: 'foot', 46: 'open',
  41: 'tom', 43: 'tom', 45: 'tom', 47: 'tom', 48: 'tom', 50: 'tom', 51: 'ride', 53: 'ride', 59: 'ride', 49: 'crash', 52: 'crash', 55: 'crash', 57: 'crash',
};
/** The band says which drum it means. A track says it by its key, as General MIDI has them. */
export const kindOf = (n: PerformedNote): Kind => n.drum ?? GM[n.pitch] ?? 'other';
/** Played with a stick, and not with a foot. */
export const byStick = (k: Kind) => k !== 'kick' && k !== 'foot';
export const isCymbal = (k: Kind) => k === 'hat' || k === 'open' || k === 'ride' || k === 'crash';

/** How finely the place of a note divides the beat: 0 on a beat, 1 between two, 2 for anything finer. Swung notes lie up to two thirds of a step later. */
export function depthAt(part: Pick<Part, 'metres'>, tick: number): 0 | 1 | 2 {
  const { ts, at } = barAt(part, tick), beat = isCompound(ts) ? PPQ * 1.5 : PPQ, x = at % beat, near = STEP_TICKS / 8;
  if (x < near || x > beat - near) return 0;
  const half = x % (PPQ / 2);
  return half < near || half > PPQ / 2 - near ? 1 : 2;
}

/** Seconds between strokes below which a hand does not play single notes any more. */
const ROLL = 0.11;
/**
 * Strokes of one key that follow each other as a roll, each list in order of time. Plain sixteenths are never one,
 * however fast the song, and what goes on for more than two beats is a pattern.
 */
export function rolls(part: Part, notes: readonly PerformedNote[]): PerformedNote[][] {
  const open = new Map<number | string, PerformedNote[]>(), out: PerformedNote[][] = [];
  const close = (l: PerformedNote[] | undefined) => { if (l && l.length > 2 && l.at(-1)!.tick - l[0].tick <= PPQ * 2) out.push(l); };
  for (const n of notes) {
    const key = n.drum ?? n.pitch, run = open.get(key), last = run?.at(-1);
    if (run && last!.tick === n.tick) continue;
    if (run && n.tick - last!.tick < STEP_TICKS * 0.9 && part.tempo.between(last!.tick, n.tick) < ROLL) { run.push(n); continue; }
    close(run);
    open.set(key, [n]);
  }
  for (const l of open.values()) close(l);
  return out;
}
/** Rolls that rise for a positive amount and fall for a negative one, at most 1. The loudest stroke stays as it is written. */
export function shapeRolls(part: Part, runs: readonly PerformedNote[][], amount: number): void {
  if (!amount) return;
  for (const run of runs) run.forEach((n, i) => { const x = i / (run.length - 1); scale(n, 1 - 0.65 * Math.abs(amount) * (amount > 0 ? 1 - x : x) * Math.min(1, part.touch(n))); });
}
