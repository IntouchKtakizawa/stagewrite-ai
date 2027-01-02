// The idea that a tune is made of. It is a rhythm of two bars and the way it goes up and down in steps, without
// pitches of its own. Put on a chord it becomes notes, and on another chord it is still heard as the same idea.
// A tune says it, changes its end, moves it, breaks a piece off and comes to rest. Many ideas are tried for each
// song, and a critic that knows what is easy to sing throws most of them away.
import type { NoteDraft } from '../compose/line';
import { pickWeighted, type Rand } from '../compose/random';
import { chordAt, chordScale, pcOf, pitchesIn, tonesOf, type Key, type Span } from '../compose/scale';
import { MODES } from '../theory';
import { S } from './place';

/** Families of rhythm. Each style sings in one of them. */
export type Tune = 'night' | 'soul' | 'jazz' | 'pop' | 'long' | 'dance';

/** Two bars in sixteenths: x a note, = it holds on, . silence. */
export const RHYTHMS: Record<Tune, readonly string[]> = {
  night: [
    'x==x==x=======..x==x==x=======..', 'x===x===x=======....x=x=x=======', '....x=x=x=====..x===x===x=======', 'x=x=x=====x=x=======............', 'x=====x=x=======x=====x=x=x=====',
    'x==x==x=x=x=======......x=x=x===', 'x=======x==x==x=x===============', '..x=x=x=x=======..x=x=x=x=======', 'x==x==x==x==x=x=x===============', 'x===========x=x=x===============', 'x=x=..x=x=..x=x=x===============',
  ],
  soul: [
    '......x=x=======........x=======', 'x=======......x=x===============', '..x=xxx=x=x=x===..x=xxx=x=x=x===', 'x=x=xxx=x===x=x=x=x=x=======x=x=',
    '..x=x===x=====......x=x=x=======', 'x===..x=x=x===......x=x=x===x===', '......x=x==x========x=x=x=======', 'x=====x=x=x===x=========........', '..x=xxx===x=======..x=x=x=======', 'x=x=x=====..x=x=x===============',
    '....x==x=x=====.....x=x=xx======', 'x=======..x=x=x=x=======........', '..x=x=x===x=x===x=======........', '......x=x=x=x=======..x=x=======',
  ],
  jazz: [
    '....x=x=x=.xx===....x=x=x=======', 'x=.xx===....x=.xx=======........', '..x=x=.xx=x===....x=x===........', 'x=x=x=.x........x=x=x=.x==......', '......x=x=x=x=x=x=====..........', 'x=====x=..x=x===x=......x=x=....',
    '..x=x=x=x=x=..x=x=======........', '....x===x=x=x===x=======........',
  ],
  pop: [
    'x=x=x=x==x======x=x=x=x==x======', 'x===x=x=x===x===x===x=x=x=======', 'x==x==x=x===x===x==x==x=x=======', '..x=x=x=x===x=x=x=======........', 'x=x=x===x=x=x===x=x=x=x=x=======', 'x=======x=x=x===x===============',
    'x==x==x==x==x=x=x=======........', 'x===x===x==x==x=x===============', '....x=x=x=x=x=======x=x=x=======', 'x=====x=x=x=x===x=======........',
  ],
  long: [
    'x===============x===============', 'x===x=x=x=======x===x=x=x=======', 'x=x=x===x===x===x=x=x===========', 'x===x===x=x=x===x===x===x=======',
    'x===========x===x===============', 'x=======x=======x===============', 'x===========x=x=x===========....', 'x=====x=x=======x===========....', 'x===x===x===============x===x===', 'x=======x===x===x=======x=======',
    'x===x=======x===x===============', '........x===x===x===============',
  ],
  dance: [
    'x==x==x=x==x==x=x==x==x=========', 'x==x==x==x==x===x==x==x==x======', 'x=.xx=.xx=..x===x=.xx=.xx=======', 'x===x==x==x=x===x===x==x========', 'x=x=..x=x=..x=x=x=x=..x=x=======', '..x=..x=..x=x===..x=..x=x=======',
    'x=====x=====x===x=====x=x=======',
  ],
};

interface Hit { /** Sixteenths from the start of the idea, and how long it sounds. */ at: number; len: number }
export interface Motif { hits: readonly Hit[]; /** Steps on the ladder of notes from the first one. */ steps: readonly number[] }

export const readRhythm = (text: string): Hit[] => [...text].flatMap((c, at) => { if (c !== 'x') return []; let len = 1; while (text[at + len] === '=') len++; return [{ at, len }]; });

