// From notes in ticks to written music: bars, voices, note values, rests, ties, tuplets, beams and
// accidentals. Pure and independent of any engraver, so the screen, the printed page and MusicXML
// all read the same result.
//
// Stored notes are never changed. What is written is a readable version of them: onsets and ends
// go to the grid that fits each beat best, and every voice fills its bar exactly.
import type { Chord, ModeId } from './theory';
import type { NoteEvent } from './notes';
import { barTicks, PPQ, type TimeSignature } from './timing';
import { keyAccidental, pitchOf, spellPitch, staffStep, type Spelled } from './spelling';

/** Denominator of a note value: 1 is a whole note, 32 the shortest value written. */
export type NoteBase = 1 | 2 | 4 | 8 | 16 | 32;
export const NOTE_BASES: NoteBase[] = [1, 2, 4, 8, 16, 32];
export const baseTicks = (base: number, dots = 0) => ((PPQ * 4) / base) * (2 - 1 / 2 ** dots);

export interface Head {
  pitch: number;
  /** The stored notes this notehead stands for. More than one only when notes of the same pitch overlap. */
  ids: string[];
  spelled: Spelled;
  /** Print the accidental: it differs from the signature or from an earlier one in the bar. */
  showAcc: boolean;
  tieIn: boolean;
  tieOut: boolean;
}

export interface VoiceItem {
  /** Ticks from the start of the bar. */
  start: number;
  ticks: number;
  base: NoteBase;
  dots: 0 | 1;
  /** Low to high. Empty for a rest. */
  heads: Head[];
  /** Index into the voice's tuplets. */
  tuplet?: number;
  /** A rest for the whole bar, centred and written as a whole rest in any metre. */
  full?: boolean;
  /** A rest in the second voice that would only clutter the staff. It still counts towards the bar. */
  hidden?: boolean;
}

export interface TupletSpan { start: number; end: number; actual: number; normal: number; /** Value the number counts, such as 8 for eighth notes. */ base: NoteBase; first: number; last: number }
export interface BeamGroup { items: number[]; /** Positions in `items` before which only the main beam continues. */ breaks: number[] }
export interface VoiceLine { items: VoiceItem[]; tuplets: TupletSpan[]; beams: BeamGroup[] }
export interface StaffBar { voices: VoiceLine[] }

/** A stored note as it is written: ticks from the start of the section. */
export interface DisplayNote { id: string; pitch: number; vel: number; start: number; end: number; voice: 0 | 1 }

// ---------- metre ----------

/** Units (eighths, sixteenths) in each beat group of an x/8 or x/16 bar. */
export function pulseGroups(num: number): number[] {
  if (num % 3 === 0) return Array<number>(num / 3).fill(3);
  if (num <= 2) return [num];
  if (num === 4 || num === 16) return Array<number>(num / 2).fill(2);
  if (num === 7) return [2, 2, 3];
  if (num === 10) return [3, 2, 3, 2];
  const twos = num % 3 === 1 ? 2 : 1;
  return [...Array<number>((num - twos * 2) / 3).fill(3), ...Array<number>(twos).fill(2)];
}

/** Beats in each larger group of an x/4 or x/2 bar. */
function beatChunks(num: number): number[] {
  if (num % 4 !== 0 && num % 3 === 0) return Array<number>(num / 3).fill(3);
  if (num < 4) return [num];
  if (num % 4 === 0) return Array<number>(num / 4).fill(4);
  const rest = num % 4 === 1 ? [3, 2] : num % 4 === 2 ? [3, 3] : [3];
  return [...Array<number>((num - rest.reduce((a, b) => a + b, 0)) / 4).fill(4), ...rest];
}

interface Metre {
  /** Strength of a position: 0 barline, 1 half bar or group of beats, 2 beat, 3 eighth, 4 sixteenth, 5 less. */
  level: (tick: number) => number;
  /** Beats that a syncopated note may not hide: every metre counted in eighths or sixteenths. */
  strict: boolean;
  /** Where quantising and tuplets are decided, with their lengths. */
  cells: { start: number; ticks: number }[];
  /** Beam groups, as start ticks. */
  groups: number[];
}

