// Edits of a phrase that is already there. Each one returns the notes to put in place of the chosen
// ones, or a plain reason why it cannot be done. Notes that were not chosen are never touched.
import type { NoteEvent } from '../notes';
import { barTicks, PPQ, STEP_TICKS } from '../timing';
import { ceilBar, floorBar, groupsOf, strength } from './meter';
import { choosePitches, shapeVelocity, topLine, type Contour, type LineContext, type NoteDraft, type Onset } from './line';
import { pick, seeded, type Rand } from './random';
import { chordAt, chordScale, pcOf, pitchesIn, pitchOfStep, stepOf, tonesOf, type Key } from './scale';

export type VaryKind = 'rhythm' | 'pitches' | 'simplify' | 'ornament' | 'invert' | 'continue' | 'answer';

export interface VaryContext extends LineContext { contour: Contour; /** Length of the section, in ticks. */ length: number }
export type Varied = { notes: NoteDraft[]; /** Set when the notes go somewhere new instead of replacing the chosen ones. */ range?: { start: number; end: number } } | { reason: string };

interface Group { start: number; notes: NoteDraft[] }
const groupsIn = (notes: readonly NoteDraft[]): Group[] => {
  const map = new Map<number, NoteDraft[]>();
  for (const { start, dur, pitch, vel } of notes) { const list = map.get(start) ?? []; list.push({ start, dur, pitch, vel }); map.set(start, list); }
  return [...map].sort((a, b) => a[0] - b[0]).map(([start, list]) => ({ start, notes: list }));
};
const endOf = (notes: readonly NoteDraft[]) => notes.reduce((m, n) => Math.max(m, n.start + n.dur), 0);
const same = (a: readonly NoteDraft[], b: readonly NoteDraft[]) => {
  const id = (list: readonly NoteDraft[]) => list.map((n) => `${n.start}:${n.dur}:${n.pitch}`).sort().join();
  return id(a) === id(b);
};
const nearest = (list: readonly number[], p: number) => list.reduce((best, x) => (Math.abs(x - p) < Math.abs(best - p) ? x : best), list[0] ?? p);

/** Move notes in time, each keeping how much of its gap it fills. */
function retime(groups: readonly Group[], starts: readonly number[], end: number): NoteDraft[] {
  return groups.flatMap((g, i) => {
    const was = (groups[i + 1]?.start ?? end) - g.start, now = (starts[i + 1] ?? end) - starts[i];
    return g.notes.map((n) => ({ ...n, start: starts[i], dur: Math.max(STEP_TICKS / 4, Math.round(n.dur >= was ? now * (n.dur / was) : Math.min(now, n.dur * (now / was)))) }));
  });
}

