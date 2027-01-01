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

/** The first felt beat after a tick. */
function beatAfter(part: Pick<Part, 'metres'>, tick: number): number {
  const { ts, at } = barAt(part, tick);
  let beats = starts.get(ts);
  if (!beats) starts.set(ts, beats = groupStarts(ts));
  return tick - at + (beats.find((b) => b > at + STEP_TICKS / 4) ?? barTicks(ts));
}

/** Notes that are struck together, in order of time. */
export function gather(notes: readonly PerformedNote[], within = 6): PerformedNote[][] {
  const out: PerformedNote[][] = [];
  for (const n of [...notes].sort((a, b) => a.tick - b.tick || a.pitch - b.pitch)) { const last = out.at(-1); if (last && n.tick - last[0].tick <= within) last.push(n); else out.push([n]); }
  return out;
}

/**
 * Groups of `groups` that belong to one breath: a rest of more than about a beat ends one, and so does the end of a
 * section. Music without rests is heard in spans of four bars.
 */
export function phrases(part: Pick<Part, 'segments'> & Partial<Pick<Part, 'metres'>>, groups: readonly PerformedNote[][], rest: number): PerformedNote[][][] {
  const out: PerformedNote[][][] = [], borders = new Set(part.segments.map((s) => s.start));
  let end = -Infinity, seg = 0, since = 0;
  for (const g of groups) {
    while (seg + 1 < part.segments.length && part.segments[seg + 1].start <= g[0].tick) seg++;
    const bar = part.metres ? barAt({ metres: part.metres }, g[0].tick).bar : 0;
    const fresh = !out.length || g[0].tick - end > rest || borders.has(g[0].tick) || bar - since >= 4 || (!part.metres && out.at(-1)!.length >= 48);
    if (fresh) since = bar;
    if (fresh) out.push([g]); else out.at(-1)!.push(g);
    end = Math.max(...g.map((n) => n.tick + (n.held ?? n.dur)));
  }
  return out;
}