const metres = new Map<string, Metre>();
function metreOf(ts: TimeSignature, len: number): Metre {
  const key = `${ts.num}/${ts.den}/${len}`;
  const known = metres.get(key);
  if (known) return known;
  const strong = new Map<number, number>();
  const strict = ts.den >= 8;
  const unit = (PPQ * 4) / ts.den;
  const groups: number[] = [];
  let at = 0;
  if (strict) {
    pulseGroups(ts.num).forEach((n, i) => { strong.set(at, ts.num === 12 && i === 2 ? 1 : 2); groups.push(at); at += n * unit; });
  } else {
    for (const n of beatChunks(ts.num)) {
      strong.set(at, 1);
      if (n === 4 && ts.den === 4) strong.set(at + 2 * unit, 1);
      if (ts.den === 2) for (let i = 1; i < n; i++) strong.set(at + i * unit, 1);
      at += n * unit;
    }
    for (let t = 0; t < len; t += PPQ) groups.push(t);
  }
  const inGroup = (tick: number) => { let g = 0; for (const x of groups) if (x <= tick) g = x; return tick - g; };
  const level = (tick: number) => {
    if (tick <= 0 || tick >= len) return 0;
    const s = strong.get(tick);
    if (s !== undefined) return s;
    const o = inGroup(tick);
    return o === 0 ? 2 : o % 240 === 0 ? 3 : o % 120 === 0 ? 4 : 5;
  };
  const size = strict ? unit : PPQ;
  const cells = [];
  for (let t = 0; t < len;) { const ticks = Math.min(size, len - t); cells.push({ start: t, ticks }); t += ticks; }
  const m = { level, strict, cells, groups: groups.filter((g) => g < len) };
  metres.set(key, m);
  return m;
}

// ---------- quantising for display ----------

interface Grid { at: number[]; cost: number; triplet: boolean }
const range = (from: number, to: number, step: number) => { const out = []; for (let t = from; t <= to; t += step) out.push(t); return out; };
const HALVES: [number, number, boolean][] = [[240, 0, false], [120, 10, false], [60, 35, false], [80, 30, true]];
const GRIDS: Record<number, Grid[]> = {
  480: [
    ...HALVES.flatMap(([a, ca, ta]) => HALVES.map(([b, cb, tb]): Grid => ({ at: [...range(0, 239, a), ...range(240, 480, b)], cost: Math.max(ca, cb), triplet: ta || tb }))),
    { at: range(0, 480, 160), cost: 14, triplet: true },
    { at: range(0, 480, 80), cost: 34, triplet: true },
  ],
  240: HALVES.map(([g, cost, triplet]) => ({ at: range(0, 240, g), cost, triplet })),
  120: [{ at: [0, 120], cost: 0, triplet: false }, { at: [0, 60, 120], cost: 20, triplet: false }],
};
const gridsFor = (ticks: number) => GRIDS[ticks] ?? [{ at: range(0, ticks, 60), cost: 0, triplet: false }];
const nearest = (at: number[], x: number) => at.reduce((best, t) => (Math.abs(t - x) < Math.abs(best - x) ? t : best), at[0]);

/** The grid that explains the events of one beat best. An exact fit always wins; otherwise simpler grids do unless they are clearly wrong. */
function chooseGrid(ticks: number, starts: number[], ends: number[]): number[] {
  let best: Grid | null = null, bestScore = Infinity;
  const events = [...starts, ...ends];
  for (const g of gridsFor(ticks)) {
    const err = events.map((e) => Math.abs(nearest(g.at, e) - e));
    const exact = err.every((e) => e === 0);
    const snapped = new Set(starts.map((s) => nearest(g.at, s)));
    // Two notes that were played apart should not end up as one chord.
    const merged = [...new Set(starts)].sort((a, b) => a - b).filter((s, i, all) => i > 0 && s - all[i - 1] > 45 && nearest(g.at, s) === nearest(g.at, all[i - 1])).length;
    const inside = [...snapped].filter((s) => s > 0 && s < ticks).length;
    const score = exact ? g.cost - 1000 : err.reduce((a, b) => a + b, 0) / Math.max(1, err.length) + g.cost + merged * 40 + (g.triplet && inside < 2 ? 25 : 0);
    if (score < bestScore) { best = g; bestScore = score; }
  }
  return best!.at;
}

export interface Bar { start: number; ticks: number }
/** The bars of a section: full ones, then a shorter one when its chords stop inside a bar. */
export function sectionBars(length: number, ts: TimeSignature): Bar[] {
  const bar = barTicks(ts);
  return range(0, length - 1, bar).map((start) => ({ start, ticks: Math.min(bar, length - start) }));
}

const onFineGrid = (t: number) => t % 60 === 0 || t % 80 === 0;

