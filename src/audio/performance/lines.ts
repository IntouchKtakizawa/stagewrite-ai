// What bowed and blown instruments have in common: reading a line for what touches and what stands alone, before
// any hand has loosened it, and joining or parting its notes afterwards. Also counting takes across strokes.
import { PPQ } from '../../music/timing';
import type { Articulation } from '../../state/performance';
import { gather, playOf } from './human';
import { EARLIEST, type NotePlay, type Part, type PerformedNote } from './types';

/** Notes that begin together, as they are written. */
export interface Step {
  notes: PerformedNote[];
  tick: number;
  /** Ticks that the longest of them is written to last, and the same in seconds. */
  dur: number; seconds: number;
  /** Top note, which the ear follows. */
  pitch: number;
  vel: number;
  /** It begins after a rest, or a section begins with it. */
  fresh: boolean;
  /** The one before it is held until it begins. */
  joined: boolean;
  /** It is louder than the one before, or marked as an accent by its strength. */
  accent: boolean;
  /** Share of the human touch, at most 1.5. */
  touch: number;
}

/** Seconds of silence that are heard as a rest. */
const REST = 0.22;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** What a vibrato control adds: nothing up to 100% where the players were recorded with theirs. */
export const addedVibrato = (part: Pick<Part, 'info'>, percent: number) => (part.info?.tags.includes('vibrato') ? Math.max(0, percent - 100) : percent);
export const has = (part: Pick<Part, 'info'>, art: Articulation) => !!part.info?.articulations.includes(art);
/** The first of these ways of playing that was recorded. */
export const firstOf = (part: Pick<Part, 'info'>, ...arts: Articulation[]) => arts.find((a) => has(part, a));
/** From the written value to the played one, by the human touch. At 0 nothing changes. */
export const toward = (from: number, to: number, touch: number) => from + (to - from) * Math.min(1, touch);
export const nudge = (n: PerformedNote, seconds: number) => { const p = playOf(n); p.shift = clamp(p.shift + seconds, -EARLIEST, 0.25); };
export const scale = (n: PerformedNote, by: number) => { n.vel = clamp(n.vel * by, 0.02, 1); };

/** Call it before `humanise`, which changes the lengths. */
export function readLine(part: Part): Step[] {
  const borders = new Set(part.segments.map((s) => s.start)), out: Step[] = [];
  for (const notes of gather(part.notes.filter((n) => n.vel > 0))) {
    const tick = notes[0].tick, dur = Math.max(...notes.map((n) => n.held ?? n.dur)), vel = Math.max(...notes.map((n) => n.vel)), last = out.at(-1);
    const gap = last ? tick - last.tick - last.dur : Infinity, quiet = gap > 0 && last ? part.tempo.between(last.tick + last.dur, tick) : 0;
    out.push({
      notes, tick, dur, vel, pitch: notes.at(-1)!.pitch, seconds: part.tempo.between(tick, tick + dur), touch: Math.min(1.5, part.touch(notes[0])),
      fresh: !last || quiet > REST || borders.has(tick), accent: vel >= 0.8 && (!last || vel >= last.vel + 0.1),
      // What goes on far into the next note is another voice and not the same line.
      joined: !!last && quiet < 0.03 && gap > -Math.max(30, Math.min(PPQ / 2, last.dur * 0.5)),
    });
  }
  return out;
}
/** One note follows one other, and it is another key: only then can it be played without a new stroke. */
export const moves = (a: Step | undefined, b: Step): a is Step => !!a && b.joined && !b.fresh && a.notes.length === 1 && b.notes.length === 1 && a.pitch !== b.pitch;

/** Hold a step into the next one, or let go of it before. `seconds` is the silence between them, and negative when they overlap. */
export function partFrom(part: Part, a: Step, b: Step, seconds: number): void {
  for (const n of a.notes) {
    // A pedal is not the hand's to lift.
    if (n.held !== undefined) continue;
    const ends = part.tempo.between(n.tick, b.tick) + playOf(b.notes[0]).shift - playOf(n).shift - seconds, ticks = Math.max(20, part.tempo.after(n.tick, Math.max(0.03, ends)) - n.tick);
    if (seconds < 0 || ticks < n.dur) n.dur = toward(n.dur, ticks, a.touch);
  }
}
export const lengthOf = (part: Part, n: PerformedNote) => part.tempo.between(n.tick, n.tick + n.dur);

/** Strength of a swell or vibrato that grows with the length of a note: none below `from` seconds, all of it at `to`. */
export const grows = (seconds: number, from: number, to: number) => clamp((seconds - from) / (to - from), 0, 1);
export const shake = (n: PerformedNote, cents: number, hz: number, delay: number) => { if (cents > 0.5) playOf(n).vibrato = { cents, hz, delay }; };
export const swellOf = (points: readonly (readonly [number, number])[]): NotePlay['swell'] => points.map(([x, g]) => [x, clamp(g, 0.1, 1.6)] as const);

/**
 * Counts takes as `countTakes` does, but across strokes and by the way of playing that is really heard. A set that
 * was not recorded for both hands or bows would otherwise play each take twice in a row.
 */
export function countAcross(part: Part, notes: readonly PerformedNote[]): void {
  const seen = new Map<string, number>();
  for (const n of [...notes].sort((a, b) => a.tick - b.tick || a.pitch - b.pitch || (a.play?.shift ?? 0) - (b.play?.shift ?? 0))) {
    const p = playOf(n), key = `${n.drum && !part.info ? n.drum : n.pitch}|${p.noise ?? (p.art && p.art !== 'sustain' && has(part, p.art) ? p.art : '')}|${p.string ?? ''}`, k = seen.get(key) ?? 0;
    p.rr = k; seen.set(key, k + 1);
  }
}
