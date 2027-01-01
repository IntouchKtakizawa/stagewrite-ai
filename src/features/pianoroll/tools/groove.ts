// The feel of a part: how early or late, and how loud, it plays each step of a bar. Taken from one part and given to
// another. It is kept as plain numbers, so it does not need the part it came from.
import { clampVel, sortNotes, type NoteEvent } from '../../../music/notes';

export interface GrooveStep { /** Ticks after the line of the grid. */ shift: number; vel: number }
export interface Groove { id: string; name: string; /** Ticks of one step. */ step: number; /** Steps of one bar. Null where the part it came from played nothing. */ steps: (GrooveStep | null)[] }
export interface Hit { tick: number; /** 1..127 */ vel: number }

export const MAX_GROOVES = 24;

/** Read the feel of a part. Several bars become one, by the average of what they play on each step. */
export function takeGroove(hits: readonly Hit[], step: number, bar: number): (GrooveStep | null)[] {
  const count = Math.max(1, Math.ceil(bar / step - 1e-6)), sums = Array.from({ length: count }, () => ({ shift: 0, vel: 0, n: 0 }));
  for (const h of hits) {
    const t = ((h.tick % bar) + bar) % bar;
    let k = Math.round(t / step), shift = t - k * step;
    // Just before the bar line, it is an early first step of the next bar.
    if (k >= count || bar - t < Math.abs(shift)) { k = 0; shift = t - bar; }
    const s = sums[k];
    s.shift += shift; s.vel += h.vel; s.n++;
  }
  return sums.map((s) => (s.n ? { shift: Math.round(s.shift / s.n), vel: clampVel(s.vel / s.n) } : null));
}

export interface GrooveOptions { /** Length of a bar here. */ bar: number; /** 0..1 */ strength: number; /** 0..1: how far velocities go towards those of the groove. */ velocity: number; /** Notes that start before this stay before it. */ limit: number }

export function applyGroove(notes: NoteEvent[], ids: ReadonlySet<string>, g: Pick<Groove, 'step' | 'steps'>, { bar, strength, velocity, limit }: GrooveOptions): NoteEvent[] {
  const inBar = Math.max(1, Math.ceil(bar / g.step - 1e-6));
  return sortNotes(notes.map((n) => {
    if (!ids.has(n.id)) return n;
    const from = Math.floor(n.start / bar) * bar, k0 = Math.round((n.start - from) / g.step);
    let line = n.start, dist = Infinity, step: GrooveStep | null = null;
    // Steps that lean can lie nearer than the one the grid would choose.
    for (const k of [k0 - 1, k0, k0 + 1]) {
      const over = Math.floor(k / inBar), i = k - over * inBar, s = g.steps[i % g.steps.length], t = from + over * bar + i * g.step + (s?.shift ?? 0);
      if (Math.abs(t - n.start) < dist) { line = t; dist = Math.abs(t - n.start); step = s; }
    }
    const start = Math.max(0, Math.round(n.start + (line - n.start) * strength));
    return { ...n, start: n.start < limit ? Math.min(limit - 1, start) : start, vel: step ? clampVel(n.vel + (step.vel - n.vel) * velocity) : n.vel };
  }));
}

export function parseGrooves(x: unknown): Groove[] {
  if (!Array.isArray(x)) return [];
  const number = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && v >= lo && v <= hi ? v : null);
  return x.slice(0, MAX_GROOVES).flatMap((g: Partial<Groove> | null): Groove[] => {
    const step = number(g?.step, 30, 1920);
    if (!g || typeof g.id !== 'string' || typeof g.name !== 'string' || step === null || !Array.isArray(g.steps) || !g.steps.length || g.steps.length > 256) return [];
    return [{ id: g.id, name: g.name.slice(0, 60), step, steps: g.steps.map((s) => { const shift = number(s?.shift, -step, step), vel = number(s?.vel, 1, 127); return shift === null || vel === null ? null : { shift, vel }; }) }];
  });
}
