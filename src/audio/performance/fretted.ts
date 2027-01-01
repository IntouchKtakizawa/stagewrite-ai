// Hands on strings with frets, for guitar, ukulele and bass. Notes get a place on the neck, chords are struck string
// by string, and a string sounds one note at a time. All is worked out in order of the song, and every choice
// follows from the notes, the style and the seed.
import type { Articulation } from '../../state/performance';
import { barTicks, groupStarts, PPQ, STEP_TICKS } from '../../music/timing';
import type { ChordSpan } from '../arrange';
import { chordSpanAt } from '../arrange';
import { fingerings, holdNext, placeOf, shapesFor, type Board, type Fingering } from './fretboard';
import { barAt, playOf, weightAt } from './human';
import { EARLIEST, type Part, type PerformedNote } from './types';

/** Where a note is held: the string counted from the thumb, and the fret. */
/** Picked strokes of one part, after which its chords are played as they are written: a song of hours would otherwise fill the memory. */
const STROKES = 8_000, picked = new WeakMap<Part, number>();
export interface Spot { s: number; f: number }
/** What a hand does at once: a chord, or one note of a line. */
export interface Hit {
  tick: number;
  notes: PerformedNote[];
  /** Tick at which it ends as it is written. */
  end: number;
  up: boolean;
  /** Fret for each string, where the chord was only a name. */
  frets?: readonly number[];
  /** Fingers pick it, or it is a dead stroke: how long it sounds is settled. */
  picked?: boolean; dead?: boolean;
  /** Slurs that came right before it, so that a line is not slurred for ever. */
  slurs?: number;
}
export type Spots = Map<PerformedNote, Spot>;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** What a hand does on purpose is there in full from a small human touch on, and not at all without one. */
export const meant = (touch: number) => Math.min(1, touch * 5);
/** A way of playing, where the recordings have it. */
export const canPlay = (part: Part, ...arts: Articulation[]): Articulation | undefined => arts.find((a) => part.info?.articulations.includes(a));
const endOf = (n: PerformedNote) => n.tick + n.dur;
export const hitOf = (notes: PerformedNote[]): Hit => ({ tick: notes[0].tick, notes, end: Math.max(...notes.map(endOf)), up: false });

/** Put a note on a string. */
export function place(board: Board, spots: Spots, n: PerformedNote, s: number, f: number) { const p = playOf(n); p.string = board.rank[s]; p.fret = f; spots.set(n, { s, f }); }

// ---------- strings ----------

/**
 * A string and a fret for every written note, near where the hand is. Pitches are never changed. A note that the
 * neck does not have, or that would have to silence one that is still held, goes without a string.
 */
export function assign(part: Part, groups: readonly PerformedNote[][], board: Board, home: { fret: number; pull: number }): Spots {
  const spots: Spots = new Map(), busy: (PerformedNote | undefined)[] = board.open.map(() => undefined);
  let hand = home.fret, before: Spot | undefined;
  for (const g of groups) {
    const { tick } = g[0], asked = g.map((n) => (n.touch?.string === undefined ? -1 : board.rank.indexOf(n.touch.string)));
    const left = busy.map((n) => (n && endOf(n) > tick + 24 ? endOf(n) - tick : 0));
    let best: Fingering | undefined, least = Infinity;
    for (const x of fingerings(board, g.map((n) => n.pitch))) {
      let c = x.cost;
      for (let i = 0; i < g.length; i++) {
        const s = x.strings[i], f = x.frets[i];
        if (asked[i] >= 0 && s !== asked[i]) c += 30;
        if (s < 0) continue;
        if (left[s]) c += 8;
        if (f > 0) c += (f < hand ? hand - f : Math.max(0, f - hand - 3)) * 0.6 / Math.sqrt(g.length) + Math.abs(f - home.fret) * home.pull;
        else c += home.fret > 3 ? 1.5 : 0.25;
        if (before && g.length === 1) c += Math.abs(s - before.s) * 0.12 - (g[i].touch?.art === 'legato' && s === before.s ? 6 : 0);
      }
      if (c < least - 1e-9) { least = c; best = x; }
    }
    if (!best) continue;
    const { strings, frets } = best, taken = new Set<number>();
    let lo = Infinity, hi = 0;
    g.forEach((n, i) => {
      let s = strings[i], f = frets[i];
      // What is written about the string holds, also where the neck would have it otherwise.
      if (asked[i] >= 0) { s = asked[i]; f = n.pitch - board.open[s]; }
      if (s < 0 || f < 0 || taken.has(s) || left[s] > PPQ / 2 || left[s] && !part.touch(n)) { if (asked[i] < 0) delete playOf(n).string; return; }
      taken.add(s); place(board, spots, n, s, f); busy[s] = n;
      if (f > 0) { lo = Math.min(lo, f); hi = Math.max(hi, f); }
    });
    if (hi) { if (lo < hand) hand = lo; else if (hi > hand + 3) hand = Math.max(1, hi - 3); }
    before = spots.get(g[0]);
  }
  return spots;
}

