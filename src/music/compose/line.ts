// Single lines: melodies, bass lines and harmony under a melody. A line is written in two steps. First
// its rhythm, built from a one-bar idea that comes back; then its pitches, chosen as a whole chain so
// that strong beats rest on the chord and everything else passes between them.
import { PPQ, barTicks, STEP_TICKS, type TimeSignature } from '../timing';
import { sortNotes, type NoteEvent } from '../notes';
import { ceilBar, floorBar, groupsOf, middleOf, strength } from './meter';
import { pick, pickWeighted, sampleChain, seeded, type Rand } from './random';
import { chordAt, chordScale, homeChord, pcOf, pitchesIn, stepOf, tonesOf, type Key, type Span } from './scale';

/** A note that has not been given an id yet. */
export type NoteDraft = Omit<NoteEvent, 'id'>;
export type Density = 'sparse' | 'medium' | 'busy';
export type Contour = 'arch' | 'rise' | 'fall' | 'wave' | 'level';
export type Ending = 'closed' | 'open';

export interface LineContext extends Key {
  ts: TimeSignature;
  /** Harmony of the section, in ticks from its start. */
  spans: readonly Span[];
  start: number;
  end: number;
  low: number;
  high: number;
  seed: number;
}

export interface Onset { start: number; dur: number; /** Last note of a phrase. */ last?: boolean; /** Same place in the bar this one repeats. */ like?: number }

// ---------- rhythm ----------

/** Ways to divide a felt beat of n sixteenths. */
const CELLS: Record<number, number[][]> = {
  1: [[1]],
  2: [[2], [1, 1]],
  3: [[3], [2, 1], [1, 2]],
  4: [[4], [2, 2], [3, 1], [2, 1, 1], [1, 1, 2], [1, 1, 1, 1]],
  6: [[6], [4, 2], [2, 4], [2, 2, 2], [3, 3], [4, 1, 1], [2, 2, 1, 1]],
  8: [[8], [4, 4], [6, 2], [4, 2, 2], [2, 2, 4], [2, 2, 2, 2]],
};
const cellsFor = (steps: number): number[][] => CELLS[steps] ?? [[steps]];
/** Notes wanted per quarter note of time. */
const WANTED: Record<Density, number> = { sparse: 0.7, medium: 1.35, busy: 2.6 };

function barRhythm(ts: TimeSignature, density: Density, rand: Rand): Onset[] {
  const groups = groupsOf(ts);
  const middle = middleOf(ts);
  const out: Onset[] = [];
  let at = 0;
  for (let i = 0; i < groups.length; i++) {
    let len = groups[i];
    // A sparse line holds notes over the beat, though not across the middle of the bar.
    if (density !== 'busy' && i + 1 < groups.length && at + len !== middle && rand() < (density === 'sparse' ? 0.6 : 0.16)) len += groups[++i];
    const steps = len / STEP_TICKS;
    const want = WANTED[density] * (len / PPQ);
    const cell = len > groups[i] && density === 'sparse' ? (steps >= 4 && rand() < 0.35 ? [steps * 0.75, steps * 0.25].every(Number.isInteger) ? [steps * 0.75, steps * 0.25] : [steps] : [steps])
      : pickWeighted(cellsFor(steps), (c) => Math.exp(-Math.abs(c.length - want) * 1.3) * (c[0] >= c[c.length - 1] ? 1 : 0.55), rand);
    let t = at;
    cell.forEach((c) => { out.push({ start: t, dur: c * STEP_TICKS }); t += c * STEP_TICKS; });
    at += len;
  }
  return out;
}

