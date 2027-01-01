// The neck of an instrument with frets: which shapes a hand can hold for a chord, and on which strings written
// notes are played. Strings are counted from the side of the thumb, as a strum meets them. What is heard of it
// (NotePlay.string) counts from the lowest sounding one, which is another order on a ukulele.
import { chordPitchClasses, QUALITIES, type Chord } from '../../music/theory';
import { TUNINGS } from '../../music/voicings';

export interface Board {
  id: string;
  /** Keys of the open strings, from the side of the thumb. A capo counts as the nut. */
  open: readonly number[];
  /** For each string, its place when they are ordered by pitch. */
  rank: readonly number[];
  /** Highest fret that is used. */
  top: number;
}
const boards = new Map<string, Board>();
export function boardOf(strings: readonly number[], capo = 0, top = 19): Board {
  const open = strings.map((s) => s + capo), id = `${open.join(',')}|${top - capo}`;
  let b = boards.get(id);
  if (!b) { const order = [...open].sort((a, c) => a - c); boards.set(id, b = { id, open, rank: open.map((o) => order.indexOf(o)), top: top - capo }); }
  return b;
}
export const GUITAR_TUNINGS = [
  { name: 'Standard', strings: TUNINGS.guitar.strings },
  { name: 'Drop D', strings: [38, 45, 50, 55, 59, 64] },
  { name: 'DADGAD', strings: [38, 45, 50, 55, 57, 62] },
  { name: 'Open G', strings: [38, 43, 50, 55, 59, 62] },
  { name: 'Half a step down', strings: TUNINGS.guitar.strings.map((s) => s - 1) },
] as const;
export const UKULELE_TUNINGS = [
  { name: 'High G', strings: TUNINGS.ukulele.strings },
  { name: 'Low G', strings: [55, 60, 64, 69] },
  { name: 'Baritone', strings: [50, 55, 59, 64] },
] as const;

/**
 * Fingers a shape takes. A first finger laid flat counts once, where no string under it is open or silent, and so
 * does one that lies over three or more neighbouring strings at the highest fret.
 */
export function fingersOf(frets: readonly number[]): number {
  let low = Infinity, held = 0, at = 0, from = -1, to = -1;
  frets.forEach((f) => { if (f > 0) { held++; low = Math.min(low, f); } });
  if (!held) return 0;
  frets.forEach((f, i) => { if (f === low) { at++; if (from < 0) from = i; to = i; } });
  const hi = Math.max(...frets), first = frets.indexOf(hi), last = frets.lastIndexOf(hi);
  let flat = hi > low && last - first >= 2 ? last - first : 0;
  for (let i = first; i <= last; i++) if (frets[i] !== hi) flat = 0;
  for (let i = from; i <= to; i++) if (frets[i] < low) return held - flat;
  return held - flat - at + 1;
}
export function spanOf(frets: readonly number[]): number {
  let lo = Infinity, hi = 0;
  for (const f of frets) if (f > 0) { lo = Math.min(lo, f); hi = Math.max(hi, f); }
  return hi ? hi - lo : 0;
}
/** Lowest fret that is held, or 0 when all strings are open. */
export const placeOf = (frets: readonly number[]): number => { let lo = Infinity; for (const f of frets) if (f > 0 && f < lo) lo = f; return lo === Infinity ? 0 : lo; };

// ---------- shapes for a chord that is only a name ----------

/** Kinds of shapes: with open strings, shapes that can be moved, small ones of four strings, and root with fifth. */
export const SHAPE_KINDS = ['Open strings', 'Barre', 'Small', 'Power'] as const;
/** A fret for each string, -1 where it is silent. */
export interface Hold { frets: readonly number[]; cost: number }

const holds = new Map<string, readonly Hold[]>();
const NAMED = (c: Pick<Chord, 'root' | 'quality' | 'bass'>) => `${c.root}|${c.quality}|${c.bass ?? ''}`;

/** Tones without which the chord is another one, in order of how readily a guitarist leaves the rest out. */
function needs(chord: Pick<Chord, 'root' | 'quality'>, strings: number): number[][] {
  const all = QUALITIES[chord.quality].intervals, pc = (list: readonly number[]) => [...new Set(list.map((i) => (chord.root + i) % 12))];
  const noFifth = all.length > 3 ? all.filter((i) => i !== 7) : all, highest = all.at(-1)!;
  const lean = noFifth.filter((i) => i === highest || i < 12), bare = lean.filter((i) => i !== 0);
  return [noFifth, lean, bare].filter((l, i, a) => l.length <= strings && (!i || l.length < a[i - 1].length)).map(pc);
}

