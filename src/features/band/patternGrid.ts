// How the steps of a pattern lie in the bars it is played in.
import { stepTicks } from '../../audio/patterns';
import { barTicks, groupStarts, type TimeSignature } from '../../music/timing';
import { DAW_LIMITS, type Pattern } from '../../state/daw';

export const GRID_NAMES: { ticks: number; name: string }[] = [
  { ticks: 480, name: '1/4' }, { ticks: 320, name: '1/4 triplets' }, { ticks: 240, name: '1/8' }, { ticks: 160, name: '1/8 triplets' }, { ticks: 120, name: '1/16' }, { ticks: 80, name: '1/16 triplets' }, { ticks: 60, name: '1/32' }, { ticks: 40, name: '1/32 triplets' },
];

export interface BeatMark { /** Step it begins at. */ at: number; label: string }
/** For every step the number of the beat it is in, counted through all bars, and where beats begin. Beats are the groups of the metre: 2 of 6/8, and 2 + 2 + 3 of 7/8. */
export function beatsOf(p: Pick<Pattern, 'steps' | 'grid'>, ts: TimeSignature): { of: number[]; marks: BeatMark[] } {
  const starts = groupStarts(ts), bar = barTicks(ts), step = stepTicks(p), of: number[] = [], marks: BeatMark[] = [], long = p.steps * step > bar;
  for (let at = 0; at < p.steps; at++) {
    const tick = at * step, n = Math.floor(tick / bar), beat = starts.findLastIndex((s) => s <= tick - n * bar), all = n * starts.length + beat;
    if (all !== of.at(-1)) marks.push({ at, label: long ? `${n + 1}.${beat + 1}` : String(beat + 1) });
    of.push(all);
  }
  return { of, marks };
}

/** Lengths of whole bars that a pattern with these steps can have. */
export const barChoices = (p: Pick<Pattern, 'grid'>, ts: TimeSignature) => [1, 2, 4].map((bars) => ({ bars, steps: (bars * barTicks(ts)) / stepTicks(p) })).filter((x) => Number.isInteger(x.steps) && x.steps <= DAW_LIMITS.steps);

/** One bar of a metre, in sixteenths where they fit into it. */
export function oneBar(ts: TimeSignature): Pick<Pattern, 'steps' | 'grid'> {
  const bar = barTicks(ts), grid = [120, 60, 240, 480].find((g) => bar % g === 0 && bar / g <= DAW_LIMITS.steps) ?? 120;
  return { steps: Math.min(DAW_LIMITS.steps, Math.round(bar / grid)), ...(grid === 120 ? {} : { grid }) };
}
