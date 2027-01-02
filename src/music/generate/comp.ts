// How chords are played. A figure is four bars written out for the hands that play it, and not a stamp that is put
// down every bar: some strokes are left out, some come before the beat and already belong to the next chord, and the
// fourth bar leads back to the first. Keys have two hands. A guitar has six strings, a shape that fingers can hold
// and a hand that goes down and up. Everything is written as ordinary notes.
import { boardOf, GUITAR_TUNINGS, holdNext, shapesFor, UKULELE_TUNINGS } from '../../audio/performance/fretboard';
import { getPreset, isPreset } from '../../audio/instruments/presets';
import { infoOf } from '../../audio/library/catalogue';
import type { NoteDraft } from '../compose/line';
import { sampleChain } from '../compose/random';
import { chordScale, pcOf, pitchesIn, tonesOf, type Span } from '../compose/scale';
import { QUALITIES } from '../theory';
import type { Patch } from '../../state/schema';
import { choose, clamp, isPeak, rand, S, touch, type Ctx, type Place } from './place';

// ---------- who plays ----------

export type Hand = 'keys' | 'guitar' | 'ukulele' | 'bowed' | 'blown' | 'struck' | 'organ' | 'synth';
/** What kind of player a sound needs. */
export function handOf(patch: Patch | undefined | null): Hand {
  if (patch?.type === 'samples') {
    const f = infoOf(patch.set)?.family;
    return f === 'guitar' ? 'guitar' : f === 'ukulele' ? 'ukulele' : f === 'strings' ? 'bowed' : f === 'brass' || f === 'woodwind' ? 'blown' : f === 'mallet' || f === 'bell' || f === 'harp' ? 'struck' : f === 'organ' ? 'organ' : 'keys';
  }
  const id = patch?.type === 'synth' ? patch.preset : undefined;
  if (!id || !isPreset(id)) return 'synth';
  const { category } = getPreset(id);
  if (id === 'ukulele') return 'ukulele';
  if (category === 'Guitars') return /^gtr-/.test(id) ? 'guitar' : 'struck';
  if (category === 'Keyboards') return id.startsWith('organ') ? 'organ' : 'keys';
  if (category === 'Orchestral') return id.startsWith('strings') || ['violin', 'viola', 'cello', 'contrabass'].includes(id) ? 'bowed' : 'blown';
  return category === 'Drums and Percussion' ? 'struck' : 'synth';
}

// ---------- figures ----------

/**
 * Right hand: X x s the whole chord, loud, normal and soft. t its highest note, u the two highest, i all but the
 * highest, a digit one note counted from the lowest, n the chord that comes next, struck early.
 * Left hand: r the root, R the root and its octave, f the fifth, t the tenth, v the root with the seventh, c root and fifth.
 * = holds on, . silence.
 */