/** Every shape for a chord that is worth holding, best first. Never empty: what cannot be held whole is made smaller. */
export function shapesFor(board: Board, chord: Pick<Chord, 'root' | 'quality' | 'bass'>, kind: number): readonly Hold[] {
  const key = `${board.id}|${kind}|${NAMED(chord)}`, known = holds.get(key);
  if (known) return known;
  const wanted = needs(chord, board.open.length);
  let out: Hold[] = [];
  if (kind === 3) out = search(board, chord, [...new Set([chord.root, (chord.root + (QUALITIES[chord.quality].intervals.find((i) => i >= 6 && i <= 8) ?? 7)) % 12])], null, 3);
  for (const wide of [3, 4]) for (const need of wanted) if (!out.length) out = search(board, chord, need, kind, wide);
  // In a strange tuning a big chord may have no such shape: then any kind, and at last only its bass and what fits.
  if (!out.length && kind) out = [...shapesFor(board, chord, 0)];
  if (!out.length) out = search(board, chord, [(chord.root + QUALITIES[chord.quality].intervals[1]) % 12], 0, 4);
  holds.set(key, out);
  return out;
}

/** `kind` null is a power chord: nothing but the tones of `need`, on the low strings. With four strings all of them sound, and the bass is left to others. */
function search(board: Board, chord: Pick<Chord, 'root' | 'quality' | 'bass'>, need: readonly number[], kind: number | null, wide: number): Hold[] {
  const { open } = board, n = open.length, round = n < 5, bass = chord.bass ?? chord.root, tones = new Set(kind === null ? [...need, bass] : chordPitchClasses(chord).concat(bass));
  const small = kind === 2 && n > 4, most = kind === null ? Math.min(3, n) : small ? 4 : n, least = kind === null ? 2 : Math.min(small ? 3 : 4, n), found: Hold[] = [], frets = new Array<number>(n).fill(-1);
  for (let w = 1; w <= Math.min(12, board.top - wide); w++) {
    const walk = (i: number, played: number, first: number) => {
      if (i === n) { if (played >= least) weigh(w, first); return; }
      const silent = i - first;
      // Silent strings: low ones, the one that the finger on the bass leans against, and high ones in small shapes.
      if (!round && (first < 0 ? i < n - least : played >= least && (small || kind === null || kind === 1) || kind !== null && silent === 1 && played === 1)) { frets[i] = -1; walk(i + 1, played, first); }
      if (played >= most || first >= 0 && frets[i - 1] < 0 && (silent > 2 || kind === null)) return;
      const tryFret = (f: number) => {
        const pc = (open[i] + f) % 12;
        if (!tones.has(pc) || first < 0 && !round && pc !== bass) return;
        frets[i] = f; walk(i + 1, played + 1, first < 0 ? i : first);
      };
      if (kind !== 1 && kind !== 2 || n < 5) tryFret(0);
      for (let f = w; f <= w + wide; f++) tryFret(f);
      frets[i] = -1;
    };
    const weigh = (from: number, first: number) => {
      const low = placeOf(frets);
      // Each shape is met once: in the window that begins at its lowest fret.
      if (low ? low !== from : from !== 1) return;
      const fingers = fingersOf(frets);
      if (fingers > 4) return;
      const heard = new Set<number>();
      let opens = 0, inner = 0, bassKey = Infinity;
      frets.forEach((f, i) => { if (f < 0) { if (i > first) inner++; return; } if (!f) opens++; heard.add((open[i] + f) % 12); bassKey = Math.min(bassKey, open[i] + f); });
      if (!need.every((p) => heard.has(p)) || !round && bassKey % 12 !== bass) return;
      const span = spanOf(frets);
      found.push({ frets: [...frets], cost: fingers * 0.5 + low * (kind === 1 || kind === 2 ? 0.2 : 0.38) + span * 0.25 + Math.max(0, span - 3) * 2 + first * (kind === null ? 1.2 : 0.3) + inner * (small || kind === null ? 0.2 : 0.7) - heard.size * 0.7 - opens * 0.45 - (small ? 0 : (n - first - inner) * 0.15) });
    };
    walk(0, 0, -1);
  }
  found.sort((a, b) => a.cost - b.cost);
  // The best of every place on the neck, so that there is always one near the hand.
  const count = new Map<number, number>();
  return found.filter((h) => { const at = placeOf(h.frets), c = count.get(at) ?? 0; count.set(at, c + 1); return c < 3; });
}

