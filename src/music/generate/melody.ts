// The tune and the voice beside it. A tune is one idea that comes back: the hook says it, answers it and comes to
// rest. The other sections quote it, slow it down or break a piece off, and the verse mostly leaves the air to the
// voice. Which idea it is was decided once for the whole song, over the chords of the first hook.
import { topLine, writeSecondVoice, type NoteDraft } from '../compose/line';
import { pickWeighted, sampleChain } from '../compose/random';
import { chordAt, chordScale, pcOf, pitchesIn, tonesOf } from '../compose/scale';
import { infoOf } from '../../audio/library/catalogue';
import type { Patch } from '../../state/schema';
import { handOf, tidy } from './comp';
import { closing, fragment, judge, mirrored, newMotif, sing, slower, turned, type Motif, type Stage, type Unit } from './motif';
import { choose, clamp, isPeak, rand, S, touch, type Ctx, type Place } from './place';

/** Part of the harmony moved to the beginning, so that the same chords always give the same notes. */
export const windowOf = (place: Place, from: number, ticks: number): Place => ({ ...place, ticks, spans: place.spans.filter((s) => s.end > from && s.start < from + ticks).map((s) => ({ ...s, start: Math.max(0, s.start - from), end: Math.min(ticks, s.end - from) })) });
const moved = (notes: NoteDraft[], by: number) => notes.map((n) => ({ ...n, start: n.start + by }));

interface Song { a: Motif; b: Motif; plan: number; lean: number }
type Plan = (a: Motif, b: Motif) => Unit[];
/** Eight bars out of one idea and its answer. */
const PLANS: readonly Plan[] = [
  (a) => [{ say: a }, { say: turned(a) }, { say: a }, { say: closing(a), rest: true }],
  (a, b) => [{ say: a }, { say: b }, { say: a }, { say: closing(b), rest: true }],
  (a) => [{ say: a }, { say: a, shift: 1 }, { say: turned(a) }, { say: closing(a), rest: true }],
  (a, b) => [{ say: a }, { say: fragment(a) }, { say: b, shift: 1 }, { say: closing(a), rest: true }],
  (a, b) => [{ say: closing(a) }, { say: closing(a), shift: -1 }, { say: b }, { say: closing(a), rest: true }],
  // For trap and drill only: every second bar is left empty.
  (a, b) => [{ say: fragment(a) }, { say: fragment(a), shift: -1 }, { say: b }, { say: closing(a), rest: true }],
];

/** Where a part sings: the middle the style wants, moved to where the instrument sounds well. */
function rangeOf(patch: Patch | undefined | null, middle: number, reach: number): { low: number; high: number; home: number } {
  const info = patch?.type === 'samples' ? infoOf(patch.set) : undefined, [lo, hi] = info ? [Math.max(43, info.range[0] + 2), info.range[1] - 3] : [43, 97];
  // Bells and the like are written high, and low notes of a flute have no strength.
  const wish = info && Math.abs(info.home - middle) > 9 ? middle + Math.sign(info.home - middle) * (Math.abs(info.home - middle) - 5) : middle;
  const home = clamp(Math.round(Math.max(wish, middle - 5)), Math.min(lo + reach, hi - 4), Math.max(hi - reach, lo + 4));
  return { low: Math.max(lo, home - reach), high: Math.min(hi, home + reach), home };
}
const stageOf = (ctx: Ctx, place: Place, r: { low: number; high: number; home: number }): Stage => ({ key: place.key, spans: place.spans, ticks: place.ticks, bar: place.bar, ...r, five: ctx.style.lead.five });

/** The idea of the song: the best of many that were tried over the chords of its strongest passage. */
export function ideaOf(ctx: Ctx, seed: number): Song {
  const key = `idea|${seed}`, was = ctx.memo.get(key) as Song | undefined;
  if (was) return was;
  const { set, style, mood } = ctx, at = ctx.places.find((x) => isPeak(x.kind)) ?? ctx.places.reduce((a, b) => (b.level > a.level ? b : a)), place = windowOf(at, 0, Math.min(at.ticks, 8 * at.bar));
  const home = style.lead.middle + mood.lift, reach = 6 + Math.round(set.melodyComplexity * 4), stage = stageOf(ctx, place, { low: home - reach, high: home + reach, home });
  const planOf = (i: number) => (i === 4 && (set.style === 'trap' || set.style === 'drill') ? 5 : i);
  const tried = Array.from({ length: 26 }, (_, i) => {
    const r = rand(seed, 'idea', i), song: Song = { a: newMotif(style.lead.tune, set.melodyComplexity, mood.contour, r), b: newMotif(style.lead.tune, set.melodyComplexity * 0.8, mood.contour === 'rise' ? 'arch' : 'wave', r, true), plan: planOf(Math.floor(r() * 5)), lean: Math.round(r() * 6) - 3 };
    return { song, good: judge(sing(PLANS[song.plan](song.a, song.b), { ...stage, home: home + song.lean }), stage) };
  });
  const song = pickWeighted(tried, (x) => Math.exp(x.good * 1.4), rand(seed, 'idea')).song;
  ctx.memo.set(key, song);
  return song;
}

