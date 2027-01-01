// Note repeat: a pad that is held is struck again and again, in time with the steps of the pattern.
import type { Anchor } from '../../audio/engine';
import { patternTicks, stepTicks, swingOf } from '../../audio/patterns';
import type { Pattern, PatternBlock } from '../../state/daw';

/** Every `skip`th step, `per` times within it. */
export interface Repeat { skip: number; per: number }
export const REPEATS: { id: string; name: string; repeat: Repeat | null }[] = [
  { id: 'off', name: 'Off', repeat: null }, { id: '4', name: 'Every 4th step', repeat: { skip: 4, per: 1 } }, { id: '2', name: 'Every 2nd step', repeat: { skip: 2, per: 1 } }, { id: '1', name: 'Every step', repeat: { skip: 1, per: 1 } },
  { id: 'x2', name: 'Twice a step', repeat: { skip: 1, per: 2 } }, { id: 'x3', name: '3 times a step', repeat: { skip: 1, per: 3 } }, { id: 'x4', name: '4 times a step', repeat: { skip: 1, per: 4 } },
];
/** Ticks from one strike to the next. */
export const repeatTicks = (p: Pick<Pattern, 'grid'>, r: Repeat) => (stepTicks(p) * r.skip) / r.per;

export interface Strike { step: number; first: boolean; /** On the audio clock. */ time: number; dur: number }
/**
 * Strikes that are due after `from` and up to `to` on the audio clock, while the block sounds. `trail` tells
 * which place of the song is heard when: going round a loop begins a new piece of it.
 */
export function strikesBetween(trail: readonly Anchor[], from: number, to: number, block: PatternBlock, p: Pattern, r: Repeat, share = 1): Strike[] {
  const out: Strike[] = [], step = stepTicks(p), length = patternTicks(p), origin = block.start - (block.lead ?? 0);
  trail.forEach((a, i) => {
    const lo = Math.max(from, a.time), hi = Math.min(to, trail[i + 1]?.time ?? Infinity);
    if (hi <= lo) return;
    const time = (tick: number) => a.time + a.tempo.between(a.tick, tick), first = a.tempo.after(a.tick, lo - a.time) - origin, last = a.tempo.after(a.tick, hi - a.time) - origin;
    for (let n = Math.max(0, Math.floor(first / step) - 1); n * step <= last; n++) {
      const at = n % p.steps;
      if (at % r.skip) continue;
      const place = origin + n * step + swingOf(p, at, p.swing * share);
      for (let k = 0; k < r.per; k++) {
        const tick = place + (k * step) / r.per, t = time(tick);
        // The first piece takes in its very beginning, where a loop starts.
        if ((t > lo || (t >= lo - 1e-6 && lo === a.time)) && t <= hi - (hi === to ? 0 : 1e-6) && tick >= block.start && tick < block.start + block.length) out.push({ step: at, first: k === 0, time: t, dur: a.tempo.between(tick, tick + step / r.per) });
      }
    }
  });
  return length > 0 ? out : [];
}
