// The touch every player has, whatever the instrument: where the beat falls, how a bar is stressed, how a phrase
// rises and comes to rest, and the small differences that no hand can leave out. Nobody plays at random: most of
// it follows the music, and chance is the smallest part.
import { barTicks, groupStarts, PPQ, STEP_TICKS, type TimeSignature } from '../../music/timing';
import type { NotePlay, Part, PerformedNote } from './types';
import { EARLIEST } from './types';

export const playOf = (n: PerformedNote): NotePlay => (n.play ??= { shift: 0, rr: 0 });

const starts = new WeakMap<TimeSignature, number[]>();
/** The metre at a tick, and how far into its bar that is. */
export function barAt(part: Pick<Part, 'metres'>, tick: number): { ts: TimeSignature; at: number; bar: number } {
  let m = part.metres[0];
  for (const x of part.metres) { if (x.tick > tick) break; m = x; }
  const length = barTicks(m.ts), t = tick - m.tick;
  return { ts: m.ts, at: ((t % length) + length) % length, bar: m.bar + Math.floor(t / length) };
}
/** How strong a place in the bar is: 1 for the first beat, about 0.6 for other beats, 0.3 between them and 0 for what lies between those. */
export function weightAt(part: Pick<Part, 'metres'>, tick: number): number {
  const { ts, at } = barAt(part, tick);
  let beats = starts.get(ts);
  if (!beats) starts.set(ts, beats = groupStarts(ts));
  const near = (x: number) => Math.abs(at - x) < STEP_TICKS / 4;
  if (near(0) || near(barTicks(ts))) return 1;
  const i = beats.findIndex(near);
  // In four, the third beat leans more than the second and the fourth.
  if (i > 0) return ts.num === 4 && i === 2 ? 0.75 : 0.55;
  const half = at % (STEP_TICKS * 2);
  return half < STEP_TICKS / 4 || half > STEP_TICKS * 1.75 ? 0.3 : 0;
}

/** Notes that are struck together, in order of time. */
export function gather(notes: readonly PerformedNote[], within = 6): PerformedNote[][] {
  const out: PerformedNote[][] = [];
  for (const n of [...notes].sort((a, b) => a.tick - b.tick || a.pitch - b.pitch)) { const last = out.at(-1); if (last && n.tick - last[0].tick <= within) last.push(n); else out.push([n]); }
  return out;
}

/** Groups of `groups` that belong to one breath: a rest of more than about a beat ends one, and so does the end of a section. */
export function phrases(part: Pick<Part, 'segments'>, groups: readonly PerformedNote[][], rest: number): PerformedNote[][][] {
  const out: PerformedNote[][][] = [], borders = new Set(part.segments.map((s) => s.start));
  let end = -Infinity, seg = 0;
  for (const g of groups) {
    while (seg + 1 < part.segments.length && part.segments[seg + 1].start <= g[0].tick) seg++;
    const fresh = !out.length || g[0].tick - end > rest || borders.has(g[0].tick) || out.at(-1)!.length >= 48;
    if (fresh) out.push([g]); else out.at(-1)!.push(g);
    end = Math.max(...g.map((n) => n.tick + (n.held ?? n.dur)));
  }
  return out;
}

export interface Habits {
  /** Milliseconds that a hand strays from the beat, at 100%. */
  stray: number;
  /** Milliseconds between the first and last finger of a chord. */
  spread: number;
  /** dB-like share by which strong and weak places differ. */
  stress: number;
  /** Share by which a phrase rises and falls. */
  arch: number;
  /** Share of the length that differs from note to note. */
  lengths: number;
  /** Share of the loudness that differs from note to note. */
  uneven: number;
}
export const HABITS: Habits = { stray: 9, spread: 7, stress: 0.1, arch: 0.1, lengths: 0.06, uneven: 0.06 };

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Counts the notes of every key, for the choice among alike recordings. Call it last, when nothing is added or moved any more. */
export function countTakes(notes: readonly PerformedNote[]): void {
  const seen = new Map<string, number>();
  for (const n of [...notes].sort((a, b) => a.tick - b.tick || a.pitch - b.pitch)) {
    const p = playOf(n), key = `${n.pitch}|${p.noise ?? p.art ?? ''}|${p.stroke ?? ''}|${p.string ?? ''}`, k = seen.get(key) ?? 0;
    p.rr = k; seen.set(key, k + 1);
  }
}