/** The last bar of a phrase: a little movement, a held note, then a rest to breathe in. */
function endingRhythm(ts: TimeSignature, density: Density, rand: Rand): Onset[] {
  const groups = groupsOf(ts), bar = barTicks(ts);
  if (groups.length < 2) return [{ start: 0, dur: bar }];
  const rest = groups[groups.length - 1];
  const middle = middleOf(ts)!;
  const early = groups.length < 3 || density === 'sparse' || rand() < 0.45;
  if (early) return [{ start: 0, dur: Math.max(STEP_TICKS * 2, bar - rest) }];
  const lead = barRhythm(ts, density, rand).filter((o) => o.start + o.dur <= middle);
  const from = lead.length ? lead[lead.length - 1].start + lead[lead.length - 1].dur : 0;
  if (bar - rest <= from) return [{ start: 0, dur: bar - rest }];
  return [...lead, { start: from, dur: bar - rest - from }];
}

/** Rhythm for a whole range, in phrases of up to four bars that share one idea. */
export function writeRhythm(o: Pick<LineContext, 'ts' | 'start' | 'end'> & { density: Density }, rand: Rand): Onset[] {
  const { ts, start, end, density } = o;
  const bar = barTicks(ts);
  const first = floorBar(start, ts) / bar, bars = ceilBar(end, ts) / bar - first;
  const idea = barRhythm(ts, density, rand), other = barRhythm(ts, density, rand);
  const out: Onset[] = [];
  for (let b = 0; b < bars; ) {
    const left = bars - b;
    // Five bars read better as three and two than as four and one.
    const length = left === 5 ? 3 : Math.min(4, left);
    const form = length === 4 ? pick([['a', 'b', 'a', 'e'], ['a', 'a', 'b', 'e'], ['a', 'b', 'a', 'e']], rand) : length === 3 ? ['a', 'a', 'e'] : length === 2 ? ['a', 'e'] : ['e'];
    const close = endingRhythm(ts, density, rand);
    form.forEach((part, k) => {
      const at = (first + b + k) * bar;
      const shape = part === 'a' ? idea : part === 'b' ? other : close;
      shape.forEach((n, i) => {
        const from = at + n.start, to = Math.min(end, from + n.dur);
        if (from < start || from >= end) return;
        const again = part !== 'e' ? out.findIndex((x) => (x.start - n.start) % bar === 0 && x.dur === n.dur && Math.floor(x.start / bar) - first === (part === 'a' ? 0 : form.indexOf('b'))) : -1;
        out.push({ start: from, dur: to - from, ...(part === 'e' && i === shape.length - 1 && { last: true }), ...(again >= 0 && out[again].start < at && { like: again }) });
      });
    });
    b += length;
  }
  // A range that begins in the middle of a held note still starts with a note.
  if (out.length && out[0].start > start && start % bar) out.unshift({ start, dur: out[0].start - start });
  if (!out.length) out.push({ start, dur: end - start, last: true });
  return out;
}

// ---------- pitch ----------

const SHAPES: Record<Contour, (phrase: number, whole: number) => number> = {
  arch: (x) => Math.sin(Math.PI * Math.min(1, x * 1.15)) * 2 - 1,
  rise: (_x, w) => w * 2 - 1,
  fall: (_x, w) => 1 - w * 2,
  wave: (x) => Math.sin(Math.PI * 2 * x),
  level: () => 0,
};

/** Reward for moving by this many semitones: steps carry a line, leaps are events. */
const LEAP = [-0.7, 1.1, 1.2, 0.5, 0.35, 0, -3, -0.5, -1.4, -1.6, -2.6, -4, -1.3];
const leapScore = (d: number) => LEAP[d] ?? -9;

export interface PitchOptions extends LineContext {
  contour: Contour;
  ending: Ending;
  /** Notes already in the song on either side, so a rewritten middle joins up. */
  before?: number;
  after?: number;
  /** Steps between the notes of a phrase to imitate, one per onset. */
  imitate?: (number | undefined)[];
  temperature?: number;
}

/** Where a note may not be anything but a note of the chord. */
function mustRest(o: Onset, ts: TimeSignature, spans: readonly Span[]) {
  return strength(o.start, ts) >= 2 || !!o.last || spans.some((s) => s.start === o.start) || (strength(o.start, ts) === 1 && o.dur >= PPQ * 1.5);
}