interface Figure { r: readonly string[]; l?: readonly string[]; /** Notes ring on over each other until the chord changes. */ ring?: boolean; /** Strokes are short. */ dry?: boolean }
export const FIGURES = {
  held: { r: ['x==============='], l: ['R==============='] },
  swell: { r: ['x===============', 'x===============', 'x===============', 'x=======x======='], l: ['c==============='] },
  ballad: { r: ['x=======u===t===', 'x=======x=======', 'x=======u===t===', 'x===u===x===t=t='], l: ['r=======f=======', 'r=======f===t===', 'r=======f=======', 'r=======r===f==='] },
  drift: { r: ['..1=2=3=4=======', '..1=2=3=2=======', '..1=2=3=4===3===', '..1=2=3=========' ], l: ['r==============='], ring: true },
  three: { r: ['1==2==3=1==2==3=', '1==2==4=3=======', '1==2==3=1==2==3=', '1==2==4=3===2==='], l: ['r===============', 'r=======f======='], ring: true },
  lonely: { r: ['x=======....t===', 'u=======........', 'x=======....t=t=', 'u===t===........'], l: ['R==============='] },
  bells: { r: ['1===3===2===4===', '1===3===2=======', '1===3===2===5===', '4===3===2======='], l: ['r==============='], ring: true },
  nocturne: { r: ['....u===....u===', '....u===..t=u===', '....u===....u===', '....u===t=t=t==='], l: ['r=======f=======', 'r=======t=======', 'r=======f=======', 'r=======f===t==='] },
  rhodes: { r: ['X=====..s.x====.', '..x=..x=====....', 'X=====..s.x=..t=', '..x=s.x===t=x=n='], l: ['v=====....v=====', 'v=========r=....', 'v=====....v=====', 'v===..v=..r=..r='] },
  velvet: { r: ['X==x======..x===', '....x==x====....', 'X==x======..t=t=', '..x=..x=..x=..n='], l: ['r=====v===......', 'r=======..r=....', 'r=====v===......', 'r=======r===r==='] },
  latenight: { r: ['....x=======s===', '....x=====..t=t=', '....x=======s===', '..s=x=====x===n='], l: ['v=======....r===', 'v===========....', 'v=======....r===', 'v=======r=======' ] },
  pocket: { r: ['X=....x=..s=....', '..x=......x=..s=', 'X=....x=..s=....', '..x=..s=..x=..n='], l: ['r===......r=....', 'r=========......', 'r===......r=....', 'r=======r=r=....'], dry: true },
  chop: { r: ['X=====......x=..', '........x=.sx===', 'X=====......x=..', '....s=..x=.xx=n='], l: ['r=====......r=..', 'r=======........', 'r=====......r=..', 'r=======r=......'] },
  window: { r: ['x=======..s=====', '......x=====t=t=', 'x=======..s=====', '..1=2=3=4======='], l: ['r=======f=======', 'r==============='] },
  push: { r: ['X=====x===x=====', 'x=====x===x=....', 'X=====x===x=====', 'x=====x===x=..n='], l: ['R=====r===r=====', 'R=====r===r=....'] },
  quarters: { r: ['X===x===x===x===', 'X===x===x===x=t=', 'X===x===x===x===', 'X===x===x=x=t=t='], l: ['R===============', 'R=======r======='] },
  eighths: { r: ['X=s=x=s=X=s=x=s=', 'X=s=x=s=X=s=x=t=', 'X=s=x=s=X=s=x=s=', 'X=s=x=s=x=x=t=t='], l: ['R==============='] },
  anthem: { r: ['X==x==x=..x=x===', 'X==x==x=======..', 'X==x==x=..x=x===', 'X==x==x=..x=x=n='], l: ['R=====r=....r===', 'R==============='] },
  house: { r: ['x=.x=.x=..x=.x=.', '..x=.x=.x=..x=..', 'x=.x=.x=..x=.x=.', '..x=.x=.x=..x=n='], dry: true },
  offbeat: { r: ['..x=..x=..x=..x=', '..x=..x=..x=.xx=', '..x=..x=..x=..x=', '..x=..x=.x.x..n='], dry: true },
  deep: { r: ['...x=.....x=....', '...x=.........x=', '...x=.....x=....', '...x=...x=....n='], dry: true },
  dub: { r: ['..x.............', '..x......x......', '..x.............', '..x..x..........'], dry: true },
  gate: { r: ['X.s.x.s.X.s.x.s.', 'X.s.x.s.X.x.s.x.'], dry: true },
  hits: { r: ['X...............', '......x.........', 'X...............', '......x...x.x...'], l: ['R...............', '......r.........', 'R...............', '......r...r.r...'], dry: true },
  stabs: { r: ['X=....x=......s=', 'X=....x=..x=....', 'X=....x=......s=', 'X=....x=..x=x=..'], l: ['R=....r=........', 'R=....r=..r=....'], dry: true },
  ostinato: { r: ['1=2=3=2=1=2=3=2=', '1=2=3=2=1=2=4=3=', '1=2=3=2=1=2=3=2=', '1=2=3=4=3=2=1=2='], l: ['R==============='] },
  march: { r: ['X===x.x.x===x.x.', 'X===x.x.x===x.x.', 'X===x.x.x===x.x.', 'X===x.x.x.x.x.x.'], l: ['R===r.r.r===r.r.'] },
  comping: { r: ['x=.s..x===..s=..', '....x=.s..x=====', 'x=.s..x===..s=..', '..x=..s=x===..n='], l: ['r===========....', 'r=======f=======' ] },
  uneven: { r: ['x====...x==.....', 'x=======..x==...', 'x====...x==.....', '..x==.x==...x==.'], l: ['r===============' ] },
} satisfies Record<string, Figure>;
export type FigureId = keyof typeof FIGURES | 'riff';