/** Shapes in place of the chords of the band, which are only names. Each section starts afresh, so a verse is fingered alike each time. */
export function bandHits(part: Part, groups: readonly PerformedNote[][], board: Board, kind: number): { hits: Hit[]; spots: Spots; held: { span: ChordSpan; hits: Hit[] }[] } {
  const spots: Spots = new Map(), hits: Hit[] = [], held: { span: ChordSpan; hits: Hit[] }[] = [], borders = new Set(part.segments.map((s) => s.start));
  const spans = new Map<ChordSpan, PerformedNote[][]>();
  for (const g of groups) { const span = chordSpanAt({ chords: part.chords as ChordSpan[] }, g[0].tick); if (!span) { hits.push(hitOf(g)); continue; } const l = spans.get(span); if (l) l.push(g); else spans.set(span, [g]); }
  let before: readonly number[] | undefined;
  for (const [span, list] of spans) {
    if (borders.has(span.start)) before = undefined;
    const hold = holdNext(shapesFor(board, span.chord, kind), before);
    if (!hold) { hits.push(...list.map(hitOf)); continue; }
    const { frets } = hold, strings = frets.flatMap((f, s) => (f < 0 ? [] : [s]));
    before = frets;
    // Single notes are those of an arpeggio: they keep their way up and down, on the strings of the shape.
    const keys = [...new Set(list.flatMap((g) => (g.length > 1 ? [] : [g[0].pitch])))].sort((a, b) => a - b);
    const mine = list.map((g): Hit => {
      const one = g.length === 1 && g[0].delay === undefined, { delay: _, ...from } = g[0];
      const on = one ? [strings[Math.round((keys.indexOf(from.pitch) / Math.max(1, keys.length - 1)) * (strings.length - 1))]] : strings;
      const notes = on.map((s): PerformedNote => { const n: PerformedNote = { ...from, pitch: board.open[s] + frets[s], play: { shift: 0, rr: 0 } }; place(board, spots, n, s, frets[s]); return n; });
      return { ...hitOf(notes), frets };
    });
    hits.push(...mine);
    held.push({ span, hits: mine });
  }
  return { hits: hits.sort((a, b) => a.tick - b.tick), spots, held };
}

// ---------- strokes ----------

const near = (x: number, y: number, by = 25) => Math.abs(x - y) <= by;
/** Where strokes fall in their bars, which beats are triplets, and the bars in which the hand moves in sixteenths. */
function pulseOf(part: Part, hits: readonly Hit[]) {
  const fine = new Set<number>(), beats = new Map<string, number>(), where = hits.map((h) => barAt(part, h.tick));
  for (const { at, bar } of where) { const q = at % PPQ, k = `${bar}|${Math.floor(at / PPQ)}`; beats.set(k, (beats.get(k) ?? 0) | (near(q, PPQ / 3) ? 1 : 0) | (near(q, (PPQ * 2) / 3) ? 2 : 0)); }
  const triplet = ({ at, bar }: { at: number; bar: number }) => beats.get(`${bar}|${Math.floor(at / PPQ)}`) === 3;
  const between = (at: number) => { const x = at % (STEP_TICKS * 2); return x > 30 && x < STEP_TICKS * 2 - 30; };
  for (const w of where) if (w.ts.den === 16 || between(w.at) && !triplet(w) && !near(w.at % PPQ, (PPQ * 2) / 3)) fine.add(w.bar);
  return { where, fine, triplet, between };
}
/**
 * The hand goes down on the beat and up between beats, whether it meets the strings or not. In a bar with sixteenths
 * it goes twice as fast, so eighths are all struck down. What is written about a stroke goes before this.
 */
