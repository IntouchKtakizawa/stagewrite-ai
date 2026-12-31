// Pedals and wheels of a song. They are kept with each section, as they were moved. Here they become one line
// for each channel over the whole song, which playback, audio export and MIDI export all follow.
import type { NoteEvent } from '../music/notes';
import { CONTROL, type ControlPoint, type Section } from '../state/schema';

/** Where a control stands when nobody touches it. Every section begins like this, unless it has a point at its start. */
export const restOf = (control: number): number => (control === CONTROL.bend ? 0.5 : control === CONTROL.expression || control === CONTROL.volume ? 1 : 0);
/** Semitones to each side that a bend reaches when a track says nothing else. The same as in General MIDI. */
export const BEND_RANGE = 2;
export const BEND_MAX = 24;

/** The controls that are played, drawn and recorded. */
export const PLAYED_CONTROLS: readonly number[] = [CONTROL.sustain, CONTROL.bend, CONTROL.modulation, CONTROL.expression, CONTROL.pressure];

/** One control over the whole song: it jumps to each value and stays there until the next. */
export interface ControlLine { control: number; points: { tick: number; value: number }[] }

/** Index of the last point at or before `tick`, or -1. */
export function lastAt(points: readonly { tick: number }[], tick: number): number {
  let lo = 0, hi = points.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (points[mid].tick <= tick) lo = mid + 1; else hi = mid; }
  return lo - 1;
}
export const lineValue = (l: ControlLine, tick: number): number => { const i = lastAt(l.points, tick); return i < 0 ? restOf(l.control) : l.points[i].value; };

interface Span { sectionIndex: number; start: number; length: number }

export interface Moves { controls: Record<string, ControlLine[]>; /** Semitones that a channel bends, where it is not the usual two. */ bends: Record<string, number> }
let kept: { basis: unknown[]; moves: Moves | undefined } = { basis: [], moves: undefined };

/**
 * The lines of every channel that has any. `place` puts a tick of a section where the swing of the song has it,
 * and `shape` is what it goes by. The same object for as long as nothing in it changes.
 */
export function controlLines(sections: readonly Section[], segments: readonly Span[], tracks: readonly { id: string; bend?: number }[], shape: readonly unknown[], place: (s: Section, seg: Span, tick: number) => number): Moves | undefined {
  if (!sections.some((s) => s.controls)) return undefined;
  const basis = [...shape, ...tracks.flatMap((t) => [t.id, t.bend]), ...segments.flatMap((g) => [g.start, g.length, sections[g.sectionIndex].controls])];
  if (basis.length === kept.basis.length && basis.every((x, i) => Object.is(x, kept.basis[i]))) return kept.moves;
  const controls = linesOf(sections, segments, tracks, place);
  kept = { basis, moves: Object.keys(controls).length ? { controls, bends: Object.fromEntries(tracks.filter((t) => t.bend).map((t) => [t.id, t.bend!])) } : undefined };
  return kept.moves;
}

function linesOf(sections: readonly Section[], segments: readonly Span[], tracks: readonly { id: string }[], place: (s: Section, seg: Span, tick: number) => number): Record<string, ControlLine[]> {
  const out: Record<string, ControlLine[]> = {};
  for (const { id } of tracks) {
    const used = PLAYED_CONTROLS.filter((c) => sections.some((s) => s.controls?.[id]?.some((x) => x.control === c)));
    if (used.length) out[id] = used.map((control) => {
      const points: ControlLine['points'] = [];
      let now = restOf(control);
      const put = (tick: number, value: number) => {
        if (value === now) return;
        if (points.at(-1)?.tick === tick) points.pop();
        points.push({ tick, value });
        now = value;
      };
      for (const seg of segments) {
        const s = sections[seg.sectionIndex], mine = (s.controls?.[id] ?? []).filter((x) => x.control === control && x.tick < seg.length);
        if (mine[0]?.tick !== 0) put(seg.start, restOf(control));
        for (const x of mine) put(place(s, seg, seg.start + x.tick), x.value);
      }
      return { control, points };
    });
  }
  return out;
}

export const isDown = (value: number) => value >= 0.5;

/**
 * How long each note sounds while the pedal holds it: until the pedal goes up, the same key is struck again or
 * the section ends. Notes that the pedal does not hold are left out.
 */
export function pedalled(notes: readonly NoteEvent[], points: readonly ControlPoint[] | undefined, length: number): Map<NoteEvent, number> {
  const out = new Map<NoteEvent, number>(), pedal = points?.filter((x) => x.control === CONTROL.sustain && x.tick < length) ?? [];
  if (!pedal.length) return out;
  const next = new Map<number, number>();
  // From the end, so that the next time each key is struck is known.
  for (const n of [...notes].sort((a, b) => b.start - a.start)) {
    const end = Math.min(length, n.start + n.dur), i = lastAt(pedal, end), again = next.get(n.pitch) ?? Infinity;
    if (i >= 0 && isDown(pedal[i].value) && end < length) {
      const up = pedal.find((x, k) => k > i && !isDown(x.value))?.tick ?? length, till = Math.min(up, again > n.start ? again : Infinity);
      if (till > end) out.set(n, till - n.start);
    }
    if (n.start < length) next.set(n.pitch, n.start);
  }
  return out;
}

/** Closer together than this, points of a wheel say no more to the ear. Ten milliseconds at 120 BPM. */
export const CLOSE = 10;

/** One control in order of time, without repeats and without more detail than can be heard. A pedal keeps every step. */
export function thinned(points: readonly ControlPoint[]): ControlPoint[] {
  const out: ControlPoint[] = [];
  points.forEach((x, i) => {
    const last = out.at(-1), next = points[i + 1];
    if (last && last.tick === x.tick) out.pop();
    else if (last && x.control !== CONTROL.sustain && x.tick - last.tick < CLOSE && next && next.tick - x.tick < CLOSE) return;
    if ((out.at(-1)?.value ?? restOf(x.control)) !== x.value || (!out.length && last)) out.push(x);
  });
  return out;
}

/**
 * The part of a passage that falls into one section, counted from its start. What stood somewhere when the
 * section begins stands there in it too. `points` are of any controls, in order of time.
 */
export function movesIn(points: readonly ControlPoint[], start: number, end: number): ControlPoint[] {
  const before = new Map<number, number>(), out: ControlPoint[] = [];
  for (const x of points) {
    if (x.tick >= end) break;
    if (x.tick < start) before.set(x.control, x.value); else out.push({ ...x, tick: x.tick - start });
  }
  const carried = [...before].filter(([control, value]) => value !== restOf(control) && !out.some((x) => x.control === control && x.tick === 0)).map(([control, value]): ControlPoint => ({ tick: 0, control, value }));
  return [...carried, ...out];
}