/**
 * Six strings. b the lowest string of the shape, m the one above it, 1 to 4 strings counted from the highest,
 * p the lowest and the highest together. X x a stroke down, u one up over the high strings, d a stroke on damped
 * strings, n a stroke of the next chord, struck early. Picked notes ring on, strokes last as long as they are written.
 */
export const PICKING = {
  roll: { r: ['b=3=2=1=m=3=2=1=', 'b=3=2=1=m=3=2===', 'b=3=2=1=m=3=2=1=', 'b=3=2=1=2=3=2===' ] },
  travis: { r: ['p===m=2=b=3=m=1=', 'b=2=m=3=b=1=m===', 'p===m=2=b=3=m=1=', 'b=2=m=3=b=1=2=3='] },
  slowroll: { r: ['b==3==2=1=======', 'b==3==2=1===2===', 'b==3==2=1=======', 'b==3==2=1=2=3==='] },
  tresillo: { r: ['b==2==1=m==2==1=', 'b==2==1=3=======', 'b==2==1=m==2==1=', 'b==2==1=2=1=3==='] },
  lament: { r: ['p=======3=2=1===', 'p===========2=1=', 'p=======3=2=1===', 'p=====2=1=2=3==='] },
  duet: { r: ['b===u===..3=2=1=', 'b===u=======....', 'b===u===..3=2=1=', 'b===u===1=2=1=n='] },
  neo: { r: ['x=====.d..u===..', '..3=2=1===u=....', 'x=====.d..u===..', '..3=2=1=..u=..n='] },
  chank: { r: ['X=.d..u=.d..x=..', 'X=.d..u=.d.ux=u=', 'X=.d..u=.d..x=..', 'X=.d..u=x=u=..n='] },
  strum: { r: ['X===x=u=..u=x=u=', 'X===x=u=..u=x===', 'X===x=u=..u=x=u=', 'X===x=u=x=u=x=u='] },
  campfire: { r: ['X=======x===u===', 'X=======x===x=u=', 'X=======x===u===', 'X=======x=u=x=u='] },
  ringing: { r: ['X===============', 'X===========u===', 'X===============', 'X=======x===u==='] },
  straight: { r: ['X=x=x=x=X=x=x=x=', 'X=x=x=x=X=x=x=u=', 'X=x=x=x=X=x=x=x=', 'X=x=x=x=X=u=x=u='] },
  jazzcomp: { r: ['X===.d..x===....', '..x=....x=====..', 'X===.d..x===....', '..x=..u=x===..n='] },
} satisfies Record<string, Figure>;
export type PickingId = keyof typeof PICKING;

/** What a guitarist makes of a figure that was meant for keys. */
const INSTEAD: Partial<Record<FigureId, PickingId>> = { held: 'ringing', swell: 'ringing', ballad: 'lament', drift: 'slowroll', three: 'tresillo', lonely: 'lament', bells: 'slowroll', nocturne: 'slowroll', rhodes: 'neo', velvet: 'duet', latenight: 'duet', pocket: 'chank', chop: 'jazzcomp', window: 'duet', push: 'strum', quarters: 'campfire', eighths: 'straight', anthem: 'strum', house: 'chank', offbeat: 'chank', deep: 'chank', dub: 'ringing', gate: 'straight', hits: 'ringing', stabs: 'chank', ostinato: 'roll', march: 'straight', comping: 'jazzcomp', uneven: 'lament', riff: 'slowroll' };
/** Bows and breath hold chords, or strike them together. */
const TOGETHER: Partial<Record<FigureId, FigureId>> = { ballad: 'swell', drift: 'held', three: 'held', lonely: 'held', bells: 'held', nocturne: 'swell', rhodes: 'swell', velvet: 'swell', latenight: 'held', window: 'held', comping: 'held', pocket: 'stabs', chop: 'stabs', eighths: 'march', quarters: 'march', riff: 'held', ostinato: 'march', uneven: 'held' };

