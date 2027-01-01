// Everything that plays the chords: the keys in the rhythm of the style, the pad, the arpeggio and the bed
// of sound under it all. Positions of the hand move as little as they can from one chord to the next.
import { chordScale, pcOf, pitchesIn, tonesOf, type Span } from '../compose/scale';
import { sampleChain } from '../compose/random';
import type { NoteDraft } from '../compose/line';
import { choose, clamp, isPeak, rand, S, touch, type Ctx, type Place } from './place';
import type { Comp } from './styles';

/**
 * One or two bars in sixteenths. x the whole chord, l its lowest note, h all but the lowest, a digit that
 * note of the chord counted upwards, = holds on, . silence.
 */
const COMPS: Record<Comp, string> = {
  held: 'x===============', halves: 'x=======x=======', broken: '0=1=2=1=3=1=2=1=', ballad: 'l===h===h===h===', lowhigh: 'l==h==l=h==h==h=', chops: 'x=....x=..x.....', chopsTwo: 'x=.x=.....x=....x=.....x=.x.....',
  laidback: 'x=====..x=x=....x=====..x=....x=', rhodes: 'x=======..h=h===x=====h=======..', offbeat: '..x=..x=..x=..x=', stabs: 'x=.....x......x.', organ: 'x=.x=.x=..x=.x=.', dub: '...x......x.....', dubTwo: '..x..x....x..x..', push: 'x==x==x=====x===',
  anthem: 'x==x==x=x==x==x=', gated: 'x.x.x.x.x.x.x.x.', eighths: 'x=x=x=x=x=x=x=x=', spread: 'l===============h===h=======h===', rootless: '..h=====h===....h=====..h=======', odd: 'x====...x==.....x=======..x==...', oddTwo: 'x==x==....x====.', hits: 'x...............x.....x.........', hitsTwo: 'x.....x.........x.....x...x.....',
};
/** What holds on under a chord that changes in the middle of it. */
const FLOWING = new Set<Comp>(['held', 'halves', 'ballad', 'broken', 'spread', 'rhodes', 'laidback', 'rootless', 'odd']);

/** A close position of a chord near the middle of the range. */
function positions(span: Span, place: Place, low: number, high: number, most: number, rootless: boolean): number[][] {
  const c = span.chord, all = [...tonesOf(c, place.key)], root = pcOf(c.root), fifth = pcOf(c.root + 7);
  // With more notes than fingers the fifth goes first and then the root, which the bass has.
  let pcs = all;
  if (rootless && pcs.length > 3) pcs = pcs.filter((p) => p !== root);
  if (pcs.length > most) pcs = pcs.filter((p) => p !== fifth);
  if (pcs.length > most) pcs = pcs.filter((p) => p !== root);
  pcs = pcs.slice(0, Math.max(most, 2));
  const out: number[][] = [];
  for (const bottom of pitchesIn(new Set(pcs), low, high - 5)) {
    const v = pcs.map((p) => bottom + pcOf(p - bottom)).sort((a, b) => a - b);
    if (v.at(-1)! > high) continue;
    out.push(v);
    // Opened up: the second note from the top an octave lower, when there is room.
    if (v.length >= 4 && v.at(-2)! - 12 >= low) out.push([v.at(-2)! - 12, ...v.filter((_, i) => i !== v.length - 2)]);
  }
  return out.length ? out : [pitchesIn(new Set(pcs), low - 6, high + 6).slice(0, 3)];
}

function voicings(spans: readonly Span[], place: Place, middle: number, most: number, rootless: boolean, seed: number): number[][] {
  const states = spans.map((s) => positions(s, place, middle - 11, middle + 11, most, rootless)), mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  return sampleChain(states, (i, v) => {
    // Seconds at the bottom of a chord sound like a mistake.
    const mud = v[1] !== undefined && v[1] - v[0] <= 2 && v[0] < 55 ? 4 : 0;
    return -(((mean(v) - middle) / 5) ** 2) - mud + (spans[i].chord.root === pcOf(v.at(-1)!) ? -0.3 : 0);
  }, (_i, a, b) => {
    const far = Math.abs(a.at(-1)! - b.at(-1)!) + Math.abs(a[0] - b[0]) * 0.6, parallel = a.length === b.length && a[0] !== b[0] && a.every((p, k) => b[k] - p === b[0] - a[0]);
    return -far * 0.35 - (parallel ? 1.2 : 0);
  }, rand(seed, 'voicing'), 0.5);
}

/** Spans cut at the end of the section, with a chord that is written twice as one. */
function joined(place: Place): Span[] {
  const out: Span[] = [];
  for (const s of place.spans) {
    const was = out.at(-1), span = { ...s, end: Math.min(s.end, place.ticks) };
    if (span.end <= span.start) continue;
    if (was && was.chord.root === s.chord.root && was.chord.quality === s.chord.quality && was.chord.bass === s.chord.bass && span.end - was.start <= place.bar * 4) was.end = span.end; else out.push({ ...span });
  }
  return out;
}

