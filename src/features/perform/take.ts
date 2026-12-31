// Putting what was played into the song. Everything here works on places in the song, not in the open section,
// so a take that runs on into the next section lands in both.
import { layoutSong, type Segment } from '../../audio/arrange';
import { CLOSE, restOf, thinned } from '../../audio/controls';
import { placeNotes, quantizeNotes, type NoteEvent } from '../../music/notes';
import { tempoOf } from '../../music/tempo';
import { barTicks } from '../../music/timing';
import { emptySection, LIMITS, partNotes, sectionSig, setPart, setSectionBars, updateSection, type Project } from '../../state/project';
import type { ControlPoint } from '../../state/schema';
import { EARLY_TICKS, takeToNote, unswing } from '../pianoroll/record';

/** The stretch that playback goes round. */
export type Round = { start: number; end: number } | null;
export interface PlayedNote { pitch: number; vel: number; /** Place in the song. */ tick: number; /** Ticks that the key was down. */ dur: number }
export interface PlayedMove { control: number; value: number; tick: number; /** Seconds, on any clock, to tell a jump from music that went on. */ sec: number }
export interface Quantise { grid: number; strength: number; swing: number; ends: boolean }

interface Spot { i: number; /** Ticks from the start of the segment. */ local: number }

const spotOf = (segments: readonly Segment[], tick: number): Spot | null => {
  const i = segments.findIndex((s) => tick >= s.start && tick < s.start + s.length);
  return i < 0 ? null : { i, local: tick - segments[i].start };
};
/** Where the music leaves a segment, and where it goes on. */
function leave(segments: readonly Segment[], { i, local }: Spot, round: Round): { at: number; to: Spot | null } {
  const s = segments[i], end = round ? round.end - s.start : Infinity;
  if (round && local < end && end <= s.length) return { at: end, to: spotOf(segments, round.start) };
  return { at: s.length, to: i + 1 < segments.length ? { i: i + 1, local: 0 } : null };
}

/** Write one played note. The song comes back as it was when there is no room for the note, or no place. */
export function placeNote(p: Project, segments: readonly Segment[], trackId: string, n: PlayedNote, round: Round, quantise: Quantise | null): Project {
  const spot = spotOf(segments, n.tick);
  if (!spot) return p;
  const barOf = (i: number) => barTicks(sectionSig(p, p.sections[segments[i].sectionIndex])), { swing } = p.playback;
  const make = (at: Spot, dur: number): NoteEvent | null => {
    const seg = segments[at.i];
    return takeToNote({ pitch: n.pitch, vel: n.vel, tick: seg.start + at.local, held: dur }, { segments: [seg], sectionIndex: seg.sectionIndex, swing, bar: barOf(at.i), repeats: false });
  };
  const out = leave(segments, spot, round), start = unswing(spot.local, swing, barOf(spot.i));
  let at = spot, note = make(spot, n.dur);
  if (out.to && out.at - start <= EARLY_TICKS) { at = out.to; note = make(at, n.dur - (out.at - start)); }
  if (note && quantise) {
    const [q] = quantizeNotes([note], new Set([note.id]), { ...quantise, bar: barOf(at.i) }), next = leave(segments, at, round);
    if (q.start < next.at) note = { ...q, dur: Math.min(q.dur, segments[at.i].length - q.start) };
    // Pulled over the end, it is the first note of what comes next.
    else if (next.to) { at = next.to; note = make(at, note.dur); }
  }
  if (!note) return p;
  const { sectionIndex } = segments[at.i], was = partNotes(p.sections[sectionIndex], trackId), now = placeNotes(was, [note]);
  return now.length > LIMITS.notesPerPart ? p : setPart(p, sectionIndex, trackId, now);
}

