// Editing drum patterns and the blocks that put them on the timeline. Every function returns a new
// value and leaves the old one alone, and returns the same object when nothing changed.
import { patternNotes, patternTicks, stepTicks, swingOf } from '../audio/patterns';
import { layoutSong, type Segment } from '../audio/arrange';
import { unswing } from '../features/pianoroll/record';
import { clampVel, makeNote, sortNotes, type NoteEvent } from '../music/notes';
import { uid } from '../music/theory';
import { barTicks, STEP_TICKS } from '../music/timing';
import { sectionSig } from './schema';
import { DAW_LIMITS, GRIDS, stepExtras, type Pattern, type PatternBlock, type PatternLane, type Step } from './daw';
import type { Project } from './schema';

export const STEP_VEL = 96;
/** Loudness of a step that is accented, and from which one counts as accented. */
export const ACCENT_VEL = 122;
export const isAccent = (s: Step) => s.vel >= 115;

// ---------- one pattern ----------

export const newPattern = (name: string, steps = 16, lanes: PatternLane[] = []): Pattern => ({ id: uid() + uid(), name, steps, swing: 0, humanize: 0, lanes });
const byPlace = (a: Step, b: Step) => a.at - b.at;
const NONE: readonly Step[] = [];
export const laneOf = (p: Pattern, note: number): readonly Step[] => p.lanes.find((l) => l.note === note)?.steps ?? NONE;
export const stepAt = (p: Pattern, note: number, at: number): Step | undefined => laneOf(p, note).find((s) => s.at === at);
export const isEmpty = (p: Pattern) => !p.lanes.some((l) => l.steps.length);

/** Change the steps of one lane. A lane without steps is not kept. */
export function editLane(p: Pattern, note: number, fn: (steps: readonly Step[]) => readonly Step[]): Pattern {
  const old = laneOf(p, note), next = fn(old);
  if (next === old) return p;
  const steps = [...next].filter((s) => s.at >= 0 && s.at < p.steps).sort(byPlace);
  const rest = p.lanes.filter((l) => l.note !== note), lane = p.lanes.find((l) => l.note === note);
  return { ...p, lanes: (steps.length ? [...rest, { ...lane, note, steps }] : rest).sort((a, b) => a.note - b.note) };
}

/** Put steps from `from` to `to` there, or take them away. Steps that are there already keep their loudness. */
export function paintSteps(p: Pattern, note: number, from: number, to: number, on: boolean, vel = STEP_VEL): Pattern {
  const lo = Math.max(0, Math.min(from, to)), hi = Math.min(p.steps - 1, Math.max(from, to));
  return editLane(p, note, (old) => {
    if (!on) return old.some((s) => s.at >= lo && s.at <= hi) ? old.filter((s) => s.at < lo || s.at > hi) : old;
    const added: Step[] = [];
    for (let at = lo; at <= hi; at++) if (!old.some((s) => s.at === at)) added.push({ at, vel: clampVel(vel), prob: 1 });
    return added.length ? [...old, ...added] : old;
  });
}

const change = (p: Pattern, note: number, at: number, fn: (s: Step) => Step) => editLane(p, note, (old) => (old.some((s) => s.at === at) ? old.map((s) => (s.at === at ? fn(s) : s)) : old));
export const setStepVelocity = (p: Pattern, note: number, at: number, vel: number) => change(p, note, at, (s) => ({ ...s, vel: clampVel(vel) }));
export const setStepChance = (p: Pattern, note: number, at: number, prob: number) => change(p, note, at, (s) => ({ ...s, prob: Math.min(1, Math.max(0, prob)) }));
/** How a step differs from the pad: rolls, timing, pitch and pan. A value that makes no difference is not kept. */
export const setStepExtras = (p: Pattern, note: number, at: number, set: Partial<Omit<Step, 'at' | 'vel' | 'prob'>> | null) => change(p, note, at, (s) => {
  const half = stepTicks(p) / 2, all = set ? { ...s, ...set } : {};
  return { at, vel: s.vel, prob: s.prob, ...stepExtras({ ...all, shift: Math.min(half, Math.max(-half, (all as Step).shift ?? 0)) }) };
});
export const toggleAccent = (p: Pattern, note: number, at: number) => change(p, note, at, (s) => ({ ...s, vel: isAccent(s) ? STEP_VEL : ACCENT_VEL }));
/** A hit that was played. The later of two on one step wins. */
export const hitStep = (p: Pattern, note: number, at: number, vel: number) => editLane(p, note, (old) => [...old.filter((s) => s.at !== at), { ...old.find((s) => s.at === at), at, vel: clampVel(vel), prob: 1 }]);

