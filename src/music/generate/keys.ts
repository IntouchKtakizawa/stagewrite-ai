// Everything that carries the harmony: the chords in the hands of their player, the pad, the arpeggio and the bed
// of sound under it all. How chords are held and struck is in comp.ts.
import { chordScale, pcOf, pitchesIn, tonesOf, type Span } from '../compose/scale';
import type { NoteDraft } from '../compose/line';
import type { Patch } from '../../state/schema';
import { chordsOf, handOf, tidy, voicings } from './comp';
import { writeRiff } from './melody';
import { choose, clamp, isPeak, rand, S, sub, touch, type Ctx, type Place } from './place';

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

/** Chords of a passage, as the instrument that has them plays. */
export function writeChordPart(ctx: Ctx, place: Place, seed: number, patch?: Patch | null): NoteDraft[] {
  const hand = handOf(patch), peak = isPeak(place.kind), list = ctx.comp[peak ? 'hook' : 'verse'], calm = place.kind === 'bridge' || place.kind === 'breakdown';
  const riff = !calm && hand !== 'bowed' && hand !== 'blown' && choose(list, seed, peak ? 'hook' : 'verse') === 'riff';
  // The idea of the song, as the tune had it when the song was made.
  const notes = riff ? writeRiff(ctx, place, sub(ctx.seed, 'lead'), patch) : chordsOf(ctx, place, seed, hand, ctx.shapes, joined(place));
  // A moment of silence before the strongest passages.
  const stop = place.kind === 'build' || (isPeak(place.next) && choose([0, 1, 1], seed, 'stop', place.kind) === 1) ? place.ticks - 4 * S : place.ticks;
  return notes.filter((n) => n.start < stop).map((n) => ({ ...n, dur: Math.min(n.dur, stop - n.start) }));
}

export function writePadPart(ctx: Ctx, place: Place, seed: number, patch?: Patch | null): NoteDraft[] {
  const spans = joined(place), bowed = handOf(patch) === 'bowed', wide = (bowed && !ctx.plays('bass', place)) || place.manner === 'cinematic' || ctx.set.mood === 'cinematic';
  const held = (notes: readonly (readonly number[])[]) => spans.flatMap((s, i) => [...new Set(notes[i])].map((pitch) => ({ start: s.start, dur: s.end - s.start, pitch, vel: touch(ctx, place, 78) })));
  const middle = 67 + choose([0, 0, -3, 2], seed, 'seat') + Math.round(ctx.mood.lift / 2), hands = voicings(spans, place, middle, isPeak(place.kind) || ctx.set.complexity > 0.6 ? 4 : 3, true, seed);
  if (!ctx.plays('chords', place)) return held(spans.map((s, i) => (wide ? [48 + pcOf(s.chord.bass ?? s.chord.root), ...hands[i]] : hands[i])));
  // Beside an instrument that has the chords the pad is two notes under it, a fourth to an octave apart. It does not say the same again.
  let was = choose([[52, 59], [50, 57], [53, 60]], seed, 'pair');
  const far = (q: readonly number[]) => Math.abs(q[0] - was[0]) + Math.abs(q[1] - was[1]) + Math.abs(q[0] + q[1] - 110) * 0.5;
  return held(spans.map((s, i) => {
    const t = pitchesIn(tonesOf(s.chord, place.key), 48, 62), pairs = t.flatMap((a) => t.filter((b) => b - a >= 5 && b - a <= 12).map((b) => [a, b]));
    return pairs.length ? (was = pairs.reduce((m, q) => (far(q) < far(m) ? q : m))) : hands[i];
  }));
}

/** Ways through the notes of the chord, as places on a ladder of chord notes. */
const RUNS = ['0123', '01232123', '0213', '02431203', '30213', '0312', '00130213', '01201'];
/** Two bars of an arpeggio: X pushes, x plays, - is soft, . is silent. None of them is a row of equal notes. */
const STEPS = ['X.-x.-x.X.-x.-x. X.-x.-x.X.-x-x-x', 'X-.x-.x-.x-.x-x. X-.x-.x-.x-x.-..', 'X..x..x...x.x... X..x..x...x.-x-.', 'X-x-.-x-X-x-.-x- X-x-.-x-X-x-x-x-', '..x-x.x-..x-x.x- ..x-x.x-X-x-x...'].map((t) => t.replace(' ', ''));

export function writeArpPart(ctx: Ctx, place: Place, seed: number): NoteDraft[] {
  const { set, style, mood } = ctx, line = choose(STEPS, seed, 'steps'), fast = style.arp === 120 && (set.energy > 0.45 || isPeak(place.kind)), rate = fast ? 1 : 2, run = choose(RUNS, seed, 'run'), base = 66 + mood.lift, out: NoteDraft[] = [], octave = set.complexity > 0.5 ? 2 : 1, steps = Math.floor(place.ticks / S);
  const top = Math.min(base + 7 + octave * 7, ctx.plays('lead', place) ? style.lead.middle + mood.lift - 4 : 127), bottom = Math.min(base - 5, top - 14);
  const from = place.kind === 'intro' ? steps / 2 : 0;
  for (let at = 0, k = 0; at < steps; at += rate) {
    if (at % 32 === 0) k = 0;
    const c = line[(at / rate) % 32];
    if (c === '.' || at < from) continue;
    const span = place.spans.findLast((s) => s.start <= at * S)!, ladder = pitchesIn(tonesOf(span.chord, place.key), bottom, top), pitch = ladder[(Number(run[k % run.length]) + (Math.floor(k / run.length) % 2) * (octave - 1) * 2) % ladder.length];
    k++;
    // It swells and falls over four bars, and climbs with a build.
    const wave = Math.sin((at / 64) * Math.PI * 2) * 5;
    out.push({ start: at * S, dur: Math.round(rate * S * 0.85), pitch, vel: touch(ctx, place, (c === 'X' ? 90 : c === 'x' ? 78 : 60) + wave, place.kind === 'build' || place.kind === 'pre' ? (at / steps) * 20 - 10 : 0) });
  }
  return tidy(out, place.ticks);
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