interface Say { home?: number; louder?: number; from?: number; bars?: number }
function perform(ctx: Ctx, place: Place, units: Unit[], r: ReturnType<typeof rangeOf>, lean: number, { louder = 0, from = 0, bars = place.bars - from }: Say = {}): NoteDraft[] {
  const start = from * place.bar, ticks = Math.min(place.ticks - start, bars * place.bar), stage = stageOf(ctx, windowOf(place, start, ticks), { ...r, home: clamp(r.home + lean, r.low, r.high) }), { gate } = ctx.style.lead;
  return moved(sing(units, stage).map((n) => ({ ...n, dur: Math.max(40, Math.round(n.dur * (n.dur >= 4 * S ? Math.max(0.94, gate) : gate))), vel: touch(ctx, place, n.vel, louder) })), start);
}

export function writeLeadPart(ctx: Ctx, place: Place, seed: number, patch?: Patch | null): NoteDraft[] {
  const { set, style, mood } = ctx, { a, b, plan, lean } = ideaOf(ctx, seed), r = rangeOf(patch, style.lead.middle + mood.lift, 7 + Math.round(set.melodyComplexity * 4)), out: NoteDraft[] = [], voice = set.space;
  const say = (units: Unit[], o: Say = {}) => perform(ctx, place, units, r, lean, o), none: Unit = { say: null };
  switch (place.kind) {
    case 'hook': case 'drop': {
      for (let from = 0; from < place.bars; from += 8) {
        const short = place.bars - from < 8, whole = PLANS[plan](a, b), again = place.nth > 0 || from > 0;
        // Said again it is the same tune with another end, so that it is known and still not a copy.
        let units = short ? [whole[0], whole[3]] : again ? [whole[0], whole[1], { say: turned(a), shift: 1 }, whole[3]] : whole;
        // With a singer on top, the tune speaks where the singer breathes.
        if (voice > 0.72) units = units.map((u, i) => (i % 2 ? u : none));
        const line = say(units, { from, bars: Math.min(8, place.bars - from) }), mid = (from + 4) * place.bar, lift = place.last && place.nth > 0 && from + 8 >= place.bars;
        // The last time it goes up, where the instrument has the room.
        const high = lift && line.every((n) => n.start < mid || n.pitch + 12 <= r.high + 5) ? line.map((n) => (n.start >= mid ? { ...n, pitch: n.pitch + 12 } : n)) : line;
        out.push(...high);
      }
      return tidy(grace(ctx, place, seed, out), place.ticks);
    }
    // A promise of the tune, with air around it.
    case 'intro': out.push(...say(place.bars >= 8 ? [{ say: slower(a) }, none, { say: fragment(b) }, { say: closing(a) }] : [{ say: slower(a) }, none], { louder: -8 })); break;
    case 'outro': out.push(...say(place.bars >= 8 ? [{ say: a }, none, { say: fragment(a) }, { say: closing(a), rest: true }] : [{ say: fragment(a) }, { say: closing(a), rest: true }], { louder: -10 })); break;
    case 'verse': {
      // Without a singer the verse has a tune of its own, thinner than the one of the hook.
      if (voice < 0.28) { for (let from = 0; from < place.bars; from += 8) out.push(...say([{ say: fragment(b) }, none, { say: b }, place.nth || from ? { say: closing(b), rest: true } : none], { from, bars: Math.min(8, place.bars - from), louder: -8 })); break; }
      // With one it only answers, in the last bar of a line.
      for (let from = voice > 0.72 ? 7 : 3; from < place.bars; from += voice > 0.72 ? 8 : 4) out.push(...say([{ say: from % 8 === 3 ? fragment(a) : mirrored(fragment(b)) }], { from, bars: 1, louder: -12 }));
      break;
    }
    // A piece of the idea, moved up each time it is said.
    case 'pre': for (let from = 0; from + 2 <= place.bars; from += 2) out.push(...say([{ say: fragment(b), shift: from / 2 - place.bars / 2 }], { from, bars: 2, louder: -8 + from })); break;
    case 'bridge': for (let from = 0; from < place.bars; from += 8) out.push(...say([{ say: slower(b) }, { say: slower(b), shift: 1 }, { say: slower(a) }, { say: closing(b) }], { from, bars: Math.min(8, place.bars - from), louder: -8 })); break;
    case 'breakdown': for (let from = 0; from < place.bars; from += 8) out.push(...say([{ say: slower(a) }, none, { say: a }, { say: closing(a) }], { from, bars: Math.min(8, place.bars - from), louder: -10 })); break;
    default: for (let from = 0; from < place.bars; from++) out.push(...say([{ say: fragment(a), shift: Math.floor((from / place.bars) * 5) }], { from, bars: 1 })); break;
  }
  return tidy(out, place.ticks);
}