/** Where each note is written. Notes beyond the end of the section are not heard, so they are not written. */
export function displayNotes(notes: readonly NoteEvent[], length: number, ts: TimeSignature): DisplayNote[] {
  const bar = barTicks(ts);
  const heard = notes.filter((n) => n.start < length).map((n) => ({ ...n, end: Math.min(length, n.start + n.dur) }));
  if (!heard.length) return [];

  // Collect events per beat, then settle one grid for each beat.
  const beats = new Map<number, { start: number; ticks: number; starts: number[]; ends: number[]; at?: number[] }>();
  const beatAt = (t: number) => {
    const b = Math.floor(t / bar) * bar;
    const cells = metreOf(ts, Math.min(bar, length - b)).cells;
    const c = cells[Math.min(cells.length - 1, Math.floor((t - b) / cells[0].ticks))];
    let beat = beats.get(b + c.start);
    if (!beat) beats.set(b + c.start, beat = { start: b + c.start, ticks: c.ticks, starts: [], ends: [] });
    return beat;
  };
  for (const n of heard) {
    const s = beatAt(n.start); s.starts.push(n.start - s.start);
    // Only a deliberate end says anything about the rhythm; a played one is just when the finger left.
    if (n.end < length && onFineGrid(n.end) && onFineGrid(n.start)) { const e = beatAt(n.end); e.ends.push(n.end - e.start); }
  }
  const lines = (t: number) => { const b = beatAt(t); return { b, at: b.at ??= chooseGrid(b.ticks, b.starts, b.ends) }; };
  const toGrid = (t: number) => { if (t >= length) return length; const { b, at } = lines(t); return b.start + nearest(at, t - b.start); };
  const after = (t: number) => { const { b, at } = lines(t); return b.start + (at.find((x) => b.start + x > t) ?? b.ticks); };

  const out = heard.map((n) => {
    // The last onset must leave room for a note before the section ends.
    let start = toGrid(n.start);
    if (start >= length) { const { b, at } = lines(length - 1); start = b.start + at.findLast((x) => b.start + x < length)!; }
    let end = toGrid(n.end);
    if (end <= start) end = after(start);
    return { id: n.id, pitch: n.pitch, vel: n.vel, start, end, voice: 0 as 0 | 1, played: start !== n.start || end !== n.end, rawStart: n.start, rawEnd: n.end };
  }).sort((a, b) => a.start - b.start || a.pitch - b.pitch || a.end - b.end);

  // Played notes rarely end exactly where the next begins. Close small gaps and overlaps, as an engraver would.
  const starts = [...new Set(out.map((n) => n.start))];
  for (const n of out) {
    if (!n.played) continue;
    const next = starts[lowerBound(starts, n.start + 1)] ?? Math.min(length, Math.ceil((n.start + 1) / PPQ) * PPQ);
    const over = n.end - next;
    if (over > 0 ? over <= 120 && n.rawEnd - n.rawStart < (next - n.start) * 1.6 : -over <= Math.min(240, (next - n.start) * 0.4)) n.end = next;
  }
  assignVoices(out);
  return out.map(({ id, pitch, vel, start, end, voice }) => ({ id, pitch, vel, start, end, voice }));
}

function lowerBound(sorted: number[], x: number) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < x) lo = mid + 1; else hi = mid; }
  return lo;
}

/**
 * One voice while the notes form a line or block chords. Where notes of different lengths overlap,
 * the higher ones go to the first voice and the lower ones to the second.
 */
function assignVoices(notes: DisplayNote[]) {
  interface Stack { start: number; end: number; mean: number; notes: DisplayNote[] }
  const stacks: Stack[] = [];
  const byspan = new Map<string, Stack>();
  for (const n of notes) {
    const key = `${n.start}-${n.end}`;
    let s = byspan.get(key);
    if (!s) { s = { start: n.start, end: n.end, mean: 0, notes: [] }; byspan.set(key, s); stacks.push(s); }
    s.notes.push(n);
  }
  for (const s of stacks) s.mean = s.notes.reduce((a, n) => a + n.pitch, 0) / s.notes.length;
  stacks.sort((a, b) => a.start - b.start || b.mean - a.mean || b.end - a.end);
  for (let i = 0; i < stacks.length;) {
    let j = i + 1, end = stacks[i].end;
    while (j < stacks.length && stacks[j].start < end) { end = Math.max(end, stacks[j].end); j++; }
    if (j - i > 1) {
      const cluster = stacks.slice(i, j);
      const busy = [0, 0];
      for (const s of cluster) {
        let sum = 0, count = 0;
        for (const o of cluster) { if (o.start >= s.end) break; if (o !== s && o.end > s.start) { sum += o.mean; count++; } }
        const wanted = !count || s.mean >= sum / count ? 0 : 1;
        const other = wanted ? 0 : 1;
        const voice = busy[wanted] > s.start && busy[other] <= s.start ? other : wanted;
        busy[voice] = Math.max(busy[voice], s.end);
        for (const n of s.notes) n.voice = voice;
      }
    }
    i = j;
  }
}