const isPicking = (x: string): x is PickingId => x in PICKING;

// ---------- what the right hand holds ----------

/** Close positions of a chord around the middle of the hand, and the same with the second voice from the top dropped. */
function positions(span: Span, place: Place, low: number, high: number, most: number, rootless: boolean): number[][] {
  const c = span.chord, all = [...tonesOf(c, place.key)], root = pcOf(c.root), fifth = pcOf(c.root + 7);
  let pcs = all;
  // The left hand and the bass have the root. With more notes than fingers the fifth goes next.
  if (rootless && pcs.length > 3) pcs = pcs.filter((p) => p !== root);
  if (pcs.length > most) pcs = pcs.filter((p) => p !== fifth);
  if (pcs.length > most) pcs = pcs.filter((p) => p !== root);
  // Of a rich chord the third, the seventh and the colour on top are what is heard.
  if (pcs.length > most) pcs = [...pcs.slice(0, 2), ...pcs.slice(2).slice(-(most - 2))];
  const out: number[][] = [];
  for (const bottom of pitchesIn(new Set(pcs), low, high - 5)) {
    const v = pcs.map((p) => bottom + pcOf(p - bottom)).sort((a, b) => a - b);
    if (v.at(-1)! > high) continue;
    out.push(v);
    if (v.length >= 4 && v.at(-2)! - 12 >= low) out.push([v.at(-2)! - 12, ...v.filter((_, i) => i !== v.length - 2)]);
  }
  return out.length ? out : [pitchesIn(new Set(pcs), low - 6, high + 6).slice(0, 3)];
}

/** One position for each chord, so that the highest voice sings and no voice jumps. What comes back is held as it was the first time. */
export function voicings(spans: readonly Span[], place: Place, middle: number, most: number, rootless: boolean, seed: number): number[][] {
  // The round that the harmony goes, in chords.
  const name = (s: Span) => `${s.chord.root}|${s.chord.quality}|${s.chord.bass ?? ''}|${s.end - s.start}`, names = spans.map(name);
  let round = spans.length;
  for (let n = 1; n <= spans.length / 2; n++) if (names.every((x, i) => i < n || x === names[i - n])) { round = n; break; }
  const some = spans.slice(0, round), states = some.map((s) => positions(s, place, middle - 11, middle + 11, most, rootless)), mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const held = sampleChain(states, (i, v) => {
    // Seconds at the bottom of a chord sound like a mistake, and at the top they hide the melody.
    const mud = (v[1] !== undefined && v[1] - v[0] <= 2 && v[0] < 58 ? 4 : 0) + v.reduce((n, x, k) => n + (k && x - v[k - 1] === 1 ? 4 : 0), 0);
    return -(((mean(v) - middle) / 4.5) ** 2) - mud + (some[i].chord.root === pcOf(v.at(-1)!) ? -0.3 : 0);
  }, (_i, a, b) => {
    const top = Math.abs(a.at(-1)! - b.at(-1)!), far = (top > 4 ? top * 1.6 : top) + Math.abs(a[0] - b[0]) * 0.6, parallel = a.length === b.length && a[0] !== b[0] && a.every((p, k) => b[k] - p === b[0] - a[0]);
    return -far * 0.35 - (parallel ? 1.4 : 0) + (top > 0 && top <= 2 ? 0.5 : 0);
  }, rand(seed, 'voicing'), 0.35);
  return spans.map((_, i) => held[i % round]);
}