function varyRhythm(notes: readonly NoteDraft[], o: VaryContext, rand: Rand): Varied {
  const groups = groupsIn(notes), end = endOf(notes), bar = barTicks(o.ts);
  const starts = groups.map((g) => g.start);
  // Work inside each bar, so the notes that open the bars stay where they are.
  const runs: number[][] = [];
  groups.forEach((g, i) => { if (i && Math.floor(g.start / bar) === Math.floor(groups[i - 1].start / bar)) runs[runs.length - 1].push(i); else runs.push([i]); });
  const gapsOf = (run: number[]) => run.map((i) => (starts[i + 1] ?? end) - starts[i]);
  const moves: ((gaps: number[]) => number[])[] = [
    (g) => [...g.slice(1), g[0]],
    (g) => [g[g.length - 1], ...g.slice(0, -1)],
    (g) => g.flatMap((_, i) => (i % 2 ? [] : i + 1 < g.length && (g[i] + g[i + 1]) % (STEP_TICKS * 4) === 0 ? [(g[i] + g[i + 1]) * 0.75, (g[i] + g[i + 1]) * 0.25] : g.slice(i, i + 2))),
    (g) => g.flatMap((_, i) => (i % 2 ? [] : i + 1 < g.length && (g[i] + g[i + 1]) % (STEP_TICKS * 4) === 0 ? [(g[i] + g[i + 1]) * 0.25, (g[i] + g[i + 1]) * 0.75] : g.slice(i, i + 2))),
    (g) => (g.length > 2 ? [g[0], ...g.slice(1).reverse()] : [...g].reverse()),
  ];
  const next = [...starts];
  for (const run of runs) {
    const gaps = gapsOf(run);
    if (gaps.length < 2 || rand() < 0.15) continue;
    const options = moves.map((m) => m(gaps)).filter((g) => g.length === gaps.length && g.some((x, i) => x !== gaps[i]) && g.every((x) => x >= STEP_TICKS / 2));
    if (!options.length) continue;
    let t = starts[run[0]];
    pick(options, rand).forEach((g, k) => { next[run[k]] = t; t += g; });
  }
  let out = retime(groups, next, end);
  if (same(out, notes)) {
    // Nothing to reorder: break the longest notes into two so there is a rhythm to hear.
    const long = Math.max(...notes.map((n) => n.dur));
    if (long < STEP_TICKS * 2) return { reason: 'These notes are too short to divide.' };
    const part = pick(long % (STEP_TICKS * 4) === 0 ? [0.5, 0.75, 0.25] : [0.5], rand);
    out = notes.flatMap((n) => (n.dur < long ? [n] : [{ ...n, dur: Math.round(n.dur * part) }, { ...n, start: n.start + Math.round(n.dur * part), dur: n.dur - Math.round(n.dur * part) }]));
  }
  return { notes: out };
}

function simplify(notes: readonly NoteDraft[], o: VaryContext, rand: Rand): Varied {
  const groups = groupsIn(notes), end = endOf(notes), key: Key = o;
  if (groups.length < 2) return { reason: 'There is only one note here, so there is nothing to leave out.' };
  // How much each moment matters: its place in the bar, whether it belongs to the chord, how long it is held.
  const weight = groups.map((g, i) => (i === 0 ? 9 : 0) + strength(g.start, o.ts) + (g.notes.some((n) => tonesOf(chordAt(o.spans, g.start), key).has(pcOf(n.pitch))) ? 0.8 : 0)
    + Math.min(1, Math.max(...g.notes.map((n) => n.dur)) / PPQ) + rand() * 0.7);
  const keep = Math.max(1, Math.min(groups.length - 1, Math.round(groups.length * pick([0.35, 0.5, 0.65], rand))));
  const floor = [...weight].sort((a, b) => b - a)[keep - 1];
  const left = groups.filter((_, i) => weight[i] >= floor);
  return {
    notes: left.flatMap((g, i) => {
      const until = left[i + 1]?.start ?? end;
      // Hold through what was removed, unless the next thing written was a rest.
      const after = groups[groups.indexOf(g) + 1];
      return g.notes.map((n) => ({ ...n, dur: after && n.start + n.dur >= after.start ? until - n.start : n.dur }));
    }),
  };
}