export type Way = 'arch' | 'rise' | 'fall' | 'wave' | 'level';
/** Where a line wants to be, in steps, after this share of its way. */
const WISH: Record<Way, (x: number) => number> = { arch: (x) => Math.sin(x * Math.PI) * 3, rise: (x) => x * 3.5, fall: (x) => -x * 3.5, wave: (x) => Math.sin(x * Math.PI * 2) * 2, level: () => 0 };

/** A new idea. `busy` is 0..1. */
export function newMotif(tune: Tune, busy: number, way: Way, r: Rand, answer = false): Motif {
  const want = 2.5 + busy * 8, hits = readRhythm(pickWeighted(RHYTHMS[tune], (t) => Math.exp(-Math.abs(readRhythm(t).length - want) * 0.95) * (answer && t[0] !== 'x' ? 2 : 1), r));
  const steps = [0], end = hits.at(-1)!.at || 1;
  let leapt = 0;
  for (let i = 1; i < hits.length; i++) {
    const rest = hits[i].at - hits[i - 1].at - hits[i - 1].len > 0, goal = WISH[way](hits[i].at / end), now = steps[i - 1];
    // After a leap a voice turns back by a step. After a breath it may begin anywhere.
    const moves = leapt ? [-Math.sign(leapt), -Math.sign(leapt) * 2, 0] : rest ? [-3, -2, -1, 0, 1, 2, 3] : [-4, -3, -2, -1, 0, 1, 2, 3, 4];
    const d = pickWeighted(moves, (m) => [1.1, 3, 1.3, 0.55, 0.3][Math.abs(m)] * Math.exp(-Math.abs(now + m - goal) * 0.5), r);
    steps.push(now + d); leapt = Math.abs(d) >= 3 ? d : 0;
  }
  return { hits, steps };
}

// ---------- what can be done with it ----------

const cut = (m: Motif, keep: (h: Hit, i: number) => boolean): Motif => { const at = m.hits.map((_, i) => i).filter((i) => keep(m.hits[i], i)); return { hits: at.map((i) => m.hits[i]), steps: at.map((i) => m.steps[i]) }; };
/** Its first bar alone, with the other one empty. */
export const fragment = (m: Motif): Motif => { const part = cut(m, (h) => h.at < 16); return part.hits.length > 1 ? { ...part, hits: part.hits.map((h) => ({ ...h, len: Math.min(h.len, 16 - h.at) })) } : m; };
/** The same beginning with its last notes turned the other way. */
export const turned = (m: Motif): Motif => { const n = m.steps.length, from = Math.max(1, n - Math.min(3, Math.ceil(n / 3))), pivot = m.steps[from - 1]; return { ...m, steps: m.steps.map((s, i) => (i < from ? s : pivot - (s - pivot))) }; };
/** The first bar, and then one long note. */
export const closing = (m: Motif): Motif => { const head = cut(m, (h) => h.at < 14), last = head.steps.at(-1) ?? 0; return { hits: [...head.hits.map((h) => ({ ...h, len: Math.min(h.len, 16 - h.at) })), { at: 16, len: 12 }], steps: [...head.steps, last + (last > 0 ? -1 : last < 0 ? 1 : 0)] }; };
/** Twice as slow. Its first bar fills both. */
export const slower = (m: Motif): Motif => { const head = cut(m, (h) => h.at < 16); return { ...head, hits: head.hits.map((h) => ({ at: h.at * 2, len: Math.min(h.len * 2, 32 - h.at * 2) })) }; };
/** Upside down. */
export const mirrored = (m: Motif): Motif => ({ ...m, steps: m.steps.map((s) => -s || 0) });

/** One stretch of two bars of a tune. */
export interface Unit { say: Motif | null; /** Steps that the idea is moved by. */ shift?: number; /** It comes to rest at its end. */ rest?: boolean }

// ---------- as notes ----------

export interface Stage {
  key: Key;
  spans: readonly Span[];
  /** Length in ticks, and of one bar. */
  ticks: number;
  bar: number;
  low: number;
  high: number;
  /** Near which pitch the idea begins. */
  home: number;
  /** Five notes to the octave, which is how most of these styles sing. */
  five: boolean;
}

/** Chord notes that no other chord note rubs against from a semitone below. */
const stable = (t: Set<number>): Set<number> => { const s = new Set([...t].filter((p) => !t.has(pcOf(p - 1)))); return s.size >= 2 ? s : t; };
const nearest = (list: readonly number[], to: number) => list.reduce((a, b) => (Math.abs(b - to) < Math.abs(a - to) ? b : a));

