// Several gains that move as one control, for what every effect and channel has: how much of an effect is
// heard, whether it is on, and whether a channel is muted.
import type { Driven } from '../plugins/drive';

/** Seconds in which a switch has gone two thirds of the way: heard as at once, and without a click. */
const EASE = 0.003;

/**
 * One control for several gains, each with its own share of the value. They move in straight lines, or, for
 * a control that is only on or off (`eased`), a little rounded at every step.
 */
export function gang(ctx: BaseAudioContext, parts: readonly (readonly [AudioParam, (v: number) => number])[], eased = false): Driven {
  const [[first, share]] = parts, turned = share(0) > share(1);
  const go = (v: number, t: number) => {
    // Before the clock runs nothing is heard yet, so the song begins as it is meant to and not with a fade.
    for (const [p, of] of parts) if (eased && (ctx.currentTime > 0 || t > 0)) p.setTargetAtTime(of(v), t, EASE); else p.setValueAtTime(of(v), t);
  };
  return {
    get value() { return turned ? 1 - first.value : first.value; },
    set value(v) { for (const [p, of] of parts) p.value = of(v); },
    minValue: 0, maxValue: 1,
    setValueAtTime: go,
    linearRampToValueAtTime(v, t) { if (eased) go(v, t); else for (const [p, of] of parts) p.linearRampToValueAtTime(of(v), t); },
    cancelScheduledValues(t) { for (const [p] of parts) p.cancelScheduledValues(t); },
  };
}
export const asIs = (v: number) => v;
export const rest = (v: number) => 1 - v;