// ---------- note values ----------

const VALUES = new Map<number, { base: NoteBase; dots: 0 | 1 }>();
for (const base of NOTE_BASES) { VALUES.set(baseTicks(base), { base, dots: 0 }); if (base < 32) VALUES.set(baseTicks(base, 1), { base, dots: 1 }); }

interface Value { start: number; end: number; base: NoteBase; dots: 0 | 1 }
type Level = (tick: number) => number;

function strongest(a: number, b: number, level: Level): { level: number; at: number[] } {
  let best = 9, at: number[] = [];
  for (let t = a + 60; t < b; t += 60) { const l = level(t); if (l < best) { best = l; at = [t]; } else if (l === best) at.push(t); }
  return { level: best, at };
}

/** Whether one symbol may cover the span without hiding a beat the reader needs to see. */
function readable(a: number, b: number, level: Level, strict: boolean, rest: boolean): boolean {
  const v = VALUES.get(b - a);
  if (!v) return false;
  const m = strongest(a, b, level).level;
  if (m === 9) return true;
  const la = level(a), lb = level(b);
  if (rest) {
    if (m <= 2) return la <= 1 && lb <= 1 && (!v.dots || strict);
    return v.dots ? strict && la <= 2 && lb <= 2 : la < m;
  }
  if (strict && m <= 2) return la <= 2 && lb <= 2;
  if (la <= m || lb <= m) return true;
  // The common syncopations: eighth-quarter-eighth inside two beats, quarter-half-quarter inside a bar.
  return !v.dots && la - m === 1 && lb - m === 1 && a % (b - a) === (b - a) / 2;
}

/** Split a span into the fewest values that keep the beats visible. */
function values(a: number, b: number, level: Level, strict: boolean, rest: boolean, out: Value[] = []): Value[] {
  if (readable(a, b, level, strict, rest)) { out.push({ start: a, end: b, ...VALUES.get(b - a)! }); return out; }
  const { at } = strongest(a, b, level);
  if (!at.length) { out.push({ start: a, end: b, base: 32, dots: 0 }); return out; }
  const cut = at.findLast((t) => readable(a, t, level, strict, rest)) ?? at[0];
  values(a, cut, level, strict, rest, out);
  return values(cut, b, level, strict, rest, out);
}

// ---------- bars ----------

export interface NotationContext {
  length: number;
  timeSig: TimeSignature;
  fifths: number;
  mode: ModeId;
  chords: readonly Chord[];
}

interface Slice { start: number; end: number; notes: DisplayNote[] }

/** The part of a triplet beat that needs a bracket, for one voice. Offsets are the voice's note edges. */
function tupletSpans(edges: number[], m: Metre, simple: boolean): Omit<TupletSpan, 'first' | 'last'>[] {
  const out: Omit<TupletSpan, 'first' | 'last'>[] = [];
  const edgeSet = new Set(edges);
  const third = (o: number) => o % 60 !== 0;
  for (let i = 0; i < m.cells.length; i++) {
    const c = m.cells[i];
    const inside = edges.filter((e) => e > c.start && e < c.start + c.ticks).map((e) => e - c.start);
    const next = m.cells[i + 1];
    // Quarter-note triplets reach over two beats.
    if (simple && c.ticks === 480 && next?.ticks === 480 && !edgeSet.has(next.start)) {
      const pair = edges.filter((e) => e > c.start && e < c.start + 960).map((e) => e - c.start);
      if (pair.length && pair.every((o) => o % 320 === 0)) { out.push({ start: c.start, end: c.start + 960, actual: 3, normal: 2, base: 4 }); i++; continue; }
    }
    if (!inside.some(third)) continue;
    if (c.ticks === 480 && !inside.includes(240) && inside.every(third)) { out.push({ start: c.start, end: c.start + 480, actual: 3, normal: 2, base: 8 }); continue; }
    for (let h = 0; h < c.ticks; h += 240) if (inside.some((o) => o > h && o < h + 240 && third(o))) out.push({ start: c.start + h, end: c.start + h + 240, actual: 3, normal: 2, base: 16 });
  }
  return out;
}

