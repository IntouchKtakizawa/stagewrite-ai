// Chord progressions: a chain of chords chosen for function, root motion, voice leading and the habits
// of a genre. Chords that must stay are single choices in the chain, so what is written leads into them.
import {
  adaptToMode, chordFunction, chordPitchClasses, detectCadence, diatonicChords, GENRES, isMinorQuality, MODES, parseRoman, QUALITIES, romanNumeral, simplifyChord,
  type Chord, type ChordFunction, type Complexity, type GenreId, type Quality,
} from '../theory';
import type { NoteEvent } from '../notes';
import { barTicks, PPQ, type TimeSignature } from '../timing';
import { pianoVoicing } from '../voicings';
import { ceilBar, middleOf, strength } from './meter';
import { pick, sampleChain, seeded } from './random';
import { pcOf, type ChordShape, type Key } from './scale';

export type CadenceChoice = 'closed' | 'open' | 'any';
export type HarmonicRhythm = 'slow' | 'medium' | 'fast';
/** A chord that may not have an id yet: ids are given when it is put into the song. */
export type ChordDraft = Omit<Chord, 'id'> & { id?: string };

export interface HarmonyOptions extends Key {
  ts: TimeSignature;
  genre: GenreId;
  complexity: Complexity;
  cadence: CadenceChoice;
  rhythm: HarmonicRhythm;
  /** Only chords that lie wholly inside this range are replaced, and locked ones never are. */
  range: { start: number; end: number };
  /** Chords are written up to here, in ticks. */
  until: number;
  seed: number;
  /** Fit the chords to this melody. */
  melody?: readonly NoteEvent[];
}

export interface HarmonyResult {
  chords: ChordDraft[];
  /** Which of them are new. */
  fresh: boolean[];
  numerals: string[];
  cadence: string | null;
  /** Share of the melody, by length, that is made of notes of the chord under it. */
  fit: number | null;
}

/** Genres where a plain triad is the exception. */
const SEVENTHS: GenreId[] = ['jazz', 'rnb', 'lofi'];

interface State extends ChordShape { bonus: number; fixed?: boolean }

const keyOf = (c: ChordShape) => `${c.root}:${c.quality}:${c.bass ?? ''}`;

interface Vocabulary { states: State[]; moves: Set<string>; first: Set<string>; /** Roots of the genre's own four-chord ideas. */ ideas: number[][] }
const vocabulary = new Map<string, Vocabulary>();