function ornament(notes: readonly NoteDraft[], o: VaryContext, rand: Rand): Varied {
  const line = topLine(notes), key: Key = o;
  const able = line.filter((n) => n.dur >= STEP_TICKS * 2);
  if (!able.length) return { reason: 'These notes are too short to decorate.' };
  const amount = pick([0.35, 0.6, 0.85], rand);
  const sure = pick(able, rand);
  const dressed = new Map<NoteDraft, NoteDraft[]>();
  for (const n of able) {
    if (n !== sure && rand() > amount) continue;
    const next = line[line.indexOf(n) + 1];
    const scale = pitchesIn(chordScale(chordAt(o.spans, n.start), key), 0, 127);
    const up = scale.find((p) => p > n.pitch), down = [...scale].reverse().find((p) => p < n.pitch);
    const near = (rand() < 0.5 ? up : down) ?? up ?? down;
    if (near === undefined) continue;
    const small = n.dur >= PPQ * 2 ? PPQ / 2 : n.dur >= PPQ ? STEP_TICKS : STEP_TICKS / 2;
    const soft = Math.max(1, n.vel - 10);
    const gap = next ? next.pitch - n.pitch : 0;
    const through = Math.abs(gap) >= 3 && Math.abs(gap) <= 4 ? scale.find((p) => p > Math.min(n.pitch, next.pitch) && p < Math.max(n.pitch, next.pitch)) : undefined;
    if (through !== undefined && n.start + n.dur === next.start) dressed.set(n, [{ ...n, dur: n.dur - small }, { ...n, start: n.start + n.dur - small, dur: small, pitch: through, vel: soft }]);
    else dressed.set(n, [{ ...n, dur: n.dur - small * 2 }, { ...n, start: n.start + n.dur - small * 2, dur: small, pitch: near, vel: soft }, { ...n, start: n.start + n.dur - small, dur: small, vel: soft }].filter((x) => x.dur > 0));
  }
  if (!dressed.size) return { reason: 'There is no scale step beside these notes to decorate them with.' };
  const at = new Map([...dressed].map(([n, list]) => [`${n.start}:${n.pitch}`, list]));
  return { notes: notes.flatMap((n) => at.get(`${n.start}:${n.pitch}`) ?? [n]) };
}

function invert(notes: readonly NoteDraft[], o: VaryContext, rand: Rand): Varied {
  const key: Key = o, line = topLine(notes);
  if (new Set(notes.map((n) => n.pitch)).size < 2) return { reason: 'These notes are all the same pitch, so there is no contour to turn over.' };
  const axis = stepOf(line[0].pitch, key) * 2 + pick([0, 0, 1, -1, 2, -2, 4], rand);
  let out = notes.map((n) => ({ ...n, pitch: pitchOfStep(axis - stepOf(n.pitch, key), key) }));
  const mid = out.reduce((s, n) => s + n.pitch, 0) / out.length, want = (o.low + o.high) / 2;
  const shift = Math.round((want - mid) / 12) * 12;
  out = out.map((n) => {
    const chord = chordAt(o.spans, n.start);
    const pcs = strength(n.start, o.ts) >= 2 ? tonesOf(chord, key) : chordScale(chord, key);
    return { ...n, pitch: nearest(pitchesIn(pcs, o.low, o.high), n.pitch + shift) };
  });
  // Two notes of a chord can land on the same pitch when they are turned over.
  const seen = new Set<string>();
  return { notes: out.filter((n) => { const k = `${n.start}:${n.pitch}`; return !seen.has(k) && !!seen.add(k); }) };
}

/** Steps between neighbours, so another phrase can imitate them. */
const stepsOf = (line: readonly NoteDraft[], key: Key) => line.map((n, i) => (i ? stepOf(n.pitch, key) - stepOf(line[i - 1].pitch, key) : undefined));