const tupletLevel = (unit: number, total: number): Level => (t) => (t <= 0 || t >= total ? 2 : t % unit === 0 ? 3 : t % (unit / 2) === 0 ? 4 : 5);

function writeVoice(slices: Slice[], len: number, m: Metre, simple: boolean, heads: (s: Slice, start: number, end: number) => Head[]): VoiceLine {
  if (slices.length === 1 && !slices[0].notes.length) return { items: [{ start: 0, ticks: len, base: 1, dots: 0, heads: [], full: true }], tuplets: [], beams: [] };
  const edges = slices.slice(1).map((s) => s.start);
  const spans = tupletSpans(edges, m, simple);
  const items: VoiceItem[] = [];
  const add = (s: Slice, start: number, end: number, base: NoteBase, dots: 0 | 1, tuplet?: number) => {
    const item: VoiceItem = { start, ticks: end - start, base, dots, heads: heads(s, start, end) };
    if (tuplet !== undefined) item.tuplet = tuplet;
    items.push(item);
  };
  for (const s of slices) {
    const rest = !s.notes.length;
    let at = s.start;
    while (at < s.end) {
      const k = spans.findIndex((t) => t.end > at);
      const span = k >= 0 && spans[k].start <= at ? spans[k] : null;
      if (span) {
        const end = Math.min(s.end, span.end);
        const nominal = (t: number) => ((t - span.start) * span.actual) / span.normal;
        const real = (t: number) => span.start + (t * span.normal) / span.actual;
        for (const v of values(nominal(at), nominal(end), tupletLevel(baseTicks(span.base), nominal(span.end)), false, rest)) add(s, real(v.start), real(v.end), v.base, v.dots, k);
        at = end;
      } else {
        const end = Math.min(s.end, k >= 0 ? spans[k].start : len);
        for (const v of values(at, end, m.level, m.strict, rest)) add(s, v.start, v.end, v.base, v.dots);
        at = end;
      }
    }
  }
  const tuplets = spans.map((t, k): TupletSpan => ({ ...t, first: items.findIndex((i) => i.tuplet === k), last: items.findLastIndex((i) => i.tuplet === k) }));
  return { items, tuplets, beams: beamGroups(items, len, m, simple) };
}

function beamGroups(items: VoiceItem[], len: number, m: Metre, simple: boolean): BeamGroup[] {
  const group = (t: number) => { let g = 0; m.groups.forEach((x, i) => { if (x <= t) g = i; }); return g; };
  const ids = items.map((i) => group(i.start));
  if (simple) {
    // Plain eighths read best in longer groups: half a bar of 4/4, or the whole bar of 2/4 and 3/4.
    const long = len === 1440 ? 1440 : 960;
    for (let from = 0; from + long <= len; from += long) {
      const run = items.map((_, i) => i).filter((i) => items[i].start >= from && items[i].start < from + long);
      if (run.length === long / 240 && run.every((i) => items[i].base === 8 && !items[i].dots && items[i].heads.length && items[i].tuplet === undefined)) for (const i of run) ids[i] = group(from);
    }
  }
  const out: BeamGroup[] = [];
  let run: number[] = [];
  const close = () => {
    if (run.length > 1) {
      const short = run.some((i) => items[i].base === 32);
      const from = m.groups[ids[run[0]]];
      out.push({ items: run, breaks: short ? run.map((_, k) => k).filter((k) => k > 0 && (items[run[k]].start - from) % 240 === 0) : [] });
    }
    run = [];
  };
  items.forEach((it, i) => {
    if (it.base < 8 || !it.heads.length) { close(); return; }
    if (run.length && ids[run[0]] !== ids[i]) close();
    run.push(i);
  });
  close();
  return out;
}