export function strokes(part: Part, hits: readonly Hit[]): void {
  const { where, fine, triplet, between } = pulseOf(part, hits);
  hits.forEach((h, i) => {
    const w = where[i], { ts, at, bar } = w, q = at % PPQ;
    let up: boolean;
    if (ts.den >= 8) {
      const starts = groupStarts(ts), k = starts.findLastIndex((s) => s <= at + 30), unit = ts.den === 16 ? STEP_TICKS : STEP_TICKS * 2;
      const nth = Math.round((at - starts[k]) / unit), last = Math.round(((starts[k + 1] ?? barTicks(ts)) - starts[k]) / unit) - 1;
      up = ts.den === 16 ? nth % 2 === 1 : between(at) || !fine.has(bar) && nth > 0 && nth === last;
    } else if (triplet(w)) up = near(q, PPQ / 3);
    else up = near(q, (PPQ * 2) / 3) || between(at) || near(q, PPQ / 2) && !fine.has(bar);
    const written = h.notes.find((n) => n.touch?.stroke)?.touch!.stroke;
    h.up = written ? written === 'up' : up;
    for (const n of h.notes) playOf(n).stroke = n.touch?.stroke ?? (h.up ? 'up' : 'down');
  });
}
/** Sixteenths between eighths come later in a song that swings. */
export const swungTick = (part: Part, tick: number): number => (near(barAt(part, tick).at % (STEP_TICKS * 2), STEP_TICKS, 2) ? tick + Math.round(part.swing * STEP_TICKS * 0.66) : tick);

/** Seconds from the first string to the last. Hard strokes are fast. Soft ones in a slow song take their time. */
export function strumTime(ms: number, vel: number, share: number, bpm: number, up: boolean): number {
  const slow = 1 + clamp((95 - bpm) / 60, 0, 0.7) * clamp((0.75 - vel) / 0.35, 0, 1);
  return (ms / 1000) * (1.35 - 0.7 * vel) * Math.sqrt(share) * (up ? 0.85 : 1) * slow;
}
/** No hand may still be on its way when the next stroke begins: a stroke takes at most this share of the time up to there. */
export const STROKE_SHARE = 0.4;

/** Strike the strings of each chord one after the other. Goes after `humanise`, which has put the chord in its place. */
export function strum(part: Part, hits: readonly Hit[], spots: Spots, board: Board, ms: number): void {
  const { tempo } = part, accent = (part.params.accent ?? 100) / 100, loud = (part.params.velocity ?? 100) / 100;
  hits.forEach((h, i) => {
    if (h.notes.length < 2) return;
    const at = (n: PerformedNote) => spots.get(n)?.s ?? (n.pitch < board.open[0] ? -1 : board.open.length), list = [...h.notes].sort((a, b) => at(a) - at(b) || a.pitch - b.pitch);
    if (h.up) list.reverse();
    const first = list[0], touch = part.touch(first), roll = meant(touch), share = Math.min(1, touch) * Math.min(1, (accent + loud) / 2), steps = list.length - 1;
    const wide = clamp((Math.abs(at(list[steps]) - at(first)) || steps) / (board.open.length - 1), 0, 1);
    const next = hits[i + 1], room = next ? tempo.between(h.tick, next.tick) * STROKE_SHARE : Infinity;
    const time = h.picked ? 0 : Math.min(strumTime(h.dead ? Math.min(ms, 16) : ms, first.vel, wide, tempo.bpmAt(h.tick), h.up) * roll * (1 + 0.1 * part.lean(first, 'strum')), room);
    // The beat is felt where the strings in the middle sound, so the first one comes before it.
    const from = clamp(playOf(first).shift - time * 0.3, -EARLIEST, 0.25);
    list.forEach((n, k) => {
      const x = k / steps, p = playOf(n);
      // The hand gathers speed on its way.
      if (time) p.shift = from + time * x ** 0.85;
      if (!h.picked && ms) n.vel = clamp(n.vel * (1 + share * (h.up ? -0.08 - 0.42 * x * wide : 0.04 - 0.16 * x)), 0.02, 1);
    });
  });
}

