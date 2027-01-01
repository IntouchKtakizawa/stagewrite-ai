// The tune and the voice beside it. A tune is one idea of two bars that comes back: its rhythm is made once for
// the song from the figures of the style, and its notes are then chosen so that strong beats rest on the chord.
// The hook says it in full and always in the same way. Other sections quote it, answer it or leave it out.
import { choosePitches, type Contour, type NoteDraft, type Onset } from '../compose/line';
import { topLine, writeSecondVoice } from '../compose/line';
import { pickWeighted, sampleChain } from '../compose/random';
import { chordAt, pitchesIn, tonesOf } from '../compose/scale';
import { choose, clamp, isPeak, rand, S, sub, touch, type Ctx, type Place } from './place';

const HALF = 8;
type Cell = readonly [at: number, len: number][];
const cellOf = (text: string): Cell => { let at = 0; return text.split(' ').flatMap((x) => { const n = Number(x), from = at; at += Math.abs(n); return n > 0 ? [[from, n] as [number, number]] : []; }); };

interface Motif { /** Four half bars. */ halves: Cell[]; close: Cell }

function motifOf(ctx: Ctx, seed: number, name: string): Motif {
  const { style, set } = ctx, cells = style.lead.cells.map(cellOf).filter((c) => c.length), want = 1 + set.melodyComplexity * 3.6, r = rand(seed, 'motif', name);
  const draw = (not?: Cell) => pickWeighted(cells.filter((c) => c !== not || cells.length < 2), (c) => Math.exp(-Math.abs(c.length - want) * 1.5), r);
  const a = draw(), b = draw(a), c = r() < 0.5 ? a : draw(b);
  // The second half of the idea answers the first: the same figure, and then another.
  return { halves: r() < 0.55 ? [a, b, a, c] : [a, a, b, c], close: r() < 0.5 ? [[0, 4]] : [[0, 2], [2, 6]] };
}

/** Eight bars: the idea, the idea on other chords, the idea, and an end that comes to rest. */
function phrase(motif: Motif, bars: number, half: number): Onset[] {
  const out: Onset[] = [], halves = bars * 2;
  for (let h = 0; h < halves; h++) {
    const inFour = h % 8, closing = h === halves - 2 || (inFour === 6 && halves > 8 && h < halves - 2), rest = h === halves - 1 || (inFour === 7 && halves > 8);
    if (rest) continue;
    const cell = closing ? motif.close : motif.halves[h % 4], from = out.length;
    cell.forEach(([at, len], i) => {
      const like = closing || h < 4 ? -1 : out.findIndex((o) => o.start === ((h % 4) * half + at) * S);
      out.push({ start: (h * half + at) * S, dur: len * S, ...(closing && i === cell.length - 1 ? { last: true } : {}), ...(like >= 0 && like < from ? { like } : {}) });
    });
  }
  return out;
}

function sing(ctx: Ctx, place: Place, seed: number, onsets: Onset[], ticks: number, contour: Contour, closed: boolean, shift = 0): NoteDraft[] {
  if (!onsets.length) return [];
  const { set, style, mood } = ctx, reach = 6 + Math.round(set.melodyComplexity * 5), middle = style.lead.middle + mood.lift + shift;
  const spans = place.spans, last = onsets.at(-1)!;
  const line = { ...place.key, ts: place.ts, spans, start: 0, end: ticks, low: middle - reach, high: middle + reach, seed, contour, ending: closed && tonesOf(chordAt(spans, last.start), place.key).has(place.key.tonic) ? 'closed' as const : 'open' as const, temperature: 0.3 + set.melodyComplexity * 0.35 };
  const same = JSON.stringify([onsets, line]), pitches = ctx.memo.get(same) ?? choosePitches(onsets, line);
  ctx.memo.set(same, pitches);
  return onsets.map((n, i) => {
    const gate = n.last ? 1 : n.dur >= 4 * S ? Math.max(0.85, style.lead.gate) : style.lead.gate, beat = n.start % place.bar === 0 ? 8 : n.start % 480 === 0 ? 4 : 0;
    return { start: n.start, dur: Math.max(30, Math.round(n.dur * gate)), pitch: pitches[i], vel: touch(ctx, place, 86 + beat, clamp((pitches[i] - middle) * 0.8, -6, 8)) };
  });
}

/** Part of the harmony moved to the beginning, so that the same chords always give the same notes. */
const windowOf = (place: Place, from: number, ticks: number): Place => ({ ...place, ticks, spans: place.spans.filter((s) => s.end > from && s.start < from + ticks).map((s) => ({ ...s, start: Math.max(0, s.start - from), end: Math.min(ticks, s.end - from) })) });
const moved = (notes: NoteDraft[], by: number) => notes.map((n) => ({ ...n, start: n.start + by }));