export function choosePitches(onsets: readonly Onset[], o: PitchOptions): number[] {
  const { ts, spans, start, end, low, high, contour, ending, before, after, imitate } = o;
  const rand = seeded(o.seed ^ 0x51ed);
  const key: Key = o;
  const middle = (low + high) / 2, reach = (high - low) / 2;
  const chords = onsets.map((n) => chordAt(spans, n.start));
  const tones = chords.map((c) => tonesOf(c, key));
  const states = onsets.map((n, i) => {
    const pcs = mustRest(n, ts, spans) ? tones[i] : chordScale(chords[i], key);
    const list = pitchesIn(pcs, low, high);
    // How the line ends is a promise, so the last note has no other choice where the chord allows it.
    const close = i === onsets.length - 1 ? list.filter((p) => (pcOf(p) === key.tonic) === (ending === 'closed')) : [];
    return close.length ? close : list.length ? list : [Math.round(middle)];
  });
  const phrases: { from: number; to: number }[] = [];
  let from = start;
  onsets.forEach((n) => { if (n.last) { phrases.push({ from, to: n.start + n.dur }); from = n.start + n.dur; } });
  if (from < end) phrases.push({ from, to: end });
  const wanted = onsets.map((n) => {
    const p = phrases.find((x) => n.start < x.to) ?? { from: start, to: end };
    return middle + SHAPES[contour]((n.start - p.from) / Math.max(1, p.to - p.from), (n.start - start) / Math.max(1, end - start)) * reach * 0.75;
  });
  const finalAt = onsets.length - 1;
  const width = Math.max(2.5, reach * 0.55);
  const unary = (i: number, p: number) => {
    let v = -(((p - wanted[i]) / width) ** 2) * 0.55;
    if (tones[i].has(pcOf(p))) v += strength(onsets[i].start, ts) >= 1 ? 0.7 : 0.15;
    if (i === finalAt) {
      if (after !== undefined) v += leapScore(Math.abs(p - after)) * 0.8;
    } else if (onsets[i].last && pcOf(p) === key.tonic) v -= 0.6;
    if (i === 0 && before !== undefined) v += leapScore(Math.abs(p - before)) * 0.8;
    return v;
  };
  const pair = (i: number, a: number, b: number) => {
    const d = Math.abs(a - b);
    // After a rest a new phrase may start anywhere near.
    if (onsets[i - 1].last) return -d * 0.05;
    let v = leapScore(d);
    // Passing and neighbour notes have to move on by step; anything else leaves them hanging.
    if (!tones[i - 1].has(pcOf(a)) && d > 2) v -= 14;
    if (!tones[i].has(pcOf(b)) && d > 2) v -= 5;
    const like = imitate?.[i];
    if (like !== undefined) { const moved = stepOf(b, key) - stepOf(a, key); v += moved === like ? 2 : Math.sign(moved) === Math.sign(like) ? 0.8 : -0.4; }
    return v;
  };
  const run = (lists: number[][], bonus?: (i: number, a: number, b: number) => number) =>
    sampleChain(lists, unary, bonus ? (i, a, b) => pair(i, a, b) + bonus(i, a, b) : pair, rand, o.temperature ?? 0.55);
  const once = run(states);
  if (imitate || !onsets.some((n) => n.like !== undefined)) return once;
  // Second pass: bars that repeat the rhythm of an earlier bar also follow its shape, moved to their own chord.
  const pinned = states.map((list, i) => (onsets[i].like === undefined ? [once[i]] : list));
  return run(pinned, (i, a, b) => {
    const like = onsets[i].like, was = onsets[i - 1].like;
    if (like === undefined || was === undefined || like !== was + 1) return 0;
    const model = stepOf(once[like], key) - stepOf(once[was], key), moved = stepOf(b, key) - stepOf(a, key);
    return moved === model ? 2.2 : Math.sign(moved) === Math.sign(model) ? 0.7 : -0.3;
  });
}