/** Write one track of one section. Returns one entry per bar, each with one or two voices. */
export function notatePart(notes: readonly NoteEvent[], ctx: NotationContext): StaffBar[] {
  const { length, timeSig, fifths, mode, chords } = ctx;
  const bars = sectionBars(length, timeSig);
  const written = displayNotes(notes, length, timeSig);
  const simple = timeSig.den < 8;
  const full = barTicks(timeSig);

  const chordAt: { start: number; chord: Chord }[] = [];
  let t = 0;
  for (const chord of chords) { chordAt.push({ start: t, chord }); t += chord.beats * PPQ; }
  const chordStarts = chordAt.map((c) => c.start);
  const spelled = new Map<string, Spelled>();
  // Within a bar a pitch keeps the name it was given first, so a line never flips between F♯ and G♭.
  const inThisBar = new Map<number, Spelled>();
  let barOf = -1;
  written.forEach((n, i) => {
    const b = Math.floor(n.start / full);
    if (b !== barOf) { inThisBar.clear(); barOf = b; }
    const seen = inThisBar.get(n.pitch % 12);
    if (seen) { spelled.set(n.id, { ...seen, octave: seen.octave + Math.round((n.pitch - pitchOf(seen)) / 12) }); return; }
    // The nearest note of the next moment that is not a repetition shows where the line is going.
    let follow: number | null = null, when = -1;
    for (let j = i + 1; j < written.length && j < i + 24 && (when < 0 || written[j].start === when); j++) {
      const o = written[j];
      if (o.start <= n.start || o.voice !== n.voice || o.pitch === n.pitch) continue;
      when = o.start;
      if (follow === null || Math.abs(o.pitch - n.pitch) < Math.abs(follow - n.pitch)) follow = o.pitch;
    }
    const c = n.start < t ? chordAt[lowerBound(chordStarts, n.start + 1) - 1] : undefined;
    const name = spellPitch(n.pitch, fifths, { chord: c?.chord, next: follow, mode });
    inThisBar.set(n.pitch % 12, name);
    spelled.set(n.id, name);
  });

  const inBar: DisplayNote[][] = bars.map(() => []);
  for (const n of written) for (let b = Math.floor(n.start / full); b < bars.length && bars[b].start < n.end; b++) inBar[b].push(n);

  return bars.map((bar, b) => {
    const m = metreOf(timeSig, bar.ticks);
    const lines = [0, 1].map((v) => inBar[b].filter((n) => n.voice === v)).filter((l) => l.length);
    const voices = (lines.length ? lines : [[]]).map((line) => {
      const cuts = [...new Set([0, bar.ticks, ...line.flatMap((n) => [n.start - bar.start, n.end - bar.start])])].filter((x) => x >= 0 && x <= bar.ticks).sort((x, y) => x - y);
      const slices: Slice[] = [];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const on = line.filter((n) => n.start - bar.start <= cuts[i] && n.end - bar.start >= cuts[i + 1]);
        const prev = slices.at(-1);
        if (prev && !prev.notes.length && !on.length) prev.end = cuts[i + 1];
        else slices.push({ start: cuts[i], end: cuts[i + 1], notes: on });
      }
      return writeVoice(slices, bar.ticks, m, simple, (s, start, end) => {
        const heads: Head[] = [];
        for (const n of s.notes) {
          const tieIn = n.start < bar.start + start, tieOut = n.end > bar.start + end;
          const same = heads.find((h) => h.pitch === n.pitch);
          if (same) { same.ids.push(n.id); same.tieIn ||= tieIn; same.tieOut ||= tieOut; } else heads.push({ pitch: n.pitch, ids: [n.id], spelled: spelled.get(n.id)!, showAcc: false, tieIn, tieOut });
        }
        return heads.sort((x, y) => x.pitch - y.pitch);
      });
    });
    if (voices.length === 2) {
      const { items } = voices[1];
      const first = items.findIndex((i) => i.heads.length), last = items.findLastIndex((i) => i.heads.length);
      items.forEach((it, i) => { if (!it.heads.length && it.tuplet === undefined && (i < first || i > last)) it.hidden = true; });
    }
    markAccidentals(voices, fifths);
    return { voices };
  });
}

/** An accidental holds for its line or space until the barline. A tied note does not repeat it. */
function markAccidentals(voices: VoiceLine[], fifths: number) {
  const now = new Map<number, number>();
  const items = voices.flatMap((v) => v.items).filter((i) => i.heads.length).sort((a, b) => a.start - b.start);
  for (const it of items) {
    const steps = it.heads.map((h) => staffStep(h.spelled));
    it.heads.forEach((h, i) => {
      if (h.tieIn) return;
      const clash = steps.indexOf(steps[i]) !== steps.lastIndexOf(steps[i]);
      if (clash || (now.get(steps[i]) ?? keyAccidental(h.spelled.letter, fifths)) !== h.spelled.acc) h.showAcc = true;
      now.set(steps[i], h.spelled.acc);
    });
  }
}