/** Chords worth considering in this key and genre, and the moves the genre's own progressions make. */
function chordsFor({ tonic, mode, genre, complexity }: Key & Pick<HarmonyOptions, 'genre' | 'complexity'>): Vocabulary {
  const id = `${tonic}|${mode}|${genre}|${complexity}`;
  const hit = vocabulary.get(id);
  if (hit) return hit;
  const minorish = MODES[mode].minorish;
  const states = new Map<string, State>();
  const add = (c: ChordShape, bonus: number) => {
    const k = keyOf(c), was = states.get(k);
    if (!was || was.bonus < bonus) states.set(k, { root: c.root, quality: c.quality, bonus });
  };
  const steps = minorish ? MODES.minor.steps : MODES.major.steps;
  const roman = (t: string) => adaptToMode(parseRoman(t, tonic, steps), tonic, mode);
  /** Forms of one chord at this complexity, best first. */
  const forms = (c: Chord): Quality[] => {
    const home = pcOf(c.root - tonic) === 7;
    if (complexity === 'simple') return [genre === 'blues' ? c.quality : simplifyChord(c).quality];
    if (complexity === 'standard' && !SEVENTHS.includes(genre)) return [c.quality];
    if (complexity === 'standard' && c.quality === '') return [home ? '7' : 'maj7'];
    if (complexity === 'standard') return [c.quality === 'm' ? 'm7' : c.quality === 'dim' ? 'm7b5' : c.quality];
    if (QUALITIES[c.quality].intervals.length > 3) return [c.quality];
    if (c.quality === '') return home ? ['7', '9'] : ['maj7', 'add9', 'maj9'];
    if (c.quality === 'm') return ['m7', 'm9'];
    return c.quality === 'dim' ? ['m7b5'] : [c.quality];
  };
  const offer = (c: Chord, bonus: number) => forms(c).forEach((quality, i) => {
    // A raised seventh over a flat-seven chord would leave the key, so those keep their dominant colour.
    const scale = MODES[mode].steps.map((s) => (tonic + s) % 12);
    const q = quality === 'maj7' || quality === 'maj9' ? (scale.includes(pcOf(c.root + 11)) ? quality : 'add9') : quality;
    add({ root: c.root, quality: q }, bonus - i * 0.35);
  });

  for (const c of diatonicChords(tonic, mode)) {
    const degree = pcOf(c.root - tonic);
    offer(c, c.quality === 'dim' || c.quality === 'aug' ? -1.8 : !minorish && degree === 4 ? -0.4 : 0);
  }
  const pool: readonly string[] = minorish ? GENRES[genre].minor : GENRES[genre].major;
  const moves = new Set<string>(), first = new Set<string>(), ideas: number[][] = [];
  for (const line of pool) {
    const chords = line.split(' ').map(roman);
    ideas.push(chords.map((c) => c.root));
    chords.forEach((c, i) => {
      offer(c, 0.5);
      if (i === 0) first.add(String(c.root));
      moves.add(`${chords[(i + chords.length - 1) % chords.length].root}>${c.root}`);
    });
  }
  // A real dominant is needed for a strong close, even where the mode's own fifth chord is minor.
  if (!['mixolydian', 'dorian'].includes(mode)) offer(roman('V'), minorish ? 0.1 : 0.2);
  if (complexity !== 'simple') add({ root: pcOf(tonic + 7), quality: '7' }, 0.1);
  if (complexity === 'rich') {
    for (const c of diatonicChords(tonic, mode)) if (c.root !== tonic && c.quality !== 'dim') add({ root: pcOf(c.root + 7), quality: '7' }, -1.3);
    for (const t of minorish ? ['IV', 'bII'] : ['iv', 'bVI', 'bVII']) offer(parseRoman(t, tonic, steps), -0.5);
    add({ root: pcOf(tonic + 7), quality: '7sus4' }, -0.4);
  }
  const out = { states: [...states.values()], moves, first, ideas };
  if (vocabulary.size > 60) vocabulary.clear();
  vocabulary.set(id, out);
  return out;
}

const travel = new Map<string, number>();
/** Semitones the voices move in all, when each goes to the nearest note of the next chord. */
export function voiceMovement(a: ChordShape, b: ChordShape): number {
  const id = `${keyOf(a)}>${keyOf(b)}`;
  const hit = travel.get(id);
  if (hit !== undefined) return hit;
  const from = pianoVoicing(a), to = pianoVoicing(b, from);
  const v = to.reduce((n, x) => n + Math.min(...from.map((y) => Math.abs(y - x))), 0);
  if (travel.size > 20000) travel.clear();
  travel.set(id, v);
  return v;
}

// Interval the root moves up by, in semitones. Falling a fifth is the strongest move there is.
const ROOT_MOTION = [0, 0.1, 0.45, 0.1, 0.1, 1, -1, 0.5, 0.35, 0.45, 0.4, 0.2];

/** How much of the melody between two ticks belongs to a chord, by length, and how much rubs against it. */
export function melodyFit(melody: readonly NoteEvent[], start: number, end: number, chord: ChordShape, ts: TimeSignature) {
  const tones = new Set(chordPitchClasses(chord));
  let all = 0, inside = 0, clash = 0, plain = 0, plainIn = 0;
  for (const n of melody) {
    const from = Math.max(start, n.start), to = Math.min(end, n.start + n.dur);
    if (to <= from) continue;
    const w = (to - from) * (n.start >= start ? 1 + strength(n.start, ts) * 0.35 : 0.8);
    all += w; plain += to - from;
    if (tones.has(pcOf(n.pitch))) { inside += w; plainIn += to - from; }
    // A semitone above a chord tone is the one tension that sounds like a mistake when it is held.
    else if (tones.has(pcOf(n.pitch - 1))) clash += w;
  }
  return { score: all ? (inside - clash * 0.8) / all : 0, heard: plain, inside: plainIn, any: all > 0 };
}