export const clearLane = (p: Pattern, note: number) => editLane(p, note, (old) => (old.length ? [] : old));
/** A step on every `every`-th place. */
export const fillLane = (p: Pattern, note: number, every: number, offset = 0) => editLane(p, note, (old) => Array.from({ length: Math.max(0, Math.ceil((p.steps - offset) / every)) }, (_, i) => old.find((s) => s.at === offset + i * every) ?? { at: offset + i * every, vel: STEP_VEL, prob: 1 }));
/** A step on each of these places. Those that are there already stay as they are. */
export const fillAt = (p: Pattern, note: number, places: readonly number[]) => editLane(p, note, (old) => places.map((at) => old.find((s) => s.at === at) ?? { at, vel: STEP_VEL, prob: 1 }));
/** Move a lane in time. What leaves at one end comes back at the other. */
export const shiftLane = (p: Pattern, note: number, by: number) => editLane(p, note, (old) => (old.length ? old.map((s) => ({ ...s, at: (((s.at + by) % p.steps) + p.steps) % p.steps })) : old));

/** How much of the swing of the pattern a lane follows, 0..1. */
export const setLaneSwing = (p: Pattern, note: number, share: number): Pattern => {
  const old = p.lanes.find((l) => l.note === note), swing = Math.min(1, Math.max(0, share));
  return !old || (old.swing ?? 1) === swing ? p : { ...p, lanes: p.lanes.map((l) => (l === old ? { note, steps: l.steps, ...(swing < 1 ? { swing } : {}) } : l)) };
};

/** Whether a pattern can have steps of `grid` ticks and still be as long as it is. */
export const gridFits = (p: Pattern, grid: number) => patternTicks(p) % grid === 0 && patternTicks(p) / grid <= DAW_LIMITS.steps;
/**
 * Give the steps another length. The pattern stays as long as it was. A hit goes to the nearest new step;
 * one that was moved off its step on purpose stays exactly where it sounds. Of two on one step the louder stays.
 */
export function setGrid(p: Pattern, grid: number): Pattern {
  const old = stepTicks(p);
  if (grid === old || !GRIDS.includes(grid) || !gridFits(p, grid)) return p;
  const steps = patternTicks(p) / grid;
  const lanes = p.lanes.map((l) => {
    const next = new Map<number, Step>();
    for (const s of l.steps) {
      const tick = s.at * old + (s.shift ?? 0), at = Math.min(steps - 1, Math.max(0, Math.round(tick / grid))), there = next.get(at);
      if (!there || there.vel < s.vel) next.set(at, { at, vel: s.vel, prob: s.prob, ...stepExtras({ ...s, shift: s.shift ? tick - at * grid : 0 }) });
    }
    return { ...l, steps: [...next.values()].sort(byPlace) };
  });
  const { grid: _g, ...rest } = p;
  return { ...rest, steps, ...(grid === STEP_TICKS ? {} : { grid }), lanes };
}

/** Shorter loses what no longer fits. Longer goes on with what there was, so a beat keeps playing; an odd rest stays empty. */
export function resizePattern(p: Pattern, steps: number): Pattern {
  const n = Math.min(DAW_LIMITS.steps, Math.max(1, Math.round(steps)));
  if (n === p.steps) return p;
  const rounds = Math.max(1, Math.floor(n / p.steps));
  const lanes = p.lanes.map((l) => ({ ...l, steps: Array.from({ length: rounds }, (_, r) => l.steps.map((s) => ({ ...s, at: s.at + r * p.steps }))).flat().filter((s) => s.at < n) })).filter((l) => l.steps.length);
  return { ...p, steps: n, lanes };
}
/** Put the beat of `from` into `into`, which keeps its own name. */
export const pastePattern = (into: Pattern, from: Pattern): Pattern => ({ ...from, id: into.id, name: into.name });
export const clearPattern = (p: Pattern): Pattern => (p.lanes.length ? { ...p, lanes: [] } : p);