/** The notes that a tune may use over a chord, from low to high. */
function ladderOf(stage: Stage, tick: number): number[] {
  const { key } = stage, chord = chordAt(stage.spans, tick), scale = chordScale(chord, key), tones = [...tonesOf(chord, key)];
  const five = stage.five ? new Set([...(MODES[key.mode].minorish ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9]).map((x) => pcOf(key.tonic + x)).filter((p) => scale.has(p)), ...tones.slice(0, 3)]) : scale;
  return pitchesIn(five.size >= 4 ? five : scale, stage.low - 4, stage.high + 4);
}

/** Ideas in a row as notes of this harmony. */
export function sing(units: readonly Unit[], stage: Stage): NoteDraft[] {
  const out: NoteDraft[] = [], long = 2 * stage.bar;
  let home = stage.home;
  units.forEach(({ say, shift = 0, rest }, u) => {
    const from = u * long;
    if (!say || from >= stage.ticks) return;
    const first = tonesOf(chordAt(stage.spans, from + say.hits[0].at * S), stage.key), starts = pitchesIn(first, stage.low, stage.high);
    // The idea begins on the note of the chord that is closest to where it began before.
    if (starts.length) home = nearest(starts, u ? home * 0.6 + stage.home * 0.4 : stage.home);
    say.hits.forEach((h, i) => {
      const start = from + h.at * S, last = i === say.hits.length - 1;
      if (h.at * S >= long || start >= stage.ticks) return;
      const ladder = ladderOf(stage, start), at = ladder.indexOf(nearest(ladder, home));
      let pitch = ladder[Math.min(ladder.length - 1, Math.max(0, at + say.steps[i] + shift))];
      // What is long or falls on a strong beat rests on the chord. The rest passes by.
      if (start % 960 === 0 || h.len >= 4 || (rest && last)) { const tones = stable(tonesOf(chordAt(stage.spans, start), stage.key)), chord = pitchesIn(rest && last && tones.has(stage.key.tonic) ? new Set([stage.key.tonic]) : tones, stage.low - 3, stage.high + 3); if (chord.length) pitch = nearest(chord, pitch); }
      while (pitch > stage.high + 3) pitch -= 12;
      while (pitch < stage.low - 3) pitch += 12;
      const dur = Math.min(h.len * S, long - h.at * S, stage.ticks - start);
      out.push({ start, dur, pitch, vel: 84 + (i === 0 ? 5 : 0) + (start % 960 === 0 ? 5 : start % 480 === 0 ? 2 : -5) + Math.min(6, h.len) - (last && !rest ? 4 : 0) });
    });
  });
  // A long note is not held into a chord that it rubs against.
  return out.map((n) => { const clash = stage.spans.find((s) => s.start > n.start && s.start < n.start + n.dur && (!chordScale(s.chord, stage.key).has(pcOf(n.pitch)) || tonesOf(s.chord, stage.key).has(pcOf(n.pitch - 1)))); return clash ? { ...n, dur: clash.start - n.start } : n; });
}

/** How good a line is to sing and to remember. Higher is better. */
export function judge(notes: readonly NoteDraft[], stage: Stage): number {
  if (notes.length < 3) return -20;
  const p = notes.map((n) => n.pitch), top = Math.max(...p), range = top - Math.min(...p);
  let score = -Math.max(0, range - 14) * 0.6 - Math.max(0, 5 - range) * 0.8, stay = 0, same = 0;
  for (let i = 1; i < p.length; i++) {
    const d = p[i] - p[i - 1], a = Math.abs(d), breath = notes[i].start - notes[i - 1].start - notes[i - 1].dur >= 2 * S;
    if (!d) { same++; if (++stay > 2) score -= 1; } else stay = 0;
    if (breath) continue;
    if (a > 9) score -= 1.6; else if (a === 6) score -= 1.2; else if (a >= 5 && i + 1 < p.length) { const then = p[i + 1] - p[i]; if (Math.sign(then) === Math.sign(d) && Math.abs(then) > 2) score -= 0.9; }
  }
  score -= Math.max(0, same / (p.length - 1) - 0.35) * 6;
  // One highest place, and rather late than early.
  const peaks = notes.filter((n) => n.pitch === top);
  score += (peaks.length <= 2 ? 1 : 0) + (peaks[0].start >= stage.ticks * 0.3 ? 0.6 : 0);
  for (const n of notes) if (n.dur >= 3 * S && !tonesOf(chordAt(stage.spans, n.start), stage.key).has(pcOf(n.pitch))) score -= 0.35;
  const end = notes.at(-1)!.pitch;
  return score + (pcOf(end) === stage.key.tonic ? 0.8 : 0) - Math.abs(p.reduce((a, b) => a + b, 0) / p.length - stage.home) * 0.12;
}