// ---------- picking patterns ----------

/**
 * Steps of a bar. B is the bass string and b the next one the thumb goes to. 1, 2 and 3 are strings from the top.
 * `three` is for bars and beats in three. An empty list goes up and down all strings.
 */
export const PATTERNS: readonly { name: string; unit: number; four: readonly string[]; three: readonly string[] }[] = [
  { name: 'Folk roll', unit: 240, four: ['B', '3', '2', '1', 'b', '3', '2', '1'], three: ['B', '3', '2', '1', '2', '3'] },
  { name: 'Travis', unit: 240, four: ['B1', '3', 'b', '2', 'B', '1', 'b', '2'], three: ['B1', '3', 'b', '2', 'b', '1'] },
  { name: 'Up and down', unit: 240, four: [], three: [] },
  { name: 'Bass and pluck', unit: 240, four: ['B', '', '123', '', 'b', '', '123', ''], three: ['B', '', '123', '', '123', ''] },
  { name: 'Fast roll', unit: 120, four: ['B', '3', '2', '1', '3', '2', '1', '3', 'b', '3', '2', '1', '3', '2', '1', '2'], three: ['B', '3', '2', '1', '2', '3', 'b', '3', '2', '1', '2', '3'] },
];
/**
 * A held chord as fingers pick it, from `from` until `until`. `all`: every note of it is written, so each is heard
 * from the start where the pattern passes it by.
 */
export function pick(part: Part, board: Board, spots: Spots, chord: readonly PerformedNote[], from: number, until: number, which: number, all: boolean): Hit[] {
  const before = picked.get(part) ?? 0;
  if (before > STROKES) return [hitOf([...chord])];
  const { unit, four, three } = PATTERNS[which], { ts } = barAt(part, from), steps = ts.num % 3 === 0 ? three : four, hits: Hit[] = [];
  const list = chord.filter((n) => spots.has(n)).sort((a, b) => spots.get(a)!.s - spots.get(b)!.s), m = list.length, round = board.rank[0] !== 0;
  if (!m) return [hitOf([...chord])];
  const bass = round && m > 1 ? list[1] : list[0], second = round ? list[0] : list[Math.min(1, m - 1)];
  const named = (c: string) => (c === 'B' ? bass : c === 'b' ? second : list[Math.max(0, m - Number(c))]);
  const last = new Map<PerformedNote, PerformedNote>(), heard = new Set<PerformedNote>();
  const sound = (tick: number, which: readonly PerformedNote[], lead: boolean) => {
    const notes = [...new Set(which)].filter((n) => !all || endOf(n) > tick + 20).map((n) => {
      const was = last.get(n), thumb = n === bass || n === second, touch = Math.min(1, part.touch(n));
      if (was) was.dur = Math.min(was.dur, tick - was.tick);
      const { held: _, delay: __, ...rest } = n, out: PerformedNote = { ...rest, tick, dur: (all ? Math.min(until, endOf(n)) : until) - tick, vel: n.vel * (1 + touch * (thumb ? (lead ? 0.04 : -0.06) : n === list[m - 1] ? -0.08 : -0.17)), play: { ...playOf(n) } };
      const { s, f } = spots.get(n)!;
      place(board, spots, out, s, f); last.set(n, out); heard.add(n);
      return out;
    });
    if (notes.length) hits.push({ ...hitOf(notes), picked: true });
  };
  let origin = from, k = 0;
  for (let tick = from; tick < until - 20; tick = origin + ++k * unit) {
    const { at, bar } = barAt(part, tick);
    // Each bar begins the pattern again.
    if (tick > from && at < unit && tick - at > origin && barAt(part, origin).bar !== bar) { origin = tick - at; k = 0; tick = origin; }
    const cycle = 2 * Math.max(1, m - 1), x = k % cycle, now = steps.length ? [...steps[k % steps.length]].map(named) : [list[x < m ? x : cycle - x]];
    if (now.length) sound(unit < 240 ? swungTick(part, tick) : tick, now, k === 0);
  }
  if (all) {
    const late = chord.filter((n) => !heard.has(n));
    for (const n of late) if (!spots.has(n)) hits[0].notes.push(n);
    const silent = late.filter((n) => spots.has(n));
    if (silent.length && hits.length) { const begin = hits[0].notes; for (const n of silent) { const { held: _, delay: __, ...rest } = n, copy: PerformedNote = { ...rest, vel: n.vel * (1 - 0.12 * Math.min(1, part.touch(n))) }; const { s, f } = spots.get(n)!; place(board, spots, copy, s, f); begin.push(copy); } }
  }
  picked.set(part, before + hits.length);
  return hits;
}