/** What is written about a note goes before what anybody decides. */
export function heed(notes: readonly PerformedNote[]): void {
  for (const n of notes) { const t = n.touch, p = playOf(n); if (!t) continue; if (t.art) p.art = t.art; if (t.string !== undefined) p.string = t.string; if (t.stroke) p.stroke = t.stroke; }
}

/**
 * Timing, accents, phrasing, loudness and length for a part. Chords stay together: their notes share where the
 * chord falls. `move` is off for what times its own notes, such as a strum.
 */
export function humanise(part: Part, habits: Partial<Habits> = {}, options: { spread?: boolean } = {}): PerformedNote[] {
  const h = { ...HABITS, ...habits }, p = part.params, share = (id: string) => (p[id] ?? 100) / 100;
  const loose = 1.5 - (p.tight ?? 50) / 50 * 0.8, groups = gather(part.notes.filter((n) => n.vel > 0));
  for (const phrase of phrases(part, groups, PPQ * 1.1)) {
    const size = phrase.length, top = Math.max(...phrase.map((g) => Math.max(...g.map((n) => n.pitch)))), low = Math.min(...phrase.map((g) => Math.max(...g.map((n) => n.pitch))));
    phrase.forEach((g, i) => {
      const first = g[0], touch = part.touch(first), w = weightAt(part, first.tick), { at, bar } = barAt(part, first.tick);
      // A hand drifts slowly and trembles a little: neighbouring notes stray alike, and strong beats stray least.
      const drift = part.lean({ ...first, pitch: 0, drum: undefined, tick: first.tick - at }, `drift${bar % 4}`), own = part.lean(first, 'time');
      const stray = (0.45 * drift + 0.55 * own) * h.stray * share('timing') * loose * (1 - 0.35 * w) * touch;
      // Off-beats lean back in a groove.
      const groove = w === 0 || w === 0.3 ? 2.5 * share('groove') * touch : 0, late = swingMore(part, at) ;
      const x = size > 2 ? i / (size - 1) : 0.5, arch = size > 3 ? Math.sin(Math.PI * Math.min(1, 0.12 + x * 0.88)) - 0.55 : 0, height = top > low ? (Math.max(...g.map((n) => n.pitch)) - low) / (top - low) - 0.5 : 0;
      const shape = (arch * 1.1 + height * 0.6) * h.arch * share('phrase') * touch, stress = (w - 0.45) * h.stress * share('accent') * touch;
      g.forEach((n, k) => {
        const play = playOf(n), mine = part.touch(n);
        const spread = options.spread === false || g.length < 2 ? 0 : (k / (g.length - 1)) * h.spread * loose * mine + part.lean(n, 'finger') * 2 * mine;
        play.shift = clamp(play.shift + (stray + groove + spread + (p.push ?? 0)) / 1000 + late, -EARLIEST, 0.25);
        n.vel = clamp(n.vel * (1 + shape + stress + part.lean(n, 'loud') * h.uneven * share('velocity') * mine), 0.02, 1);
        const change = 1 + part.lean(n, 'length') * h.lengths * share('duration') * mine;
        // A pedal holds it, or the next note of the same key would be run into.
        if (n.held === undefined) n.dur = Math.max(20, n.dur * change);
      });
    });
  }
  return part.notes;
}
/** Seconds that the second sixteenth of each pair comes later than the song already has it. */
function swingMore(part: Part, at: number): number {
  const more = (part.params.swing ?? 0) / 100;
  if (!more) return 0;
  const x = (at % (STEP_TICKS * 2)) / STEP_TICKS;
  return x > 0.9 && x < 1.9 ? more * 0.66 * part.tempo.between(0, STEP_TICKS) : 0;
}
