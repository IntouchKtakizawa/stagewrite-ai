// Two hands on a row of keys, strings or bars: which of them takes which note, and what the harmony asks of them.
import type { Chord } from '../../music/theory';
import { weightAt } from './human';
import { EARLIEST, type Part, type PerformedNote } from './types';

export type Hand = 'left' | 'right';
/** Semitones between thumb and little finger that a large hand still strikes at once: a tenth. */
export const REACH = 16;
const HOME = { left: 46, right: 69 };

/** What it costs a hand that lies at `at` to take the notes from `a` to `b` of a chord in order of pitch. */
function strain(g: readonly PerformedNote[], a: number, b: number, at: number): number {
  if (b <= a) return 0;
  const low = g[a].pitch, high = g[b - 1].pitch, span = high - low, count = b - a;
  return Math.abs((low + high) / 2 - at) * 0.25 + Math.max(0, span - 9) * 0.6 + Math.max(0, span - REACH) * 6 + Math.max(0, count - 4) * 3 + Math.max(0, count - 5) * 20;
}
/**
 * Which hand plays each note. A chord is divided where both hands lie well, and a hand stays near the place where it
 * has been. Every section starts afresh, so a change in one does not move the hands in another.
 */
export function handsOf(part: Pick<Part, 'segments'>, groups: readonly PerformedNote[][]): Map<PerformedNote, Hand> {
  const out = new Map<PerformedNote, Hand>();
  let left = HOME.left, right = HOME.right, seg = 0;
  for (const g of groups) {
    while (seg + 1 < part.segments.length && part.segments[seg + 1].start <= g[0].tick) { seg++; left = HOME.left; right = HOME.right; }
    let best = 0, least = Infinity;
    for (let k = 0; k <= g.length; k++) {
      // Where there is a gap between the notes, that is where the hands part.
      const gap = k > 0 && k < g.length ? g[k].pitch - g[k - 1].pitch : 0, cost = strain(g, 0, k, left) + strain(g, k, g.length, right) - Math.min(12, gap) * 0.35;
      if (cost < least - 1e-9) { least = cost; best = k; }
    }
    g.forEach((n, i) => out.set(n, i < best ? 'left' : 'right'));
    // It follows what it plays, and is drawn back to its own side.
    const mid = (a: number, b: number) => (g[a].pitch + g[b - 1].pitch) / 2;
    left = Math.min(62, best > 0 ? left * 0.4 + mid(0, best) * 0.5 + HOME.left * 0.1 : left * 0.95 + HOME.left * 0.05);
    right = Math.max(54, best < g.length ? right * 0.4 + mid(best, g.length) * 0.5 + HOME.right * 0.1 : right * 0.95 + HOME.right * 0.05);
  }
  return out;
}

const sameChord = (a: Chord, b: Chord) => a.root === b.root && a.quality === b.quality && a.bass === b.bass;
/** Ticks at which the harmony changes, and every section begins. */
export function harmony(part: Pick<Part, 'chords' | 'segments'>): number[] {
  const at = new Set(part.segments.map((s) => s.start));
  part.chords.forEach((c, i) => { const was = part.chords[i - 1]; if (!was || was.start + was.length !== c.start || !sameChord(was.chord, c.chord)) at.add(c.start); });
  return [...at].sort((a, b) => a - b);
}

/** The next time each note's own key is struck, in ticks from its start. */
export function untilAgain(groups: readonly PerformedNote[][]): Map<PerformedNote, number> {
  const next = new Map<number, number>(), out = new Map<PerformedNote, number>();
  for (let i = groups.length - 1; i >= 0; i--) for (const n of groups[i]) { const t = next.get(n.pitch); if (t !== undefined && t > n.tick) out.set(n, t - n.tick); next.set(n.pitch, n.tick); }
  return out;
}

/** Sections in which the song has a sustain pedal of its own. */
export function pedalWritten(part: Pick<Part, 'segments' | 'pedalled'>, notes: readonly PerformedNote[]): (tick: number) => boolean {
  const own = new Set<number>(part.segments.flatMap((s, i) => (part.pedalled.has(s.sectionId) ? [i] : [])));
  const at = (tick: number) => { let lo = 0, hi = part.segments.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (part.segments[mid].start <= tick) lo = mid; else hi = mid - 1; } return lo; };
  for (const n of notes) if (n.held !== undefined) own.add(at(n.tick));
  return own.size ? (tick) => own.has(at(tick)) : () => false;
}

/**
 * Strike notes one after the other from the lowest to the highest. `step` is in seconds. The last of them never comes
 * later than `most` after the first, and the first comes a little before the beat.
 */
export function roll(notes: readonly PerformedNote[], step: number, most: number): void {
  const each = Math.min(step, most / Math.max(1, notes.length - 1)), early = Math.min(0.03, each * (notes.length - 1) * 0.35);
  notes.forEach((n, k) => { n.play!.shift = Math.max(-EARLIEST, n.play!.shift - early + k * each); });
}

/** Seconds from each group to the next one. */
export const gapsOf = (part: Pick<Part, 'tempo'>, groups: readonly PerformedNote[][]): number[] =>
  groups.map((g, i) => (groups[i + 1] ? part.tempo.between(g[0].tick, groups[i + 1][0].tick) : 4));

/** Strings and bars that nobody damps: each rings for a share of `seconds` more, until it is struck again or the harmony changes. */
export function ringOn(part: Part, groups: readonly PerformedNote[][], share: number, seconds: number, damped: (n: PerformedNote) => boolean): void {
  if (share <= 0) return;
  const again = untilAgain(groups), changes = harmony(part), own = pedalWritten(part, part.notes);
  const last = part.segments.at(-1), end = last ? last.start + last.length : Infinity;
  let c = 0;
  for (const g of groups) {
    while (c < changes.length && changes[c] <= g[0].tick + 30) c++;
    for (const n of g) {
      if (!(part.touch(n) > 0) || n.held !== undefined || own(n.tick)) continue;
      const on = part.tempo.after(n.tick + n.dur, seconds * share) - n.tick, till = Math.min(on, again.get(n) ?? Infinity, damped(n) ? (changes[c] ?? end) - n.tick : Infinity, Math.max(end - n.tick, n.dur));
      if (till > n.dur + 1) { n.held = n.dur; n.dur = till; }
    }
  }
}

/** Notes that rub against each other when both of them sound: a step or a half step apart, where it is heard as mud. */
export const rubs = (a: number, b: number) => a !== b && Math.abs(a - b) <= 2 && Math.min(a, b) < 79;
export const onBeat = (part: Pick<Part, 'metres'>, tick: number) => weightAt(part, tick) >= 0.5;