export function writeChordPart(ctx: Ctx, place: Place, seed: number): NoteDraft[] {
  const { style, set, mood } = ctx, peak = isPeak(place.kind), again = Math.min(2, place.nth), steps = Math.floor(place.ticks / S);
  const calm = ['intro', 'bridge', 'breakdown', 'outro'].includes(place.kind);
  const main = choose(peak ? style.comp.hook : style.comp.verse, seed, peak ? 'hook' : 'verse'), soft: Comp = ['ballad', 'broken', 'chops', 'rhodes', 'laidback', 'dub', 'spread'].includes(main) ? main : 'held';
  const name: Comp = place.kind === 'build' ? (style.plays.drop && set.style !== 'techno' ? 'gated' : main) : calm ? (place.kind === 'bridge' ? 'held' : soft) : main, line = COMPS[name];
  const most = clamp(Math.round(2.6 + set.complexity * 2 + (peak ? 0.4 : 0)), 3, 5), middle = 61 + Math.round(mood.lift / 2);
  const spans = place.spans, hands = voicings(spans, place, middle, most, name === 'rootless', seed), out: NoteDraft[] = [], stab = ['stabs', 'hits', 'hitsTwo', 'chops', 'chopsTwo', 'dub', 'dubTwo', 'organ', 'offbeat'].includes(name);
  const at = (step: number) => Math.max(0, spans.findLastIndex((s) => s.start <= step * S));
  // The hand opens the filter of a build by playing louder, too.
  const rise = (step: number) => (place.kind === 'build' ? (step / steps) * 22 - 14 : 0);
  for (let k = 0; k < steps; k++) {
    let c = line[k % line.length];
    const i = at(k), fresh = spans[i].start === k * S;
    if (fresh && c === '=' && FLOWING.has(name)) c = name === 'broken' ? '0' : 'x';
    if (c === '.' || c === '=') continue;
    // The second time round a few strokes are left out or come early.
    if (again && !fresh && !calm && rand(seed, 'leave', k % 32, again)() < 0.12 + set.complexity * 0.1) continue;
    let len = 1;
    while (k + len < steps && line[(k + len) % line.length] === '=' && !spans.some((s) => s.start === (k + len) * S)) len++;
    const v = hands[i], ladder = [...v, ...v.map((p) => p + 12)], pitches = c === 'x' ? v : c === 'l' ? [v[0]] : c === 'h' ? v.slice(1) : [ladder[Number(c)]];
    const accent = k % 16 === 0 ? 8 : k % 4 === 0 ? 3 : 0, dur = Math.round(len * S * (stab ? 0.8 : 1));
    for (const pitch of pitches) out.push({ start: k * S, dur: Math.min(dur, place.ticks - k * S), pitch, vel: touch(ctx, place, 84 + accent, rise(k) - (pitch === pitches.at(-1) ? 0 : 4)) });
  }
  // A moment of silence before the strongest passages.
  const stop = place.kind === 'build' || (isPeak(place.next) && stab) ? place.ticks - 4 * S : place.ticks;
  return out.filter((n) => n.start < stop).map((n) => ({ ...n, dur: Math.min(n.dur, stop - n.start) }));
}

export function writePadPart(ctx: Ctx, place: Place, seed: number): NoteDraft[] {
  const spans = joined(place), wide = place.manner === 'cinematic' || ctx.set.mood === 'cinematic', middle = 67 + Math.round(ctx.mood.lift / 2);
  const hands = voicings(spans, place, middle, isPeak(place.kind) || ctx.set.complexity > 0.6 ? 4 : 3, true, seed);
  return spans.flatMap((s, i) => {
    const notes = wide ? [36 + pcOf((s.chord.bass ?? s.chord.root) - 36) + 12, ...hands[i]] : hands[i];
    return [...new Set(notes)].map((pitch) => ({ start: s.start, dur: s.end - s.start, pitch, vel: touch(ctx, place, 78) }));
  });
}

/** Ways through the notes of the chord, as places on a ladder of chord notes. */
const RUNS = ['0123', '01232123', '0213', '02431203', '30213', '0312', '00130213', '01201'];

export function writeArpPart(ctx: Ctx, place: Place, seed: number): NoteDraft[] {
  const { set, style, mood } = ctx, rate = set.complexity < 0.3 && !isPeak(place.kind) ? 240 : set.energy > 0.55 || style.arp === 120 ? style.arp : 240, run = choose(RUNS, seed, 'run'), base = 64 + mood.lift;
  const from = place.kind === 'intro' ? place.ticks / 2 : 0, rests = rand(seed, 'rests'), hole = Array.from({ length: 16 }, (_, i) => i % 4 !== 0 && rests() > 0.62 + set.energy * 0.4), out: NoteDraft[] = [], octave = set.complexity > 0.5 ? 2 : 1;
  for (let t = 0, k = 0; t < place.ticks; t += rate, k++) {
    if (t % (place.bar * 2) === 0) k = 0;
    if (t < from || hole[(t / rate) % 16]) continue;
    const span = place.spans.findLast((s) => s.start <= t)!, ladder = pitchesIn(tonesOf(span.chord, place.key), base - 5, base + 7 + octave * 7), pitch = ladder[(Number(run[k % run.length]) + (Math.floor(k / run.length) % 2) * (octave - 1) * 2) % ladder.length];
    out.push({ start: t, dur: Math.round(rate * 0.8), pitch, vel: touch(ctx, place, k % 4 === 0 ? 88 : 72, place.kind === 'build' ? (t / place.ticks) * 20 - 10 : 0) });
  }
  return out;
}