export function writeLeadPart(ctx: Ctx, place: Place, seed: number): NoteDraft[] {
  const { set, mood } = ctx, half = place.bar / S / 2;
  // In another metre the figures are cut to half of its bar.
  const cut = (m: Motif): Motif => (half === HALF ? m : { halves: m.halves.map((c) => c.filter(([at]) => at < half).map(([at, len]) => [at, Math.min(len, half - at)] as [number, number])), close: [[0, Math.max(1, Math.floor(half / 2))]] });
  const motif = cut(motifOf(ctx, seed, 'hook')), other = cut(motifOf(ctx, seed, 'bridge')), eight = Math.min(8, place.bars), out: NoteDraft[] = [];
  const say = (bars: number, m: Motif, name: string, contour: Contour, shift = 0, from = 0) => {
    const ticks = Math.min(place.ticks - from, bars * place.bar);
    return moved(sing(ctx, windowOf(place, from, ticks), sub(seed, name), phrase(m, bars, half).filter((n) => n.start + n.dur <= ticks), ticks, contour, true, shift), from);
  };
  if (isPeak(place.kind)) {
    for (let b = 0; b < place.bars; b += eight) {
      const notes = say(Math.min(eight, place.bars - b), motif, 'tune', mood.contour, 0, b * place.bar);
      // The last time it is heard, the second half goes up, with the notes doubled where the style is a strong one.
      const high = place.last && place.nth > 0 && b + eight >= place.bars ? notes.map((n) => (n.start >= (b + eight / 2) * place.bar && n.pitch + 12 <= ctx.style.lead.middle + mood.lift + 16 ? { ...n, pitch: n.pitch + 12 } : n)) : notes;
      out.push(...high);
    }
    return grace(ctx, place, seed, out);
  }
  switch (place.kind) {
    case 'intro': case 'outro': {
      // Only the beginning of the tune, as a promise or as a memory.
      const notes = say(eight, motif, 'tune', mood.contour), sparse = place.manner === 'cinematic' ? 1 : 0.6;
      return notes.filter((n, i) => i === 0 || n.start % (place.bar / 2) === 0 || rand(seed, 'thin', i)() < sparse * set.melodyComplexity).map((n, i, all) => ({ ...n, dur: Math.max(n.dur, Math.min(all[i + 1]?.start ?? place.ticks, n.start + place.bar) - n.start - 10), vel: n.vel - 10 }));
    }
    // The voice has the verse. The tune only answers, where the voice takes a breath.
    case 'verse': return Array.from({ length: Math.floor(place.bars / 4) }, (_, i) => i * 4 + 3).flatMap((b) => say(1, { ...motif, halves: [other.halves[0], motif.halves[1]], close: motif.halves[place.nth % 2] }, `answer${place.nth}`, 'wave', -3, b * place.bar)).map((n) => ({ ...n, vel: n.vel - 12 }));
    case 'bridge': case 'breakdown': { for (let b = 0; b < place.bars; b += eight) out.push(...say(Math.min(eight, place.bars - b), place.kind === 'bridge' ? other : motif, place.kind === 'bridge' ? 'bridge' : 'tune', place.kind === 'bridge' ? 'rise' : mood.contour, 0, b * place.bar)); return out.map((n) => ({ ...n, vel: n.vel - 8 })); }
    // The first figure again and again, higher each time.
    default: return Array.from({ length: place.bars }, (_, b) => say(1, { ...motif, close: motif.halves[0] }, 'climb', 'rise', Math.round((b / place.bars) * 7) - 3, b * place.bar)).flat();
  }
}

/** Short notes from a step away, when the melody is meant to be a busy one. */
function grace(ctx: Ctx, place: Place, seed: number, notes: NoteDraft[]): NoteDraft[] {
  const often = (ctx.set.melodyComplexity - 0.5) * 0.6;
  if (often <= 0) return notes;
  return notes.flatMap((n, i) => {
    const was = notes[i - 1], from = n.start - S;
    if (!was || from < was.start + S || n.start % 480 !== 0 || rand(seed, 'grace', n.start % (place.bar * 4))() > often) return [n];
    const steps = pitchesIn(tonesOf(chordAt(place.spans, from), place.key), n.pitch - 4, n.pitch + 4).filter((p) => p !== n.pitch);
    if (!steps.length) return [n];
    return [{ start: from, dur: S - 10, pitch: choose(steps, seed, 'from', i), vel: n.vel - 18 }, n];
  }).map((n, i, all) => (all[i + 1] && n.start + n.dur > all[i + 1].start ? { ...n, dur: all[i + 1].start - n.start } : n));
}

/** A second voice: below the tune in its own rhythm, or a slow line of chord notes that moves when the tune rests. */
export function writeCounterPart(ctx: Ctx, place: Place, seed: number, lead: readonly NoteDraft[]): NoteDraft[] {
  const { style, mood } = ctx, middle = style.lead.middle + mood.lift, tune = topLine(lead);
  if (tune.length && choose([0, 1], seed, 'way') && isPeak(place.kind)) {
    // It joins for the second half of each eight bars, so that it is an event.
    const part = tune.filter((n) => place.bars < 8 || n.start % (place.bar * 8) >= place.bar * 4);
    if (part.length) return writeSecondVoice(part, { ...place.key, ts: place.ts, spans: place.spans, start: 0, end: place.ticks, low: middle - 20, high: middle + 4, seed, side: 'below' }).map((n) => ({ ...n, vel: touch(ctx, place, 76) }));
  }
  const unit = place.bar, slots = Array.from({ length: Math.ceil(place.ticks / unit) }, (_, i) => i * unit), free = (t: number) => { const end = t + unit, busy = tune.filter((n) => n.start >= t && n.start < end); const last = busy.at(-1); return last && last.start + last.dur < end - 3 * S ? Math.ceil((last.start + last.dur) / S) * S : t; };
  const starts = slots.map(free), states = starts.map((t) => { const list = pitchesIn(tonesOf(chordAt(place.spans, t), place.key), middle - 16, middle - 2); return list.length ? list : [middle - 9]; });
  const pitches = sampleChain(states, (_i, p) => -(((p - middle + 9) / 6) ** 2), (_i, a, b) => { const d = Math.abs(a - b); return d === 0 ? -0.6 : d <= 2 ? 1.4 : d <= 4 ? 0.3 : -d * 0.3; }, rand(seed, 'line'), 0.5);
  return starts.map((t, i) => {
    const end = Math.min(place.ticks, starts[i + 1] ?? place.ticks, place.spans.find((s) => s.start > t)?.start ?? place.ticks);
    return { start: t, dur: Math.max(S, end - t - 10), pitch: pitches[i], vel: touch(ctx, place, 76) };
  });
}