/**
 * The step that is meant by a hit at `tick` of a pattern: the nearest one, counting swing. Shortly
 * before the end is the first step of the next round.
 */
export function nearestStep(p: Pick<Pattern, 'steps' | 'swing' | 'grid'>, tick: number, share = 1): number {
  const place = (at: number) => at * stepTicks(p) + swingOf(p, at, p.swing * share);
  let best = 0, off = Infinity;
  for (let at = 0; at <= p.steps; at++) { const d = Math.abs((at === p.steps ? patternTicks(p) : place(at)) - tick); if (d < off) { off = d; best = at; } }
  return best % p.steps;
}

// ---------- the patterns of a song ----------

/** "Beat", "Beat 2", "Beat 3", whichever is free. */
export function freeName(p: Pick<Project, 'patterns'>, base: string): string {
  const taken = new Set(p.patterns.map((x) => x.name)), stem = base.replace(/ \d+$/, '').slice(0, 36) || 'Beat';
  for (let i = 1; ; i++) { const name = i === 1 ? stem : `${stem} ${i}`; if (!taken.has(name)) return name; }
}
export const addPattern = <P extends Project>(p: P, pattern: Pattern): P => (p.patterns.length >= DAW_LIMITS.patterns ? p : { ...p, patterns: [...p.patterns, pattern] });
export function editPattern<P extends Project>(p: P, id: string, fn: (x: Pattern) => Pattern): P {
  const old = p.patterns.find((x) => x.id === id), next = old && fn(old);
  return !next || next === old ? p : { ...p, patterns: p.patterns.map((x) => (x === old ? next : x)) };
}
export const renamePattern = <P extends Project>(p: P, id: string, name: string): P => (name.trim() ? editPattern(p, id, (x) => ({ ...x, name: name.trim().slice(0, 40) })) : p);
export function duplicatePattern<P extends Project>(p: P, id: string, copyId = uid() + uid()): P {
  const i = p.patterns.findIndex((x) => x.id === id);
  if (i < 0 || p.patterns.length >= DAW_LIMITS.patterns) return p;
  const copy = { ...p.patterns[i], id: copyId, name: freeName(p, p.patterns[i].name) };
  return { ...p, patterns: [...p.patterns.slice(0, i + 1), copy, ...p.patterns.slice(i + 1)] };
}
/** Takes its blocks off the timeline as well. */
export const removePattern = <P extends Project>(p: P, id: string): P => ({ ...p, patterns: p.patterns.filter((x) => x.id !== id), blocks: p.blocks.filter((b) => b.patternId !== id) });

// ---------- blocks on the timeline ----------

export const blocksOf = (p: Pick<Project, 'blocks'>, trackId: string): PatternBlock[] => p.blocks.filter((b) => b.trackId === trackId).sort((a, b) => a.start - b.start);
/** The block of a track that sounds at a tick. */
export const blockAt = (p: Pick<Project, 'blocks'>, trackId: string, tick: number) => p.blocks.find((b) => b.trackId === trackId && tick >= b.start && tick < b.start + b.length);

const makeRoom = (blocks: readonly PatternBlock[], trackId: string, at: number, end: number) => blocks.flatMap((b) => {
  if (b.trackId !== trackId || b.start >= end || b.start + b.length <= at) return [b];
  return b.start < at ? [{ ...b, length: at - b.start }] : [];
});
/** Move a block or change how long it is. What it lands on gives way. */
export function moveBlock<P extends Project>(p: P, id: string, start: number, length: number): P {
  const b = p.blocks.find((x) => x.id === id), at = Math.max(0, Math.round(start)), long = Math.max(STEP_TICKS, Math.round(length));
  if (!b || (b.start === at && b.length === long)) return p;
  return { ...p, blocks: [...makeRoom(p.blocks.filter((x) => x.id !== id), b.trackId, at, at + long), { ...b, start: at, length: long }] };
}
/**
 * Put `rounds` rounds of a pattern on a track. What is there already gives way: a block that began
 * earlier ends here, and one that begins inside the new one goes.
 */
