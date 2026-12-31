// Where bars and staves go. Works from the notation alone, so line breaks and the height of the whole
// score are known before anything is engraved, and only the systems on screen need drawing.
// Distances are in units of a tenth of a staff space, so one staff is 40 units high.
import type { StaffBar } from '../../music/measures';
import { staffStep } from '../../music/spelling';
import type { TimeSignature } from '../../music/timing';
import { slashTicks, type Caution, type ScoreBar } from './model';

export const STAFF_H = 40;
/** One staff step (line to space) in units. */
export const STEP_H = 5;

export interface ScoreStaff {
  /** Track id, or 'chords' for the slash staff. */
  id: string;
  name: string;
  kind: 'notes' | 'slash';
  clef: 'treble' | 'bass';
  /** Octaves the staff is written above its sound. */
  octave: number;
  /** One entry per written bar of the song. Empty for the slash staff. */
  bars: StaffBar[];
}

export interface SystemLayout {
  index: number;
  /** Bars [from, to) */
  from: number;
  to: number;
  /** Left edge of the staves; instrument names stand before it. */
  left: number;
  /** Right edge of the staves. */
  right: number;
  /** Width of clef, key and time signature. */
  header: number;
  /** Width of each bar, without the header. */
  widths: number[];
  /** Top line of each staff. */
  tops: number[];
  chordY: number;
  markY: number;
  height: number;
}

export interface LayoutOptions { width: number; narrow: boolean; tempo: boolean }

/** Staff step of the top line. */
export const topStep = (clef: 'treble' | 'bass') => (clef === 'bass' ? 26 : 38);

const space = (ticks: number) => 9 + 18 * Math.sqrt(ticks / 240);
const CHORD_CHAR = 9.5;
export const MIN_BAR = 88;
/** Bars are stretched to fill the line up to this width, so one short bar does not span the page. */
const MAX_BAR = 400;

interface Extent { middle: number; columns: Map<number, number>; high: number | null; low: number | null; tuplet: boolean }
const barCache = new WeakMap<StaffBar, Extent>();
/** Length of a stem, in staff steps, and what a slanted beam can add to it. */
const STEM = 7, SLANT = 2.5;

/** Room one bar of one staff needs: the width of each column, and how high and low its notes, stems and beams reach. */
function measureStaff(bar: StaffBar, staff: Pick<ScoreStaff, 'clef' | 'octave'>): Extent {
  const middle = topStep(staff.clef) - 4 - staff.octave * 7;
  let hit = barCache.get(bar);
  if (hit && hit.middle === middle) return hit;
  const columns = new Map<number, number>();
  let high: number | null = null, low: number | null = null;
  const reach = (top: number, bottom: number) => { high = Math.max(high ?? top, top); low = Math.min(low ?? bottom, bottom); };
  const two = bar.voices.length > 1;
  bar.voices.forEach((v, k) => {
    const beamed = new Set(v.beams.flatMap((g) => g.items));
    /** Notes that share a stem direction: a beamed group, or one note or chord. */
    const stems = [...v.beams.map((g) => g.items), ...v.items.flatMap((_, i) => (beamed.has(i) ? [] : [[i]]))];
    for (const group of stems) {
      const steps = group.flatMap((i) => v.items[i].heads.map((h) => staffStep(h.spelled)));
      if (!steps.length) continue;
      const top = Math.max(...steps), bottom = Math.min(...steps);
      reach(top, bottom);
      if (v.items[group[0]].base === 1) continue;
      const up = two ? k === 0 : group.length > 1 ? steps.reduce((sum, s) => sum + s - middle, 0) < 0 : middle - bottom > top - middle;
      const stem = STEM + (group.length > 1 ? SLANT : 0);
      if (up) reach(top + stem, bottom); else reach(top, bottom - stem);
    }
    for (const it of v.items) {
      if (it.full || it.hidden) continue;
      const accidentals = it.heads.filter((h) => h.showAcc).length;
      columns.set(it.start, Math.max(columns.get(it.start) ?? 0, (accidentals ? 11 + Math.min(2, accidentals - 1) * 8 : 0) + it.dots * 5));
    }
  });
  barCache.set(bar, hit = { middle, columns, high, low, tuplet: bar.voices.some((v) => v.tuplets.length > 0) });
  return hit;
}