function follow(notes: readonly NoteDraft[], o: VaryContext, rand: Rand, answer: boolean): Varied {
  const { ts, length } = o, bar = barTicks(ts), key: Key = o;
  const line = topLine(notes);
  const from = floorBar(line[0].start, ts), size = Math.max(bar, ceilBar(endOf(line), ts) - from);
  const start = from + size, end = Math.min(length, start + size);
  if (start >= length) return { reason: 'The phrase reaches the end of the section. Add bars to the section to make room after it.' };
  const steps = stepsOf(line, key);
  let source = line.map((n, i) => ({ start: n.start - from, dur: n.dur, step: steps[i] })).filter((n) => start + n.start < end);
  // Half of the time a bar in the middle takes a slightly different rhythm, so it is not a plain copy.
  if (rand() < 0.5 && source.length > 3) {
    const i = 1 + Math.floor(rand() * (source.length - 2));
    const a = source[i], b = source[i + 1];
    if (a && b && a.start + a.dur === b.start && a.dur >= STEP_TICKS * 2 && b.start % PPQ) source = source.map((n, k) => (k === i ? { ...n, dur: a.dur / 2 } : k === i + 1 ? { ...n, start: b.start - a.dur / 2, dur: b.dur + a.dur / 2 } : n));
  }
  if (!source.length) source = [{ start: 0, dur: end - start, step: undefined }];
  const last = source[source.length - 1];
  // The phrase has to end before the bar does, to leave room to breathe.
  const groups = groupsOf(ts), rest = groups.length > 1 ? groups[groups.length - 1] : 0;
  const stop = Math.max(last.start + STEP_TICKS, Math.min(end - start, ceilBar(last.start + 1, ts)) - rest);
  const onsets: Onset[] = source.map((n, i) => ({ start: start + n.start, dur: i === source.length - 1 ? Math.max(Math.min(n.dur, stop - n.start), STEP_TICKS) : n.dur, ...(i === source.length - 1 && { last: true }) }));
  const imitate = source.map((n, i) => {
    if (n.step === undefined || !i) return undefined;
    // An answer begins like the question and then goes its own way home.
    if (answer) return i < source.length / 2 ? n.step : undefined;
    return n.step;
  });
  const pitches = choosePitches(onsets, { ...o, start, end, before: line[line.length - 1].pitch, imitate, contour: answer ? 'fall' : o.contour, ending: answer ? 'closed' : 'open', temperature: 0.7 });
  return { notes: shapeVelocity(onsets.map((n, i) => ({ start: n.start, dur: Math.min(n.dur, end - n.start), pitch: pitches[i], vel: 80 })), ts), range: { start, end } };
}

export function vary(kind: VaryKind, chosen: readonly NoteEvent[], o: VaryContext): Varied {
  if (!chosen.length) return { reason: 'Select some notes first.' };
  const notes: NoteDraft[] = chosen.map(({ start, dur, pitch, vel }) => ({ start, dur, pitch, vel }));
  const rand = seeded(o.seed);
  switch (kind) {
    case 'rhythm': return varyRhythm(notes, o, rand);
    case 'simplify': return simplify(notes, o, rand);
    case 'ornament': return ornament(notes, o, rand);
    case 'invert': return invert(notes, o, rand);
    case 'continue': return follow(notes, o, rand, false);
    case 'answer': return follow(notes, o, rand, true);
    case 'pitches': {
      const line = topLine(notes);
      if (line.length < notes.length) return { reason: 'New pitches are written for a single line. Select one note at a time from each chord.' };
      const pitches = choosePitches(line.map((n, i) => ({ start: n.start, dur: n.dur, ...(i === line.length - 1 && { last: true }) })), { ...o, ending: 'closed' });
      return { notes: line.map((n, i) => ({ ...n, pitch: pitches[i] })) };
    }
  }
}

/**
 * Fit new notes round notes that stay. A single line never sounds over them; otherwise only the same
 * pitch is kept clear. The notes that stay are not changed.
 */
export function fitAround(fresh: readonly NoteDraft[], stay: readonly NoteDraft[], singleLine: boolean): NoteDraft[] {
  if (!stay.length) return [...fresh];
  return fresh.flatMap((n) => {
    let from = n.start, to = n.start + n.dur;
    for (const s of [...stay].sort((a, b) => a.start - b.start)) {
      if (!singleLine && s.pitch !== n.pitch) continue;
      const end = s.start + s.dur;
      if (end <= from || s.start >= to) continue;
      if (s.start <= from) from = end; else { to = s.start; break; }
    }
    return to - from >= STEP_TICKS / 2 ? [{ ...n, start: from, dur: to - from }] : [];
  });
}

/** True when no two of the notes sound together. */
export function isSingleLine(notes: readonly Pick<NoteDraft, 'start' | 'dur'>[]): boolean {
  let end = -1;
  return [...notes].sort((a, b) => a.start - b.start).every((n) => { const ok = n.start >= end; end = Math.max(end, n.start + n.dur); return ok; });
}