const SEVENTHS = [10, 11, 9, 7];
/** What the left hand plays, in the octave below the middle. */
function left(c: string, span: Span, place: Place, deep: boolean): number[] {
  const { chord } = span, bass = pcOf(chord.bass ?? chord.root), low = deep ? 36 : 41, root = low + pcOf(bass - low), tones = QUALITIES[chord.quality].intervals, has = (i: number) => tones.includes(i) && chord.bass === undefined;
  const scale = chordScale(chord, place.key), over = (i: number) => (scale.has(pcOf(root + i)) ? root + i : root + 12);
  switch (c) {
    case 'R': return deep ? [root, root + 12] : [root];
    case 'f': return [has(7) ? root + 7 : has(6) ? root + 6 : over(7)];
    case 't': return [has(4) ? root + 16 : has(3) ? root + 15 : root + 12];
    case 'c': return [root, has(7) ? root + 7 : root + 12];
    case 'v': { const i = SEVENTHS.find((x) => has(x)); return i === undefined || root + i < 48 ? [root] : [root, root + i]; }
    default: return [root];
  }
}

const LOUD: Record<string, number> = { X: 96, x: 86, s: 62, t: 80, u: 76, i: 70, n: 90, r: 82, R: 88, f: 70, v: 76, c: 80 };

/** No key is struck while it is held, and nothing reaches over the end. */
export function tidy(notes: NoteDraft[], end: number): NoteDraft[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch), next = new Map<number, number>(), out: NoteDraft[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const n = sorted[i], until = Math.min(end, next.get(n.pitch) ?? end);
    if (until - n.start < 20 || n.start < 0) continue;
    next.set(n.pitch, n.start);
    out.push({ ...n, dur: Math.round(Math.min(n.dur, until - n.start)) });
  }
  return out.reverse();
}

// ---------- the player ----------

interface Task { figure: FigureId | PickingId; spans: readonly Span[]; /** Nobody else has the bass here. */ alone: boolean; middle: number; most: number; hand: Hand; kind: number; /** Steps of the place that are played, from one up to another. */ from: number; to: number }

function onKeys(ctx: Ctx, place: Place, seed: number, t: Task, name: keyof typeof FIGURES): NoteDraft[] {
  const fig: Figure = FIGURES[name], { spans, from, to: steps } = t, stop = Math.min(place.ticks, steps * S), bar = place.bar / S, out: NoteDraft[] = [], low = t.hand === 'synth' || t.hand === 'struck';
  const hold = voicings(spans, place, t.middle, t.most, !low || ctx.plays('bass', place), seed), at = (k: number) => Math.max(0, spans.findLastIndex((s) => s.start <= k * S));
  const read = (lines: readonly string[], k: number) => { const line = lines[Math.floor(k / bar) % lines.length]; return line[k % bar] ?? '='; };
  const play = (lines: readonly string[], isLeft: boolean) => {
    let early = -1;
    for (let k = from; k < steps; k++) {
      let c = read(lines, k), i = at(k);
      // A figure that takes over has nothing ringing yet, so it strikes at once.
      const fresh = k > 0 && (spans[i].start === k * S || k === from);
      // The chord was struck before the beat already, and is still held.
      if (early === i && fresh) { early = -1; if (c !== '.') continue; }
      if (c === '=' && fresh) c = isLeft ? 'r' : fig.ring ? '1' : 's';
      if (c === '.' || c === '=') continue;
      if (c === 'n') { if (i + 1 < spans.length && spans[i + 1].start <= (k + 3) * S && spans[i + 1].start < stop) { i++; early = i; } else c = 's'; }
      let len = 1;
      while (k + len < steps && ((read(lines, k + len) === '=' && !(spans[at(k + len)].start === (k + len) * S && at(k + len) !== i)) || (early === i && at(k + len) <= i && k + len < k + 8 && read(lines, k + len) !== '.'))) len++;
      const v = hold[i], ladder = [...v, ...v.map((p) => p + 12)], digit = Number(c);
      // The bass has the root. The left hand does not say it a second time.
      const pitches = isLeft ? left(c, spans[i], place, t.alone).filter((p) => t.alone || (p >= 48 && pcOf(p - (spans[i].chord.bass ?? spans[i].chord.root)) !== 0)) : digit ? [ladder[Math.min(ladder.length - 1, digit - 1)]] : c === 't' ? [v.at(-1)!] : c === 'u' ? v.slice(-2) : c === 'i' ? v.slice(0, -1) : v;
      // Left out now and then when the passage comes back, as a player who knows it would.
      if (place.nth && !fresh && (c === 's' || digit > 2) && rand(seed, 'leave', k % 64, Math.min(2, place.nth), isLeft ? 'l' : 'r')() < 0.22) continue;
      const until = fig.ring ? Math.min(stop, spans[i].end) - k * S : 0, dur = Math.max(until && (isLeft || t.hand !== 'keys') ? Math.min(until, 12 * S) : 0, Math.round(len * S * (fig.dry ? 0.8 : 1)));
      const beat = k % bar === 0 ? 6 : k % 4 === 0 ? 2 : 0, rise = place.kind === 'build' || place.kind === 'pre' ? (k / steps) * 14 - 8 : 0;
      for (const pitch of pitches) out.push({ start: k * S, dur, pitch, vel: touch(ctx, place, (digit ? 76 + (digit === 1 ? 4 : 0) : LOUD[c] ?? 80) + beat, rise - (!isLeft && pitch !== pitches.at(-1) ? 5 : 0)) });
    }
  };
  play(fig.r, false);
  if (fig.l && !low) play(fig.l, true);
  return out;
}