/** A short note from a step away before a few of the strong ones, where the instrument and the style like it. */
function grace(ctx: Ctx, place: Place, seed: number, notes: NoteDraft[]): NoteDraft[] {
  const often = ctx.style.lead.grace * (0.5 + ctx.set.melodyComplexity);
  return often <= 0 ? notes : notes.flatMap((n, i) => {
    const was = notes[i - 1], from = n.start - S / 2;
    if (!was || n.dur < 3 * S || was.start + was.dur > from || from < was.start + S || n.start % 480 !== 0 || rand(seed, 'grace', n.start % (place.bar * 8))() > often) return [n];
    const steps = pitchesIn(chordScale(chordAt(place.spans, from), place.key), n.pitch - 2, n.pitch - 1);
    return steps.length ? [{ start: from, dur: S / 2, pitch: steps.at(-1)!, vel: n.vel - 20 }, n] : [n];
  });
}

/**
 * The idea played by the instrument that has the chords, with the harmony under it. This is what many beats are
 * built on: a loop of a few bars that is a tune and an accompaniment at once.
 */
export function writeRiff(ctx: Ctx, place: Place, seed: number, patch?: Patch | null): NoteDraft[] {
  const { a, b, lean } = ideaOf(ctx, seed), hand = handOf(patch), { low, high, home } = rangeOf(patch, hand === 'guitar' ? 66 : 70, 8), out: NoteDraft[] = [], keys = hand === 'keys' || hand === 'organ';
  for (let from = 0; from < place.bars; from += 8) {
    const short = place.bars - from < 8, late = place.nth > 0 || from > 0;
    // The air is left to the voice in every second stretch of two bars.
    const units: Unit[] = short ? [{ say: a }, { say: fragment(turned(a)) }] : [{ say: a }, { say: fragment(b) }, { say: late ? a : fragment(a) }, { say: closing(a), rest: true }];
    const tune = perform(ctx, place, units, { low, high, home }, clamp(lean, -2, 2), { from, bars: Math.min(8, place.bars - from), louder: -3 });
    for (const n of tune) {
      out.push(n);
      // A third to a sixth below what is held, so that it is not one finger.
      const tones = tonesOf(chordAt(place.spans, n.start), place.key), under = pitchesIn(tones, n.pitch - 9, n.pitch - 3).at(-1);
      if (under !== undefined && under >= 52 && n.dur >= 4 * S && n.start % 480 === 0) out.push({ ...n, pitch: under, vel: n.vel - 14 });
    }
  }
  const floor = keys ? (ctx.plays('bass', place) ? 41 : 36) : 40;
  for (const s of place.spans) {
    const root = floor + pcOf((s.chord.bass ?? s.chord.root) - floor), fifth = pitchesIn(tonesOf(s.chord, place.key), root + 5, root + 8)[0], long = Math.min(s.end, place.ticks) - s.start;
    out.push({ start: s.start, dur: long, pitch: root, vel: touch(ctx, place, 80) });
    if (fifth !== undefined && long >= 8 * S) out.push({ start: s.start + 4 * S, dur: long - 4 * S, pitch: fifth, vel: touch(ctx, place, 64) });
  }
  return tidy(out.filter((n) => n.start < place.ticks), place.ticks);
}