export function placePattern<P extends Project>(p: P, trackId: string, patternId: string, start: number, rounds = 1, id = uid() + uid()): P {
  const pattern = p.patterns.find((x) => x.id === patternId);
  if (!pattern || !p.tracks.some((t) => t.id === trackId && t.kind !== 'audio')) return p;
  const at = Math.max(0, Math.round(start)), length = patternTicks(pattern) * Math.max(1, Math.round(rounds)), end = at + length;
  const blocks = makeRoom(p.blocks, trackId, at, end);
  return blocks.length >= DAW_LIMITS.blocks ? p : { ...p, blocks: [...blocks, { id, trackId, patternId, start: at, length }] };
}
/** Put a pattern after the last block of the track. */
export const chainPattern = <P extends Project>(p: P, trackId: string, patternId: string, rounds = 1, id?: string): P =>
  placePattern(p, trackId, patternId, Math.max(0, ...blocksOf(p, trackId).map((b) => b.start + b.length)), rounds, id);
/** Play a block for another number of rounds. What it reaches into gives way. */
export function setRounds<P extends Project>(p: P, id: string, rounds: number): P {
  const b = p.blocks.find((x) => x.id === id);
  return b && rounds >= 1 ? placePattern(removeBlock(p, id), b.trackId, b.patternId, b.start, rounds, id) : p;
}
/** Put a copy of a block at `start`. It plays the same pattern. What it lands on gives way. */
export function copyBlock<P extends Project>(p: P, from: PatternBlock, start: number, id = uid() + uid()): P {
  if (!p.patterns.some((x) => x.id === from.patternId) || !p.tracks.some((t) => t.id === from.trackId && t.kind !== 'audio')) return p;
  const at = Math.max(0, Math.round(start)), blocks = makeRoom(p.blocks, from.trackId, at, at + from.length);
  return blocks.length >= DAW_LIMITS.blocks ? p : { ...p, blocks: [...blocks, { ...from, id, start: at }] };
}
/** Give a block a pattern of its own, so that changes to it are not heard in the others. */
export function makeUnique<P extends Project>(p: P, id: string, copyId = uid() + uid()): P {
  const b = p.blocks.find((x) => x.id === id), next = b ? duplicatePattern(p, b.patternId, copyId) : p;
  return next === p ? p : { ...next, blocks: next.blocks.map((x) => (x.id === id ? { ...x, patternId: copyId } : x)) };
}
export const removeBlock = <P extends Project>(p: P, id: string): P => (p.blocks.some((b) => b.id === id) ? { ...p, blocks: p.blocks.filter((b) => b.id !== id) } : p);

/** Put patterns on a track one after the other, as new ones of the song. Null when there is no room. */
export function placeAll<P extends Project>(p: P, trackId: string, list: readonly Pattern[], start: number): P | null {
  if (p.patterns.length + list.length > DAW_LIMITS.patterns || p.blocks.length + list.length > DAW_LIMITS.blocks) return null;
  let at = start;
  for (const x of list) { p = placePattern(addPattern(p, { ...x, name: freeName(p, x.name) }), trackId, x.id, at); at += patternTicks(x); }
  return p;
}
const beatOf = ({ steps, grid, swing, humanize, lanes }: Pattern) => JSON.stringify([steps, grid ?? 0, swing, humanize, lanes.map((l) => [l.note, l.swing ?? 1, l.steps.map((s) => [s.at, s.vel, s.prob, stepExtras(s)])])]);
/**
 * The pads of a track were cut anew: patterns that still are what the cuts before gave become what the new
 * ones give. Null when they were changed by hand, or there are none, and the song is left as it is.
 */