/** Comfortable width of a bar: its columns of notes, and room for its chord symbols. */
export function barWidth(bar: ScoreBar, index: number, staves: ScoreStaff[], slash: boolean): number {
  const columns = new Map<number, number>();
  for (const s of staves) for (const [t, extra] of measureStaff(s.bars[index], s).columns) columns.set(t, Math.max(columns.get(t) ?? 0, extra));
  if (slash) for (const t of slashTicks(bar)) if (!columns.has(t)) columns.set(t, 0);
  const at = [...columns.keys()].sort((a, b) => a - b);
  let w = 26;
  at.forEach((t, i) => { w += space((at[i + 1] ?? bar.ticks) - t) + columns.get(t)!; });
  bar.chords.forEach((c, i) => {
    const span = (bar.chords[i + 1]?.tick ?? bar.ticks) - c.tick;
    w = Math.max(w, 14 + ((c.symbol.length * CHORD_CHAR + 8) * bar.ticks) / Math.max(120, span));
  });
  if (bar.first && bar.repeat > 1) w += 12;
  if (bar.last && bar.repeat > 1) w += 10;
  return Math.max(MIN_BAR * Math.min(1, 0.4 + bar.ticks / 3200), w) + (bar.caution ? cautionWidth(bar.caution) : 0);
}

const timeWidth = (time: TimeSignature) => (time.num > 9 ? 36 : 26);
export const headerWidth = (fifths: number, time: TimeSignature | null) => 38 + Math.abs(fifths) * 10 + (fifths ? 8 : 0) + (time ? timeWidth(time) : 0);
/** How many accidentals of the old key are taken back before the new one: all of them when it changes sides. */
const naturals = (was: number, now: number) => (was * now < 0 || !now ? Math.abs(was) : Math.max(0, Math.abs(was) - Math.abs(now)));
export const cautionWidth = (c: Caution) => 8 + (c.fifths === undefined ? 0 : (naturals(c.was, c.fifths) + Math.abs(c.fifths)) * 10 + 8) + (c.ts ? timeWidth(c.ts) : 0);

/** Break one section into lines whose bars are as evenly filled as possible. */
export function breakLines(widths: number[], room: (line: number) => number): number[] {
  // Fewest lines that hold everything, then the most even way to use them.
  let lines = 1, used = 0;
  for (const w of widths) { if (used && used + w > room(lines - 1)) { lines++; used = 0; } used += w; }
  const n = widths.length;
  const sums = [0];
  for (const w of widths) sums.push(sums.at(-1)! + w);
  let best = [0];
  const from: number[][] = [];
  for (let l = 0; l < lines; l++) {
    const next: number[] = Array(n + 1).fill(Infinity);
    from.push(Array(n + 1).fill(-1));
    for (let j = l + 1; j <= n; j++) for (let i = j - 1; i >= l; i--) {
      const w = sums[j] - sums[i];
      if (w > room(l) && j - i > 1) break;
      const c = (best[i] ?? Infinity) + ((room(l) - w) / 100) ** 2;
      if (c < next[j]) { next[j] = c; from[l][j] = i; }
    }
    best = next;
  }
  const ends = [n];
  for (let l = lines - 1, j = n; l > 0; l--) { j = from[l][j]; if (j <= 0) return greedy(widths, room); ends.unshift(j); }
  return ends;
}

function greedy(widths: number[], room: (line: number) => number): number[] {
  const ends: number[] = [];
  let used = 0;
  widths.forEach((w, i) => { if (used && used + w > room(ends.length)) { ends.push(i); used = 0; } used += w; });
  return [...ends, widths.length];
}