/** A second voice. It moves when the tune rests, and says something only where there is room for it. */
export function writeCounterPart(ctx: Ctx, place: Place, seed: number, lead: readonly NoteDraft[], patch?: Patch | null): NoteDraft[] {
  const { style, mood } = ctx, tune = topLine(lead), over = style.lead.middle + mood.lift, r = rangeOf(patch, over - 9, 8), struck = handOf(patch) === 'struck' || (patch?.type === 'synth' && /^(bell|pluck|music-box|kalimba|glock)/.test(patch.preset)), chosen = choose(['answer', 'below', 'line'] as const, seed, 'way'), way = struck && chosen === 'line' ? 'answer' : chosen;
  // It stays under the long notes of the tune.
  const under = Math.min(...tune.filter((n) => n.dur >= 4 * S).map((n) => n.pitch)) - 3;
  if (under - r.low >= 11) { r.high = Math.min(r.high, under); r.home = Math.min(r.home, r.high - 3); }
  if (tune.length && isPeak(place.kind) && way !== 'line') {
    const late = (t: number) => place.bars < 8 || t % (place.bar * 8) >= place.bar * 4 || place.nth > 0;
    if (way === 'below') {
      const part = tune.filter((n) => late(n.start) && n.dur >= 2 * S);
      const second = part.length ? tidy(writeSecondVoice(part, { ...place.key, ts: place.ts, spans: place.spans, start: 0, end: place.ticks, low: r.low, high: r.high, seed, side: 'below' }).map((n) => ({ ...n, vel: touch(ctx, place, 72) })), place.ticks) : [];
      if (second.length) return second;
    } else {
      // Where the tune has stopped, two to four notes of the idea come back from the other side.
      const { a } = ideaOf(ctx, seed), reply = mirrored(fragment(a)), out: NoteDraft[] = [];
      tune.forEach((n, i) => {
        const end = n.start + n.dur, next = tune[i + 1]?.start ?? place.ticks, from = Math.ceil(Math.max(end, n.dur > 8 * S ? n.start + 6 * S : end) / (2 * S)) * 2 * S, room = next - from;
        if (room < 6 * S || !late(from)) return;
        const notes = reply.hits.slice(0, 4).map((h, k) => ({ at: h.at, len: h.len, step: reply.steps[k] })).filter((h) => (h.at + 1) * S < room), start = place.spans.findLast((s) => s.start <= from);
        if (notes.length < 2 || !start) return;
        const say = sing([{ say: { hits: notes, steps: notes.map((x) => x.step) } }], stageOf(ctx, windowOf(place, from, Math.min(room, 2 * place.bar)), r));
        out.push(...say.map((x) => ({ ...x, start: x.start + from, vel: touch(ctx, place, 74) })));
      });
      if (out.length) return tidy(out, place.ticks);
    }
  }
  // One slow note for each chord, by steps, as strings do under a tune. Thirds and sevenths say most.
  const starts = place.spans.map((s) => s.start).filter((t) => t < place.ticks), states = starts.map((t) => { const c = chordAt(place.spans, t), list = pitchesIn(tonesOf(c, place.key), r.low, r.high).filter((p) => !c || pcOf(p) !== pcOf(c.root)); return list.length ? list : [r.home]; });
  const pitches = sampleChain(states, (_i, p) => -(((p - r.home) / 6) ** 2), (_i, x, y) => { const d = Math.abs(x - y); return d === 0 ? -0.2 : d <= 2 ? 1.6 : d <= 4 ? 0.3 : -d * 0.35; }, rand(seed, 'line'), 0.4);
  return tidy(starts.flatMap((t, i) => {
    const long = (starts[i + 1] ?? place.ticks) - t, vel = touch(ctx, place, 74);
    if (!struck) return [{ start: t, dur: long, pitch: pitches[i], vel }];
    // What dies away is struck again, on another note of the chord.
    const near = [...states[i]].sort((a, b) => Math.abs(a - pitches[i]) - Math.abs(b - pitches[i]))[1] ?? pitches[i];
    return Array.from({ length: Math.ceil(long / (6 * S)) }, (_, k) => ({ start: t + k * 6 * S, dur: Math.min(6 * S, long - k * 6 * S), pitch: k % 2 ? near : pitches[i], vel: vel - (k % 2) * 8 }));
  }), place.ticks);
}