function onStrings(ctx: Ctx, place: Place, seed: number, t: Task, name: PickingId): NoteDraft[] {
  const fig: Figure = PICKING[name], { spans, from, to: steps } = t, stop = Math.min(place.ticks, steps * S), bar = place.bar / S, out: NoteDraft[] = [];
  const board = boardOf((t.hand === 'ukulele' ? UKULELE_TUNINGS : GUITAR_TUNINGS)[0].strings, 0, 15), shapes: (readonly number[])[] = [], known = new Map<string, readonly number[]>();
  // The hand goes to the nearest shape, and back to the same one when the chord comes back.
  for (const s of spans) { const id = `${s.chord.root}|${s.chord.quality}|${s.chord.bass ?? ''}`, shape = known.get(id) ?? holdNext(shapesFor(board, s.chord, t.kind), shapes.at(-1))?.frets ?? []; known.set(id, shape); shapes.push(shape); }
  const at = (k: number) => Math.max(0, spans.findLastIndex((s) => s.start <= k * S)), read = (k: number) => { const line = fig.r[Math.floor(k / bar) % fig.r.length]; return line[k % bar] ?? '='; };
  let early = -1;
  for (let k = from; k < steps; k++) {
    let c = read(k), i = at(k);
    const fresh = k > 0 && (spans[i].start === k * S || k === from);
    if (early === i && fresh) { early = -1; if (c !== '.') continue; }
    if (c === '=' && fresh) c = 'b';
    if (c === '.' || c === '=') continue;
    if (c === 'n') { if (i + 1 < spans.length && spans[i + 1].start <= (k + 3) * S && spans[i + 1].start < stop) { i++; early = i; } else c = 'u'; }
    const heard = shapes[i].map((f, s) => ({ f, s })).filter((x) => x.f >= 0), n = heard.length;
    if (!n) continue;
    let len = 1;
    while (k + len < steps && (read(k + len) === '=' || (early === i && at(k + len) <= i && len < 8)) && (at(k + len) === i || early === i)) len++;
    const high = (d: number) => heard[Math.max(0, n - d)], stroke = 'XxudnN'.includes(c), chosen = c === 'b' ? [heard[0]] : c === 'm' ? [heard[Math.min(1, n - 1)]] : c === 'p' ? [heard[0], high(1)] : c === 'u' ? heard.slice(-Math.min(4, n)) : c === 'd' ? heard.slice(1, 4) : Number(c) ? [high(Number(c))] : heard;
    if (place.nth && !fresh && (c === 'd' || c === 'u') && rand(seed, 'leave', k % 64, Math.min(2, place.nth))() < 0.25) continue;
    const ring = Math.min(stop, spans[i].end, k * S + 2 * place.bar) - k * S, dur = c === 'd' ? 60 : stroke ? len * S : Math.max(S, ring), beat = k % bar === 0 ? 7 : k % 4 === 0 ? 3 : 0;
    const base = c === 'X' ? 96 : c === 'x' || c === 'n' ? 86 : c === 'u' ? 74 : c === 'd' ? 60 : c === 'b' || c === 'p' ? 86 : c === '1' ? 82 : 74;
    // A strum beside a bass leaves the lowest strings out.
    const upper = stroke && !t.alone ? chosen.filter((x) => board.open[x.s] + x.f >= 48) : chosen;
    for (const x of upper.length >= 3 ? upper : stroke ? chosen.slice(-3) : chosen) out.push({ start: k * S, dur, pitch: board.open[x.s] + x.f, vel: touch(ctx, place, base + beat), string: board.rank[x.s], ...(stroke ? { stroke: c === 'u' ? 'up' as const : 'down' as const } : {}), ...(c === 'd' ? { art: 'dead' as const } : {}) });
  }
  // A string that is plucked again stops what it was sounding.
  const last = new Map<number, NoteDraft>();
  for (const n of out) { const was = last.get(n.string!); if (was && was.start < n.start) was.dur = Math.min(was.dur, n.start - was.start); last.set(n.string!, n); }
  return out;
}