/** One long low or high note under everything, which moves only when the chord no longer holds it. */
export function writeTexturePart(ctx: Ctx, place: Place, seed: number, home: number, noise: boolean): NoteDraft[] {
  const long = place.bar * 4, out: NoteDraft[] = [], { tonic } = place.key, want = clamp(home, 40, 76);
  for (let t = 0; t < place.ticks; t += long) {
    const end = Math.min(place.ticks, t + long), span = place.spans.findLast((s) => s.start <= t)!, over = place.spans.filter((s) => s.start < end && s.end > t);
    const held = [tonic, pcOf(tonic + 7), pcOf(span.chord.root)].filter((p) => over.every((s) => chordScale(s.chord, place.key).has(p))), pc = held.length ? choose(held.slice(0, 2), seed, place.kind) : span.chord.root;
    out.push({ start: t, dur: end - t, pitch: noise ? want : want - 6 + pcOf(pc - want + 6), vel: touch(ctx, place, 74) });
  }
  return out;
}

/** Pads of the kit that holds effects only. */
const SEAM = { riser: 97, fall: 98, swell: 99, impact: 100, boom: 101 };

/** What carries one section into the next: something that rises before it, and a blow on its first beat. */
export function writeTransitionPart(ctx: Ctx, place: Place, seed: number, sound: { kit: ReadonlySet<number> } | { home: number; rises: boolean }): NoteDraft[] {
  const out: NoteDraft[] = [], strong = isPeak(place.kind), first = place.starts[0] === 0;
  if ('kit' in sound && sound.kit.has(SEAM.riser)) {
    // Recorded-style effects last a fixed time, so they begin as long before the seam as they take.
    const before = (seconds: number) => place.ticks - Math.round((seconds * ctx.set.bpm * 480) / 60 / S) * S, cinematic = place.manner === 'cinematic';
    if (strong || cinematic) out.push({ start: 0, dur: 960, pitch: strong ? SEAM.impact : SEAM.boom, vel: touch(ctx, place, strong ? 100 : 88) });
    else if (!first) out.push({ start: 0, dur: 960, pitch: SEAM.fall, vel: touch(ctx, place, 74) });
    if (cinematic) for (let b = 4; b < place.bars; b += 4) out.push({ start: b * place.bar, dur: 960, pitch: SEAM.boom, vel: touch(ctx, place, 92) });
    if (isPeak(place.next)) { const long = before(4) >= 0 && rand(seed, 'rise')() < 0.3 + 0.5 * ctx.set.energy, at = long ? before(4) : before(2); if (at >= 0) out.push({ start: at, dur: place.ticks - at, pitch: long ? SEAM.riser : SEAM.swell, vel: touch(ctx, place, 92) }); }
    if (!out.length && place.last) out.push({ start: 0, dur: 960, pitch: SEAM.boom, vel: 80 });
  } else if ('kit' in sound) {
    const have = (...notes: number[]) => notes.find((n) => sound.kit.has(n)), crash = have(49, 57, 51, 46), low = have(41, 43, 36), cinematic = place.manner === 'cinematic';
    if (crash !== undefined && (strong || !first || cinematic)) out.push({ start: 0, dur: 480, pitch: crash, vel: touch(ctx, place, strong ? 108 : 84) });
    if (low !== undefined && cinematic) for (let b = 0; b < place.bars; b += 2) out.push({ start: b * place.bar, dur: 240, pitch: low, vel: touch(ctx, place, 96 + b * 2) });
    // A few strokes that speed up into a strong passage.
    if (isPeak(place.next) && low !== undefined && ctx.set.drumVariation > 0.2) for (const [k, at] of [8, 11, 13, 14, 15].entries()) if (place.ticks >= place.bar && rand(seed, 'run', at)() < 0.75) out.push({ start: place.ticks - place.bar + at * S, dur: S, pitch: have(...(k < 2 ? [45, 47, 43] : [43, 41]))  ?? low, vel: touch(ctx, place, 72 + k * 8) });
    if (!out.length && crash !== undefined && place.last) out.push({ start: 0, dur: 480, pitch: crash, vel: 80 });
  } else if (isPeak(place.next) || place.kind === 'build' || (place.next && ctx.set.drumVariation > 0.6)) {
    const length = Math.min(place.ticks, place.bar * (place.kind === 'build' && place.bars >= 8 ? 8 : isPeak(place.next) ? 4 : 2));
    out.push({ start: place.ticks - length, dur: length, pitch: sound.home, vel: touch(ctx, place, sound.rises ? 74 : 70) });
  } else if (strong && !place.next) out.push({ start: 0, dur: place.bar, pitch: sound.home, vel: touch(ctx, place, 70) });
  return out.filter((n) => n.start >= 0 && n.start < place.ticks).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}