export function renewPatterns<P extends Project>(p: P, trackId: string, was: readonly Pattern[], next: readonly Pattern[]): P | null {
  const ids = [...new Set(blocksOf(p, trackId).map((b) => b.patternId))], used = ids.flatMap((id) => p.patterns.filter((x) => x.id === id));
  if (!used.length || used.length !== was.length || was.length !== next.length || used.some((x, i) => beatOf(x) !== beatOf(was[i]) || x.steps !== next[i].steps || x.grid !== next[i].grid)) return null;
  return { ...p, patterns: p.patterns.map((x) => { const i = used.indexOf(x); return i < 0 ? x : { ...x, lanes: next[i].lanes }; }) };
}

// ---------- to ordinary notes ----------

export interface Written<P> {
  project: P;
  /** Notes that were written. */
  count: number;
  /** Hits that lie after the last section, where there is nowhere to write a note. */
  lost: number;
  /** Notes were written into a section that repeats, and are now heard in every round of it. */
  repeats: boolean;
  /** Notes whose step had a pitch or pan of its own, which a note cannot hold. */
  plain: number;
}

/**
 * Turn blocks into notes of the sections they lie over, and take the blocks away. Chance and loose
 * timing are fixed as they were heard. The notes of a section swing with the song and those of a
 * pattern do not, so the swing of the song is taken out of them first. Of a section that repeats, each
 * place is taken from the first round in which the blocks sound there: chance and loose timing differ
 * from round to round, so the rounds together would be a denser beat than any of them.
 */
export function writeToNotes<P extends Project>(p: P, ids: ReadonlySet<string>): Written<P> {
  const chosen = p.blocks.filter((b) => ids.has(b.id));
  if (!chosen.length) return { project: p, count: 0, lost: 0, repeats: false, plain: 0 };
  const { segments } = layoutSong({ ...p, blocks: [], clips: [] } as Project);
  /** Loose timing, or being moved, puts a hit up to this much before its step. */
  const early = Math.max(...p.patterns.filter((x) => chosen.some((b) => b.patternId === x.id)).map((x) => stepTicks(x) * 0.16 + Math.max(0, ...x.lanes.flatMap((l) => l.steps.map((s) => -(s.shift ?? 0))))));
  const taken = (channel: string, seg: Segment, at: number) => segments.some((s) => s.sectionIndex === seg.sectionIndex && s.pass < seg.pass
    && chosen.some((b) => b.trackId === channel && s.start + at + early >= b.start && s.start + at + early < b.start + b.length));
  const added = new Map<number, Map<string, NoteEvent[]>>();
  let count = 0, lost = 0, repeats = false, plain = 0;
  for (const n of patternNotes({ blocks: chosen, patterns: p.patterns, tracks: p.tracks })) {
    const seg = segments.find((s) => n.tick >= s.start && n.tick < s.start + s.length);
    if (!seg) { lost++; continue; }
    const start = Math.min(seg.length - 1, Math.max(0, Math.round(unswing(n.tick - seg.start, p.playback.swing, barTicks(sectionSig(p, p.sections[seg.sectionIndex]))))));
    let of = added.get(seg.sectionIndex);
    if (!of) added.set(seg.sectionIndex, (of = new Map()));
    const list = of.get(n.channel) ?? [], there = p.sections[seg.sectionIndex].notes[n.channel] ?? [];
    of.set(n.channel, list);
    if (p.sections[seg.sectionIndex].repeat > 1) {
      repeats = true;
      if (taken(n.channel, seg, n.tick - seg.start)) continue;
    }
    if (there.some((x) => x.pitch === n.pitch && x.start === start)) continue;
    list.push(makeNote({ pitch: n.pitch, vel: clampVel(n.vel * 127), start, dur: Math.max(30, Math.round(Math.min(n.dur, seg.length - start))) }));
    count++;
    if (n.tune || n.pan) plain++;
  }
  const sections = p.sections.map((s, i) => {
    const of = added.get(i);
    return of ? { ...s, notes: { ...s.notes, ...Object.fromEntries([...of].map(([track, list]) => [track, sortNotes([...(s.notes[track] ?? []), ...list])])) } } : s;
  });
  return { project: { ...p, sections, blocks: p.blocks.filter((b) => !ids.has(b.id)) }, count, lost, repeats, plain };
}