export interface Habits {
  /** Milliseconds that a hand strays from the beat, at 100%: two notes of three fall within it. Strong beats and fast notes stray less. */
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
export const HABITS: Habits = { stray: 9, spread: 7, stress: 0.12, arch: 0.15, lengths: 0.08, uneven: 0.07 };

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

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

/** Bell curves with a spread of a half, drawn one after the other from a single chance. Asking for each by name costs as much as all the rest of a note. */
export function bells(chance: number): () => number {
  let a = (chance * 4294967296) >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => next() + next() + next() - 1.5;
}

/** A line that moves slowly between -1 and 1: each `every` ticks of the bar it has a new aim, and it never jumps. */
function wander(part: Part, like: PerformedNote, from: number, at: number, every: number, length: number, known: Map<number, number>, what: string): number {
  const k = Math.floor(at / every), x = (at - k * every) / Math.min(every, length - k * every), ease = x * x * (3 - 2 * x);
  const aim = (tick: number) => { let v = known.get(tick); if (v === undefined) known.set(tick, v = part.lean({ ...like, pitch: 0, drum: undefined, tick }, what)); return v; };
  return aim(from + k * every) * (1 - ease) + aim(from + Math.min(length, (k + 1) * every)) * ease;
}

/**
 * Timing, accents, phrasing, loudness and length for a part. Chords stay together: their notes share where the
 * chord falls. `spread` is off for what times the notes of its own chords, such as a strum.
 */
export function humanise(part: Part, habits: Partial<Habits> = {}, options: { spread?: boolean } = {}): PerformedNote[] {
  const h = { ...HABITS, ...habits }, p = part.params, share = (id: string) => (p[id] ?? 100) / 100;
  // 1.6 with no care for the beat, 1 for a good player, 0.4 for one who is glued to it.
  const loose = 1.6 - (p.tight ?? 50) / 100 * 1.2, groups = gather(part.notes.filter((n) => n.vel > 0));
  const bars = new Map<number, number>(), beats = new Map<number, number>(), again = new Map<number, number>(), room = new Map<PerformedNote, number>();
  for (let i = groups.length - 1; i >= 0; i--) for (const n of groups[i]) { const next = again.get(n.pitch); if (next !== undefined) room.set(n, next - n.tick); again.set(n.pitch, n.tick); }
  let before = -Infinity, j = 0;
  for (const phrase of phrases(part, groups, PPQ * 1.1)) {
    const size = phrase.length, tops = phrase.map((g) => Math.max(...g.map((n) => n.pitch))), top = Math.max(...tops), low = Math.min(...tops);
    phrase.forEach((g, i) => {
      const first = g[0], touch = part.touch(first), next = groups[++j]?.[0].tick ?? Infinity;
      const gap = before === -Infinity ? 1 : part.tempo.between(before, first.tick);
      before = first.tick;
      // As written, to the tick.
      if (!(touch > 0) && !g.some((n) => part.touch(n) > 0)) { for (const n of g) playOf(n); return; }
      const w = weightAt(part, first.tick), { ts, at } = barAt(part, first.tick), from = first.tick - at, length = barTicks(ts);
      // A hand drifts slowly and trembles a little: neighbouring notes stray alike, and strong beats stray least. Lean has a spread of a half.
      const drift = 0.6 * wander(part, first, from, at, length, length, bars, 'drift') + 0.4 * wander(part, first, from, at, PPQ, length, beats, 'sway');
      const own = part.lean(first, 'time') * Math.min(1, 0.45 + gap * 2.5);
      const stray = 2 * (drift + 0.7 * own) * h.stray * share('timing') * loose * (1 - 0.35 * w) * touch;
      // Off-beats lean back in a groove.
      const groove = w < 0.5 ? 4 * share('groove') * touch : 0, on = touch > 0 ? 1 : 0, late = on * swingMore(part, first.tick, at);
      const x = size > 2 ? i / (size - 1) : 0.5, arch = size > 3 ? Math.sin(Math.PI * Math.min(1, 0.12 + x * 0.88)) - 0.55 : 0, height = top > low ? (tops[i] - low) / (top - low) - 0.5 : 0;
      // A note off the beat that is held over the next one takes the accent of that beat.
      const beat = w < 0.5 ? beatAfter(part, first.tick) : 0, held = beat > 0 && next > beat && g.some((n) => n.tick + (n.held ?? n.dur) > beat);
      const shape = (arch * 1.1 + height * 0.6) * h.arch * share('phrase') * touch, stress = ((held ? Math.max(0.75, w) : w) - 0.45) * h.stress * share('accent') * touch;
      g.forEach((n, k) => {
        const play = playOf(n), mine = part.touch(n);
        if (!(mine > 0)) return;
        const lean = bells(part.chance(n, 'hand')), finger = lean(), loud = lean(), long = lean();
        const spread = options.spread === false || g.length < 2 ? 0 : (k / (g.length - 1)) * h.spread * loose * mine + finger * 2 * mine;
        play.shift = clamp(play.shift + (stray + groove + spread + on * (p.push ?? 0)) / 1000 + late, -EARLIEST, 0.25);
        n.vel = clamp(n.vel * (1 + shape + stress + loud * h.uneven * share('velocity') * mine), 0.02, 1);
        const change = 1 + long * h.lengths * share('duration') * mine;
        // A pedal holds it, or the next note of the same key would be run into.
        if (n.held === undefined && change !== 1) n.dur = Math.min(Math.max(20, n.dur * change), Math.max(n.dur, room.get(n) ?? Infinity));
      });
    });
  }
  return part.notes;
}
/** Seconds that the second sixteenth of each pair comes later than the song already has it. Never so late that it runs into the next eighth. */
function swingMore(part: Part, tick: number, at: number): number {
  const more = (part.params.swing ?? 0) / 100;
  if (!more) return 0;
  const x = (at % (STEP_TICKS * 2)) / STEP_TICKS;
  return x > 0.9 && x < 1.9 ? part.tempo.spt(tick) * STEP_TICKS * Math.max(0, Math.min(more * 0.66, 1.8 - x)) : 0;
}