export function layoutScore(bars: ScoreBar[], staves: ScoreStaff[], { width, narrow, tempo }: LayoutOptions): SystemLayout[] {
  const written = staves.filter((s) => s.kind === 'notes');
  const slash = staves.some((s) => s.kind === 'slash');
  const out: SystemLayout[] = [];
  const longest = Math.max(0, ...staves.map((s) => s.name.length));
  const nameRoom = narrow ? 0 : Math.min(120, longest * 7 + 12);
  const right = width - 6;
  const bracket = staves.length > 1 ? 12 : 4;

  for (let a = 0; a < bars.length;) {
    let b = a + 1;
    while (b < bars.length && !bars[b].first) b++;
    const natural = bars.slice(a, b).map((bar, i) => barWidth(bar, a + i, written, slash));
    const leftOf = (system: number) => bracket + (system === 0 ? nameRoom : 0);
    /** A change of metre is written where a section starts, which is always the start of a line. */
    const sign = (line: number) => (line === 0 && bars[a].signed ? bars[a].ts : null);
    const room = (line: number) => right - leftOf(out.length + line) - headerWidth(bars[a].fifths, sign(line));
    // `out` must not grow while lines are being measured.
    const ends = breakLines(natural, room);
    const rooms = ends.map((_, line) => room(line));
    let from = 0;
    ends.forEach((to, line) => {
      const part = natural.slice(from, to);
      const sum = part.reduce((x, y) => x + y, 0);
      const wanted = Math.max(sum, part.length * MAX_BAR);
      // A line that nearly reaches the margin goes all the way to it.
      const target = wanted > rooms[line] * 0.7 ? rooms[line] : wanted;
      const scale = target / sum;
      out.push(place({
        index: out.length, from: a + from, to: a + to, left: leftOf(out.length), right: 0, header: headerWidth(bars[a].fifths, sign(line)),
        widths: part.map((w) => w * scale), tops: [], chordY: 0, markY: 0, height: 0,
      }, bars, staves, narrow, tempo));
      from = to;
    });
    a = b;
  }
  return out;
}

/** Where each system starts down the page. */
export function topsOf(systems: SystemLayout[]): number[] {
  const out: number[] = [];
  let y = 0;
  for (const s of systems) { out.push(y); y += s.height; }
  return out;
}

/** Stack the staves of one system so that ledger lines, stems and symbols of neighbours cannot meet. */
function place(s: SystemLayout, bars: ScoreBar[], staves: ScoreStaff[], narrow: boolean, tempo: boolean): SystemLayout {
  s.right = s.left + s.header + s.widths.reduce((a, b) => a + b, 0);
  const row = bars.slice(s.from, s.to);
  const marks = row.some((b) => b.first) || row.some((b) => b.last && b.repeat > 2) || (tempo && row.some((b) => b.tempi.length));
  const named = narrow && row[0].first;
  let y = 8;
  if (marks) { s.markY = y + 15; y += 26; }
  if (row.some((b) => b.chords.length)) { s.chordY = y + 15; y += 24; }
  staves.forEach((staff, k) => {
    // Clefs reach past their staff, and two of them must not touch.
    let above = 18, below = 16;
    if (staff.kind === 'notes') {
      const topLine = topStep(staff.clef), bottomLine = topLine - 8;
      for (let i = s.from; i < s.to; i++) {
        const m = measureStaff(staff.bars[i], staff);
        const shift = staff.octave * 7;
        if (m.high !== null) above = Math.max(above, (m.high + shift - topLine) * STEP_H + 9 + (m.tuplet ? 16 : 0));
        if (m.low !== null) below = Math.max(below, (bottomLine - m.low - shift) * STEP_H + 9 + (m.tuplet ? 16 : 0));
        if (m.tuplet) { above = Math.max(above, 24); below = Math.max(below, 24); }
      }
      if (staff.octave) below = Math.max(below, 20);
    }
    // Names on a phone, and bar numbers, stand clear of the clef.
    if (named) above = Math.max(above, 34);
    else if (!k && s.from > 0) above = Math.max(above, 32);
    y += above;
    s.tops.push(y);
    y += STAFF_H + below + (k < staves.length - 1 ? 8 : 0);
  });
  s.height = Math.round(y + 14);
  return s;
}