/** How far the hand goes from one shape to another. Fingers that stay where they are make it easier. */
export function moveBetween(a: readonly number[], b: readonly number[]): number {
  const from = placeOf(a), to = placeOf(b);
  let lifted = 0, kept = 0;
  b.forEach((f, i) => { if (f > 0) { if (a[i] === f) kept++; else lifted++; } });
  return (from && to ? Math.abs(from - to) * 0.45 : 0) + lifted * 0.12 - kept * 0.3;
}
/** The shape for a chord after another one. */
export function holdNext(list: readonly Hold[], before?: readonly number[]): Hold | undefined {
  let best: Hold | undefined, least = Infinity;
  for (const h of list) { const c = h.cost + (before ? moveBetween(before, h.frets) : 0); if (c < least - 1e-9) { least = c; best = h; } }
  return best;
}

// ---------- strings for notes that are written ----------

/** For each pitch its string, or -1 where the neck has none for it. */
export interface Fingering { strings: readonly number[]; frets: readonly number[]; cost: number }
const known = new Map<string, readonly Fingering[]>();

/** Ways to play these pitches at once, best first. Every pitch has a string of its own, as far as there are strings. */
export function fingerings(board: Board, pitches: readonly number[]): readonly Fingering[] {
  const key = `${board.id}|${pitches.join(',')}`, hit = known.get(key);
  if (hit) return hit;
  // Far more notes than strings, as a file can hold, would take every choice among them. The lowest and the highest get the strings.
  if (pitches.length > board.open.length + 2) {
    const places = [...new Map(pitches.map((p, i) => [p, i] as const).filter(([p]) => board.open.some((o) => p >= o && p - o <= board.top))).entries()].sort((a, b) => a[0] - b[0]).map(([, i]) => i);
    const some = places.length > board.open.length ? [places[0], ...places.slice(1 - board.open.length)] : places, spread = (l: readonly number[]) => { const all = pitches.map(() => -1); some.forEach((i, k) => { all[i] = l[k]; }); return all; };
    const few = some.length ? fingerings(board, some.map((i) => pitches[i])).map((f) => ({ strings: spread(f.strings), frets: spread(f.frets), cost: f.cost })) : [{ strings: spread([]), frets: spread([]), cost: 0 }];
    known.set(key, few);
    return few;
  }
  const { open, top } = board, n = open.length, out: Fingering[] = [], strings = pitches.map(() => -1), frets = pitches.map(() => -1), neck = new Array<number>(n).fill(-1);
  const fits = pitches.map((p) => open.flatMap((o, s) => (p >= o && p - o <= top ? [s] : [])));
  const walk = (i: number, without: number) => {
    if (i === pitches.length) {
      const span = spanOf(neck), at = placeOf(neck), fingers = fingersOf(neck);
      let crossed = 0;
      for (let k = 1; k < strings.length; k++) if (strings[k] >= 0 && strings[k - 1] >= 0 && board.rank[strings[k]] < board.rank[strings[k - 1]]) crossed++;
      out.push({ strings: [...strings], frets: [...frets], cost: at * 0.06 + Math.max(0, span - 2) * 0.4 + Math.max(0, span - 4) * 3 + Math.max(0, fingers - 4) * 4 + crossed * 0.8 });
      return;
    }
    for (const s of fits[i]) if (neck[s] < 0) { strings[i] = s; neck[s] = frets[i] = pitches[i] - open[s]; walk(i + 1, without); neck[s] = strings[i] = frets[i] = -1; }
    if (without) walk(i + 1, without - 1);
  };
  // Notes below the neck, and more notes than strings, are played all the same: they only have no string.
  for (let without = Math.max(fits.filter((f) => !f.length).length, pitches.length - n, 0); !out.length; without++) walk(0, without);
  out.sort((a, b) => a.cost - b.cost);
  if (out.length > 48) out.length = 48;
  if (known.size > 4000) known.clear();
  known.set(key, out);
  return out;
}