/** Louder on the beats that carry the bar, and a little louder towards the top of the line. */
export function shapeVelocity(notes: NoteDraft[], ts: TimeSignature, base = 78): NoteDraft[] {
  const top = Math.max(...notes.map((n) => n.pitch)), low = Math.min(...notes.map((n) => n.pitch));
  return notes.map((n) => ({ ...n, vel: Math.min(120, Math.round(base + strength(n.start, ts) * 5 + (top > low ? ((n.pitch - low) / (top - low)) * 8 : 0))) }));
}

export interface MelodyOptions extends PitchOptions { density: Density }

export function writeMelody(o: MelodyOptions): NoteDraft[] {
  const rand = seeded(o.seed);
  const onsets = writeRhythm(o, rand);
  const pitches = choosePitches(onsets, o);
  return shapeVelocity(onsets.map((n, i) => ({ start: n.start, dur: n.dur, pitch: pitches[i], vel: 80 })), o.ts);
}

// ---------- a second voice ----------

/** The melody line of a passage: the highest note at each start, cut off where the next begins. */
export function topLine<T extends NoteDraft>(notes: readonly T[]): T[] {
  const tops = new Map<number, T>();
  for (const n of notes) { const was = tops.get(n.start); if (!was || n.pitch > was.pitch) tops.set(n.start, n); }
  const line = [...tops.values()].sort((a, b) => a.start - b.start);
  return line.map((n, i) => { const next = line[i + 1]; return next && n.start + n.dur > next.start ? { ...n, dur: next.start - n.start } : n; });
}

export interface SecondVoiceOptions extends LineContext { side: 'below' | 'above' }

/** Follow a melody in the same rhythm, mostly in thirds and sixths, without parallel fifths or octaves. */
export function writeSecondVoice(melody: readonly NoteDraft[], o: SecondVoiceOptions): NoteDraft[] {
  const line = topLine(melody);
  if (!line.length) return [];
  const key: Key = o, { spans, ts, side } = o;
  const chords = line.map((n) => chordAt(spans, n.start));
  const tones = chords.map((c) => tonesOf(c, key));
  const dir = side === 'below' ? -1 : 1;
  const states = line.map((n, i) => {
    const [a, b] = [n.pitch + 3 * dir, n.pitch + 9 * dir];
    const fits = (pcs: ReadonlySet<number>) => pitchesIn(pcs, Math.max(o.low, Math.min(a, b)), Math.min(o.high, Math.max(a, b)));
    // Strong beats complete the chord; between them the voice shadows the melody through the scale.
    const strong = strength(n.start, ts) >= 2 || n.dur >= PPQ;
    const list = strong ? fits(tones[i]) : [];
    return list.length ? list : fits(chordScale(chords[i], key));
  });
  const kept = line.map((_, i) => i).filter((i) => states[i].length);
  const gap = (i: number, p: number) => Math.abs(line[kept[i]].pitch - p);
  const rand = seeded(o.seed);
  const pitches = sampleChain(kept.map((i) => states[i]), (i, p) => {
    const g = gap(i, p);
    return ({ 3: 1.4, 4: 1.4, 8: 1, 9: 1, 5: 0.1, 7: 0, 6: -1 }[g] ?? -1) + (tones[kept[i]].has(pcOf(p)) ? 0.6 : 0);
  }, (i, a, b) => {
    const d = Math.abs(a - b);
    const parallel = gap(i - 1, a) === gap(i, b) && gap(i, b) === 7 && a !== b;
    return (d <= 2 ? 0.8 : d <= 4 ? 0.2 : d <= 7 ? -0.6 : -2.5) - (parallel ? 6 : 0);
  }, rand, 0.5);
  return kept.map((i, k) => ({ start: line[i].start, dur: line[i].dur, pitch: pitches[k], vel: Math.max(1, line[i].vel - 12) }));
}

// ---------- bass ----------

export type BassPattern = 'held' | 'pulse' | 'fifths' | 'walking';