/** Cut a gap at the bar lines, or every second one, or also in the middle of each bar. */
export function harmonicSlots(from: number, to: number, ts: TimeSignature, rhythm: HarmonicRhythm): { start: number; end: number }[] {
  const bar = barTicks(ts), middle = middleOf(ts);
  const cuts: number[] = [];
  for (let b = Math.floor(from / bar); b * bar < to; b++) {
    if (rhythm !== 'slow' || b % 2 === 0) cuts.push(b * bar);
    if (rhythm === 'fast' && middle !== null) cuts.push(b * bar + middle);
  }
  const edges = [from, ...cuts.filter((c) => c > from && c < to), to];
  // A leftover shorter than a quarter note joins its neighbour instead of flashing by.
  for (let i = edges.length - 2; i > 0; i--) if (edges[i + 1] - edges[i] < Math.min(PPQ, bar) || edges[i] - edges[i - 1] < Math.min(PPQ, bar)) edges.splice(i, 1);
  return edges.slice(1).map((end, i) => ({ start: edges[i], end }));
}

export function writeChords(existing: readonly Chord[], o: HarmonyOptions): HarmonyResult {
  const { tonic, mode, ts, genre, complexity, cadence, rhythm, melody } = o;
  const rand = seeded(o.seed);
  const words = chordsFor(o);
  const dominantRoot = pcOf(tonic + 7);

  // Everything that stays, with its place.
  let at = 0;
  const kept: { start: number; end: number; chord: Chord }[] = [];
  for (const chord of existing) {
    const start = at;
    at += Math.round(chord.beats * PPQ);
    if (chord.locked || start < o.range.start || at > o.range.end) kept.push({ start, end: at, chord });
  }
  interface Slot { start: number; end: number; keep?: Chord }
  const slots: Slot[] = [];
  let cursor = 0;
  for (const k of kept) {
    if (k.start > cursor) slots.push(...harmonicSlots(cursor, k.start, ts, rhythm));
    slots.push({ start: k.start, end: k.end, keep: k.chord });
    cursor = k.end;
  }
  const until = Math.max(o.until, kept.some((k) => k.chord.locked && k.end > o.until) ? ceilBar(cursor, ts) : 0);
  const trailing = cursor < until;
  if (trailing) slots.push(...harmonicSlots(cursor, until, ts, rhythm));
  if (!slots.length) return { chords: [], fresh: [], numerals: [], cadence: null, fit: null };

  const last = slots.length - 1;
  // The ending is only ours to choose when nothing that stays comes after what is written.
  const ending = trailing ? cadence : 'any';
  const fns = new Map<string, ChordFunction>();
  const fn = (c: ChordShape) => {
    const k = keyOf(c);
    let f = fns.get(k);
    if (!f) fns.set(k, f = chordFunction({ id: '', beats: 1, ...c }, tonic, mode));
    return f;
  };
  const isHome = (c: ChordShape) => c.root === tonic;
  const pullsHome = (c: ChordShape) => c.root === dominantRoot && fn(c) === 'dominant';

  // Each phrase starts from one of the genre's ideas. It is a leaning, not a template: the ending, the
  // chords that stay and the melody can all pull away from it.
  const ideas = [pick(words.ideas, rand), pick(words.ideas, rand)];
  const four = barTicks(ts) * 4;
  const lean = slots.map((s) => {
    const n = Math.floor(s.start / four), idea = ideas[n % 2];
    const within = slots.filter((x) => Math.floor(x.start / four) === n);
    return idea[within.indexOf(s) % idea.length];
  });

  const unary = (i: number, s: State) => {
    if (s.fixed) return 0;
    let v = s.bonus + (lean[i] === s.root ? 2 : 0);
    if (i === 0) v += (isHome(s) ? 1.4 : 0) + (words.first.has(String(s.root)) ? 0.9 : 0) - (fn(s) === 'secondary' ? 2 : 0);
    if (ending !== 'any') {
      if (i === last) v += ending === 'closed' ? (isHome(s) ? 6 : -14) : isHome(s) ? -14 : pullsHome(s) ? 3 : ['subdominant', 'dominant'].includes(fn(s)) ? 1.2 : -1.5;
      else if (i === last - 1 && ending === 'closed') v += pullsHome(s) ? (isMinorQuality(s.quality) ? 2.4 : 3.4) : isHome(s) ? -4 : SEVENTHS.includes(genre) ? -5 : fn(s) === 'subdominant' || fn(s) === 'dominant' || pcOf(s.root - tonic) === 10 ? 1.4 : -2;
    }
    // Home on every strong bar leaves nowhere to go.
    if (isHome(s) && i > 0 && i < last) v -= 0.7;
    if (melody) {
      const m = melodyFit(melody, slots[i].start, slots[i].end, s, ts);
      if (m.any) v += m.score * 7;
    }
    return v;
  };
  const seen = new Map<State, Map<State, number>>();
  /** The same moves are weighed for every slot, so each is worked out once. */
  const pair = (_i: number, a: State, b: State) => {
    let row = seen.get(a);
    if (!row) seen.set(a, row = new Map());
    let v = row.get(b);
    if (v === undefined) row.set(b, v = move(a, b));
    return v;
  };
  const move = (a: State, b: State) => {
    if (a.root === b.root) return genre === 'blues' ? -0.1 : a.quality === b.quality ? -1.7 : -1.1;
    const up = pcOf(b.root - a.root);
    let v = ROOT_MOTION[up] - voiceMovement(a, b) * 0.05;
    if (words.moves.has(`${a.root}>${b.root}`)) v += 1.2;
    const fa = fn(a), fb = fn(b);
    // A borrowed dominant only makes sense when it goes where it points.
    if (fa === 'secondary') v += up === 5 ? 1.6 : -4;
    if (fa === 'secondary' && fb === 'secondary') v -= 1.5;
    if (fa === 'dominant' && fb === 'tonic') v += 0.6;
    if (fa === 'subdominant' && fb === 'dominant') v += 0.5;
    if (fa === 'tonic' && fb === 'subdominant') v += 0.2;
    if (fa === 'dominant' && fb === 'subdominant' && !['rock', 'pop', 'blues', 'indie', 'folk'].includes(genre)) v -= 0.6;
    if (fa === 'borrowed' && fb === 'borrowed') v -= 0.2;
    return v;
  };
  const states = slots.map((s): State[] => (s.keep ? [{ ...s.keep, bonus: 0, fixed: true }] : words.states));
  const temperature = 0.75;
  let path = sampleChain(states, unary, pair, rand, temperature);

  // Songs come back to their opening idea: later four-bar phrases usually begin like the first one.
  const phrase = barTicks(ts) * 4;
  const twin = slots.map((s) => (s.start < phrase ? -1 : slots.findIndex((t) => t.start === s.start % phrase && t.end - t.start === s.end - s.start)));
  if (twin.some((t) => t >= 0) && rand() < 0.75) {
    const opening = path;
    const pinned = states.map((list, i) => (slots[i].start < phrase ? [opening[i]] : list));
    path = sampleChain(pinned, (i, s) => unary(i, s) + (twin[i] >= 0 && keyOf(opening[twin[i]]) === keyOf(s) && slots[i].start % phrase < phrase * 0.7 ? 2.8 : 0), pair, rand, temperature);
  }

  // Inversions that let the bass walk by step between two neighbours, as in C, G/B, Am.
  if (complexity !== 'simple') {
    const scale = MODES[mode].steps.map((s) => (tonic + s) % 12);
    path = path.map((c, i) => {
      const before = path[i - 1], after = path[i + 1];
      if (slots[i].keep || i === last - 1 || !before || !after || before.root === c.root || after.root === c.root) return c;
      const third = pcOf(c.root + (QUALITIES[c.quality].intervals[1] ?? 0));
      const near = (a: number, b: number) => { const d = pcOf(a - b); return d !== 0 && (d <= 2 || d >= 10); };
      const from = before.bass ?? before.root;
      return scale.includes(third) && near(from, third) && near(third, after.root) && !near(c.root, after.root) && [3, 4].includes(pcOf(third - c.root)) && rand() < (complexity === 'rich' ? 0.75 : 0.45) ? { ...c, bass: third } : c;
    });
  }

  const chords = slots.map((s, i): ChordDraft => {
    if (s.keep) return s.keep;
    const { root, quality, bass } = path[i];
    return { root, quality, ...(bass !== undefined && { bass }), beats: (s.end - s.start) / PPQ };
  });
  let fit: number | null = null;
  if (melody) {
    let heard = 0, inside = 0;
    slots.forEach((s, i) => { const m = melodyFit(melody, s.start, s.end, path[i], ts); heard += m.heard; inside += m.inside; });
    fit = heard ? inside / heard : null;
  }
  return {
    chords, fresh: slots.map((s) => !s.keep), numerals: path.map((c) => romanNumeral(c, tonic, mode)),
    cadence: detectCadence(chords.map((c) => ({ id: '', ...c })), tonic)?.name ?? null, fit,
  };
}