// ---------- the left hand in a line ----------

const secondsOf = (part: Part, n: PerformedNote) => part.tempo.between(n.tick, n.tick + n.dur);
export interface Line {
  /** Share of fast close notes that are hammered or pulled, at 100% articulation. */
  slur: number;
  /** Share of long notes that are slid or bent into, 0..1, and the vibrato on them in cents. */
  slide: number; bend: number; cents: number;
}
/** Hammer-ons, pull-offs, slides, bends and vibrato of notes that are played alone. */
export function connect(part: Part, hits: readonly Hit[], spots: Spots, o: Line): void {
  const share = (part.params.articulation ?? 100) / 100;
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i], n = h.notes[0], spot = spots.get(n);
    if (h.notes.length > 1 || h.picked || h.dead || !spot) continue;
    const art = n.touch?.art, touch = part.touch(n), on = meant(touch), p = playOf(n), b = hits[i - 1], was = b && b.notes.length === 1 && !b.picked && !b.dead ? b.notes[0] : undefined, old = was && spots.get(was);
    const apart = b ? part.tempo.between(b.tick, h.tick) : Infinity, joined = !!was && b.end >= h.tick - 40, same = joined && old?.s === spot.s && was!.pitch !== n.pitch, step = was ? n.pitch - was.pitch : 0;
    if (art === 'legato' && joined && was!.pitch !== n.pitch) { p.from = { pitch: was!.pitch, glide: 0 }; delete p.stroke; continue; }
    if (art || n.touch?.stroke || p.art || !on) continue;
    const amount = share * on, weak = weightAt(part, n.tick) < 0.5;
    if (same && Math.abs(step) <= 4 && apart < 0.1 + 0.08 * amount && (weak || amount > 1.3) && (b.slurs ?? 0) < 2 && part.chance(n, 'slur') < Math.min(0.95, o.slur * amount)) {
      p.from = { pitch: was!.pitch, glide: 0 };
      delete p.stroke;
      const legato = canPlay(part, 'legato');
      if (legato) p.art = legato;
      n.vel *= 1 - 0.12 * Math.min(1, touch);
      h.slurs = (b.slurs ?? 0) + 1;
      continue;
    }
    const long = secondsOf(part, n), draw = part.chance(n, 'reach');
    if (long >= 0.28 && spot.f > 2) {
      if (same && (step === 1 || step === 2) && draw < o.bend * on) p.bend = [[0, -step], [0.04, -step], [0.14 + 0.05 * part.chance(n, 'bend'), 0]];
      else if (same && old!.f > 0 && Math.abs(step) >= 2 && Math.abs(step) <= 7 && draw < (o.bend + o.slide) * on) { p.from = { pitch: was!.pitch, glide: 0.05 + 0.012 * Math.abs(step) }; delete p.stroke; }
      else if (!joined && draw > 1 - o.slide * 0.6 * on) p.bend = [[0, -2], [0.07, 0]];
    }
    if (o.cents > 0 && long >= 0.45 && spot.f > 0) p.vibrato = { cents: o.cents * Math.min(1, touch) * (0.8 + 0.4 * part.chance(n, 'shake')), hz: 5.2 + 0.5 * part.lean(n, 'shake'), delay: clamp(long * 0.35, 0.16, 0.4) };
  }
}