/** Replace the pedals and wheels of one track in one section. Without any, nothing of them is left in the song. */
export function setMoves(p: Project, sectionIndex: number, trackId: string, points: readonly ControlPoint[]): Project {
  return updateSection(p, sectionIndex, ({ controls, ...s }) => {
    const { [trackId]: _was, ...others } = controls ?? {}, all = points.length ? { ...others, [trackId]: points.slice(0, LIMITS.controls) } : others;
    return Object.keys(all).length ? { ...s, controls: all } : s;
  });
}

/** A control stands at `value` from one place to another. What was there before is written over. */
export interface Stretch { control: number; from: number; to: number; value: number }

export function paint(points: readonly ControlPoint[], stretches: readonly Stretch[]): ControlPoint[] {
  const byControl = new Map<number, ControlPoint[]>();
  for (const x of points) byControl.set(x.control, [...(byControl.get(x.control) ?? []), x]);
  for (const s of stretches) byControl.set(s.control, [...(byControl.get(s.control) ?? []).filter((x) => x.tick < s.from || x.tick >= s.to), { tick: s.from, control: s.control, value: s.value }]);
  return [...byControl.values()].flatMap((list) => thinned(list.sort((a, b) => a.tick - b.tick))).sort((a, b) => a.tick - b.tick);
}

/**
 * Write how one control was moved. From each move to the next it stands where it was put, on through the
 * sections in between. The last move is only the point where it stands: more may follow.
 */
export function placeMoves(p: Project, segments: readonly Segment[], trackId: string, moves: readonly PlayedMove[], round: Round): Project {
  const stretches = new Map<number, Stretch[]>(), tempo = tempoOf(p);
  const put = (i: number, control: number, from: number, to: number, value: number) => {
    const { sectionIndex } = segments[i], bar = barTicks(sectionSig(p, p.sections[sectionIndex])), at = (t: number) => Math.max(0, Math.round(unswing(t, p.playback.swing, bar)));
    const a = Math.min(segments[i].length - 1, at(from));
    stretches.set(sectionIndex, [...(stretches.get(sectionIndex) ?? []), { control, from: a, to: Math.max(a + 1, at(to)), value }]);
  };
  moves.forEach((a, k) => {
    const b = moves[k + 1], { control, value } = a;
    let at = spotOf(segments, a.tick);
    if (!at) return;
    // At rest it does not hold anything, so what is there already stays.
    if (!b || value === restOf(control)) { put(at.i, control, at.local, at.local + 1, value); return; }
    let left = tempo.after(a.tick, b.sec - a.sec) - a.tick + CLOSE;
    for (let guard = 0; at && left > 0 && guard < 1000; guard++) {
      const out = leave(segments, at, round), end: number = segments[at.i].start + out.at, from: number = segments[at.i].start + at.local;
      if (b.tick >= from && b.tick < end && b.tick - from <= left) { put(at.i, control, at.local, b.tick - segments[at.i].start, value); return; }
      put(at.i, control, at.local, Math.min(out.at, at.local + left), value);
      left -= end - from;
      at = out.to;
    }
  });
  for (const [i, list] of stretches) p = setMoves(p, i, trackId, paint(p.sections[i].controls?.[trackId] ?? [], list));
  return p;
}

/** Make the song reach to a place, by a longer last section or one more. */
export function reach(p: Project, tick: number): Project {
  for (let guard = 0; guard < 4; guard++) {
    const { total } = layoutSong(p);
    if (tick <= total) return p;
    const i = p.sections.length - 1, last = p.sections[i];
    const more = last && last.repeat === 1 ? setSectionBars(p, i, Math.ceil((layoutSong(p).segments.at(-1)!.length + tick - total) / barTicks(sectionSig(p, last)))) : p;
    if (more !== p) { p = more; continue; }
    if (p.sections.length >= LIMITS.sections) return p;
    p = { ...p, sections: [...p.sections, emptySection('Take', Math.min(LIMITS.bars, Math.ceil((tick - total) / barTicks(p.timeSig))))] };
  }
  return p;
}