/** Which figures a part of the song is played with. Another one takes over in the second half when the passage comes back. */
export function chordsOf(ctx: Ctx, place: Place, seed: number, hand: Hand, kind: number, spans: readonly Span[] = place.spans): NoteDraft[] {
  const { set, mood } = ctx, peak = isPeak(place.kind), list = ctx.comp[peak ? 'hook' : 'verse'], calm = ['intro', 'bridge', 'breakdown', 'outro'].includes(place.kind);
  const first = choose(list, seed, peak ? 'hook' : 'verse'), others = list.filter((x) => x !== first), second = others.length ? choose(others, seed, 'second') : first;
  const pick = (x: FigureId | PickingId): FigureId | PickingId => {
    if (hand === 'guitar' || hand === 'ukulele') return isPicking(x) ? x : INSTEAD[x] ?? 'campfire';
    const key = isPicking(x) ? 'push' : x;
    return hand === 'bowed' || hand === 'blown' ? TOGETHER[key] ?? key : key === 'riff' ? 'drift' : key;
  };
  const quiet: FigureId | PickingId = place.kind === 'bridge' ? 'ballad' : place.kind === 'breakdown' ? 'held' : first;
  const most = clamp(Math.round(2.7 + set.complexity * 1.6 + (peak ? 0.3 : 0)), 3, hand === 'keys' || hand === 'organ' ? 4 : 5);
  const task: Omit<Task, 'figure' | 'from' | 'to'> = { spans, alone: !ctx.plays('bass', place), middle: ctx.plays('lead', place) ? 60 : 64 + Math.round(mood.lift / 2), most, hand, kind };
  const steps = Math.floor(place.ticks / S), write = (figure: FigureId | PickingId, from = 0, to = steps) => (isPicking(figure) ? onStrings(ctx, place, seed, { ...task, figure, from, to }, figure) : onKeys(ctx, place, seed, { ...task, figure, from, to }, figure as keyof typeof FIGURES));
  /** Strokes in a bar. */
  const hits = (x: FigureId | PickingId) => { const r = (isPicking(x) ? PICKING[x] : FIGURES[x as keyof typeof FIGURES]).r; return r.join('').replace(/[.=]/g, '').length / r.length; };
  // What leads to the hook is played in another way than the verse before it, unless that would be thinner.
  const main = pick(calm ? quiet : place.kind === 'pre' && hits(pick(second)) >= hits(pick(first)) ? second : first), half = Math.round(place.bars / 2) * place.bar / S, two = (place.nth > 0 || place.bars >= 16) && !calm && place.bars >= 8 && pick(second) !== main;
  return tidy(two ? [...write(main, 0, half), ...write(pick(second), half)] : write(main), place.ticks);
}