// ---------- damping, dead strokes and the noise of fingers ----------

/** Notes that the side of the hand damps. Weak places go first, and at 100% it lies on the strings all the time. */
export function damp(part: Part, hits: readonly Hit[], amount: number): void {
  if (amount <= 0) return;
  const recorded = canPlay(part, 'mute');
  for (const h of hits) {
    const first = h.notes[0];
    if (h.dead || amount < 1 && weightAt(part, first.tick) * 0.7 + part.chance(first, 'damp') * 0.3 >= amount) continue;
    for (const n of h.notes) {
      const p = playOf(n);
      if (n.touch?.art) continue;
      if (recorded) p.art = recorded;
      // The hand takes the brightness first: a hard damped note sounds as dull as a soft one.
      else if (part.touch(n) > 0) p.layer = (p.layer ?? n.vel) * (1 - 0.6 * amount);
      // Without such recordings the short note is all that is heard of the hand, so it is there at any human touch.
      const short = recorded ? Math.min(1, part.touch(n)) : 1;
      p.release = 0.14 - 0.08 * amount;
      if (n.held === undefined) n.dur = Math.max(30, n.dur * (1 - 0.55 * amount * short));
    }
  }
}

/** A stroke over strings that are only touched: short and quiet, whatever the recordings offer. */
export function deadNote(part: Part, board: Board, spots: Spots, from: PerformedNote, tick: number, vel: number, ...arts: Articulation[]): PerformedNote {
  const { held: _, delay: __, touch: ___, ...rest } = from, art = canPlay(part, ...arts), spot = spots.get(from);
  const n: PerformedNote = { ...rest, tick, dur: 45, vel, play: { shift: 0, rr: 0, release: 0.04, lift: 0, ...(art && { art }) } };
  if (spot) place(board, spots, n, spot.s, spot.f);
  return n;
}
/** Dead strokes where the hand passes the strings between the strokes of a chord. They stop the strings of the band, and never a written note. */
export function deadStrokes(part: Part, hits: Hit[], spots: Spots, board: Board, amount: number): Hit[] {
  if (amount <= 0) return hits;
  const out: Hit[] = [], { where, fine } = pulseOf(part, hits);
  hits.forEach((h, i) => {
    out.push(h);
    const next = hits[i + 1];
    if (!next || h.picked || h.notes.length < 3) return;
    const unit = fine.has(where[i].bar) ? STEP_TICKS : STEP_TICKS * 2, start = h.tick - (where[i].at % unit);
    for (let t = start + unit; t <= next.tick - STEP_TICKS * 0.75; t += unit) {
      const tick = swungTick(part, t), first = { ...h.notes[0], tick };
      if (!h.frets && tick < h.end || t < h.tick + STEP_TICKS * 0.75 || part.tempo.between(out.at(-1)!.tick, tick) < 0.08 || part.tempo.between(tick, next.tick) < 0.08) continue;
      if (part.chance(first, 'dead') >= amount * (weightAt(part, t) ? 0.45 : 0.75)) continue;
      const strings = h.notes.filter((n) => spots.has(n)).sort((a, b) => spots.get(b)!.s - spots.get(a)!.s).slice(0, 4);
      if (strings.length) out.push({ ...hitOf(strings.map((n) => deadNote(part, board, spots, n, tick, n.vel * 0.34, 'dead', 'mute'))), dead: true });
    }
  });
  return out;
}