export function writeBass(o: LineContext & { pattern: BassPattern }): NoteDraft[] {
  const { ts, spans, start, end, low, high, pattern, seed } = o;
  const key: Key = o, rand = seeded(seed);
  const bar = barTicks(ts), groups = groupsOf(ts), middle = middleOf(ts);
  // Moments where the bass speaks: the pattern of the bar, plus every change of chord.
  const at = new Set<number>([start]);
  const lively = rand() < 0.6;
  for (let b = floorBar(start, ts); b < end; b += bar) {
    let t = b;
    for (const g of groups) {
      if (pattern !== 'held' || t === b) at.add(t);
      if (pattern === 'pulse') for (let s = STEP_TICKS * 2; s < g; s += STEP_TICKS * 2) at.add(t + s);
      t += g;
    }
    if (pattern === 'fifths') { at.clear(); break; }
  }
  if (pattern === 'fifths') {
    at.add(start);
    for (let b = floorBar(start, ts); b < end; b += bar) {
      at.add(b);
      if (middle !== null) { at.add(b + middle); if (lively && middle - PPQ / 2 > 0 && groups[0] % PPQ === 0) at.add(b + middle - PPQ / 2); }
    }
  }
  for (const s of spans) at.add(s.start);
  const starts = [...at].filter((t) => t >= start && t < end).sort((a, b) => a - b);
  const chordOf = (t: number) => chordAt(spans, t) ?? homeChord(key);
  const fresh = starts.map((t, i) => i === 0 || t === start || spans.some((s) => s.start === t) || (t % bar === 0));
  const states = starts.map((t, i) => {
    const c = chordOf(t), root = c.bass ?? c.root, tones = tonesOf(c, key);
    const fifth = [7, 6, 8].map((x) => pcOf(c.root + x)).find((p) => tones.has(p)) ?? root;
    let pcs: Set<number>;
    if (fresh[i] || pattern === 'held' || pattern === 'pulse') pcs = new Set([root]);
    else if (pattern === 'fifths') pcs = new Set([root, fifth]);
    else pcs = chordScale(c, key);
    const list = pitchesIn(pcs, low, high);
    return list.length ? list : pitchesIn(new Set([root]), low, low + 12);
  });
  const centre = low + (high - low) * 0.42;
  const pitches = sampleChain(states, (i, p) => {
    const c = chordOf(starts[i]);
    let v = -(((p - centre) / 9) ** 2);
    if (pattern === 'walking' && !fresh[i]) v += tonesOf(c, key).has(pcOf(p)) ? 0.5 : 0;
    if (pattern === 'fifths' && !fresh[i]) v += pcOf(p) === (c.bass ?? c.root) ? -0.4 : 0.6;
    return v;
  }, (i, a, b) => {
    const d = Math.abs(a - b);
    if (pattern === 'pulse' && !fresh[i]) return d === 0 ? 2 : -8;
    if (pattern !== 'walking') return -d * 0.12 - (d > 12 ? 6 : 0);
    // A walk keeps moving, mostly by step, and comes into the next root from a step away.
    if (d === 0) return -2.5;
    const passing = !tonesOf(chordOf(starts[i - 1]), key).has(pcOf(a));
    return (d <= 2 ? (fresh[i] ? 2 : 1) : d <= 5 ? 0.3 : d === 7 || d === 12 ? -0.3 : -2) - (passing && d > 2 ? 8 : 0);
  }, rand, 0.5);
  return shapeVelocity(starts.map((t, i) => {
    const until = starts[i + 1] ?? end;
    // A driving bass is played short; a held one runs into the next note.
    const dur = Math.max(STEP_TICKS / 2, Math.round((until - t) * (pattern === 'pulse' ? 0.85 : 1)));
    return { start: t, dur, pitch: pitches[i], vel: 80 };
  }), ts, 82);
}

export const asDrafts = (notes: readonly NoteEvent[]): NoteDraft[] => sortNotes([...notes]).map(({ start, dur, pitch, vel }) => ({ start, dur, pitch, vel }));