/** Fingers that slide along wound strings when the hand moves. Only where there are recordings, which are asked for it by name. */
export function squeaks(part: Part, hits: readonly Hit[], spots: Spots, board: Board, amount: number, wound: number): PerformedNote[] {
  if (!part.info || amount <= 0) return [];
  const out: PerformedNote[] = [], spotOn = (h: Hit) => h.notes.map((n) => spots.get(n)).filter((x): x is Spot => !!x);
  let before: { h: Hit; at: number; on: Spot[] } | undefined;
  for (const h of hits) {
    if (h.dead) continue;
    const on = spotOn(h), at = placeOf(h.frets ?? on.map((x) => x.f));
    if (before && at && before.at && Math.abs(at - before.at) >= 2 && before.h.end >= h.tick - STEP_TICKS) {
      const n = h.notes[0], touch = part.touch(n), low = on.find((x) => board.rank[x.s] < wound && x.f > 0 && (h.frets ? before!.h.frets?.[x.s] ?? 0 : before!.on.find((y) => y.s === x.s)?.f ?? 0) > 0);
      if (low && touch && part.chance(n, 'squeak') < amount * 0.8) {
        const tick = Math.round(part.tempo.after(h.tick, -0.06 - 0.03 * part.chance(n, 'squeak at')));
        if (tick > before.h.tick) out.push({ tick, dur: Math.max(20, h.tick - tick), pitch: board.open[low.s] + low.f, vel: clamp(n.vel * 0.45 * amount * Math.min(1, touch), 0.02, 1), channel: n.channel, instrument: n.instrument, play: { shift: 0, rr: 0, noise: 'fret', string: board.rank[low.s], fret: low.f } });
      }
    }
    if (at) before = { h, at, on };
  }
  return out;
}

// ---------- ends ----------

/** Where a string that was struck in a chord of the band falls silent: when it is struck again, or when the hand leaves it. */
function ringsUntil(hits: readonly Hit[], i: number, spots: Spots, s: number): { tick: number; lifted: boolean } {
  const h = hits[i], fret = h.frets![s];
  let end = h.end;
  for (let j = i + 1; j < hits.length && j < i + 24; j++) {
    const next = hits[j];
    if (next.tick > end + STEP_TICKS / 2) break;
    if (next.dead || next.notes.some((n) => spots.get(n)?.s === s)) return { tick: next.tick, lifted: false };
    if (next.frets && next.frets[s] !== fret) return { tick: next.tick, lifted: true };
    end = Math.max(end, next.end);
  }
  return { tick: end, lifted: false };
}
/** One note at a time on each string. Every string has an end of its own: fingers leave a chord a little before the next one. */
export function settle(part: Part, hits: readonly Hit[], spots: Spots): void {
  const { tempo } = part, last = new Map<number, { n: PerformedNote; at: number }>();
  const begins = (n: PerformedNote) => tempo.seconds(n.tick) + playOf(n).shift;
  const cut = (n: PerformedNote, seconds: number) => { const end = tempo.tick(Math.max(seconds - playOf(n).shift, tempo.seconds(n.tick) + 0.02)); if (end < endOf(n)) { n.dur = Math.max(10, end - n.tick); if (n.held !== undefined) n.held = Math.min(n.held, n.dur); } };
  hits.forEach((h, i) => {
    for (const n of h.notes) {
      const spot = spots.get(n), touch = part.touch(n);
      if (!spot || !touch) continue;
      if (h.frets && !h.picked && !h.dead && !playOf(n).release) {
        const { tick, lifted } = ringsUntil(hits, i, spots, spot.s);
        n.dur = Math.max(20, tick - n.tick);
        if (lifted) cut(n, tempo.seconds(tick) - (0.02 + 0.02 * part.chance(n, 'lift')) * Math.min(1, touch));
      }
    }
    for (const n of h.notes) {
      const spot = spots.get(n);
      if (!spot || !part.touch(n)) continue;
      const at = begins(n), b = last.get(spot.s), p = playOf(n);
      // A finger that goes to another fret of a chord leaves first. One that slurs stays until the new note is there.
      if (b && b.at < at) cut(b.n, at - (p.from || h.dead || h.notes.length < 2 || b.n.pitch === n.pitch ? 0 : (0.012 + 0.018 * part.chance(n, 'lift')) * Math.min(1, part.touch(n))));
      // The string must still sound when it is hammered or slid along.
      if (b && p.from) b.n.dur = Math.max(b.n.dur, tempo.tick(at - playOf(b.n).shift) - b.n.tick);
      last.set(spot.s, { n, at });
    }
  });
}
