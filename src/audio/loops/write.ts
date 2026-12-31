// A loop as notes of a song: drums as a pattern on the timeline, everything else as notes in the section it lands on.
import { barAt } from '../../music/metre';
import { makeNote, type NoteEvent } from '../../music/notes';
import { MODES } from '../../music/theory';
import { barTicks, STEP_TICKS, stepsPerBar, type TimeSignature } from '../../music/timing';
import type { PadsPatch, Patch, Pattern } from '../../state/daw';
import { newPattern, placeAll, placePattern } from '../../state/patterns';
import { addTrack, editPart, LIMITS, newTrack, partNotes, sectionKey, type Project, type Track } from '../../state/project';
import { layoutSong } from '../arrange';
import { getPreset, presetPatch } from '../instruments/presets';
import { KITS, kitPatch } from '../instruments/kits';
import type { Key } from './fit';
import { isDrumLoop, isShot, type DrumLoop, type NoteLoop, type StarterSound } from './starter';

const VEL: Record<string, number> = { X: 122, x: 100, o: 64, '.': 36 };
/** Loops are written in bars of sixteen steps. A shorter bar leaves out their end, a longer one begins them again. */
const inBar = (step: number) => step % 16;

export function patternOf(l: DrumLoop, ts: TimeSignature): Pattern {
  const bar = stepsPerBar(ts), steps = bar * l.bars;
  return {
    ...newPattern(l.name, steps, Object.entries(l.lanes).map(([note, line]) => ({
      note: Number(note),
      steps: Array.from({ length: steps }, (_, at) => ({ at, vel: VEL[line[(Math.floor(at / bar) * 16 + inBar(at % bar)) % line.length]] ?? 0, prob: 1 })).filter((s) => s.vel > 0),
    })).filter((x) => x.steps.length)),
    swing: l.swing,
  };
}

/** The tonic is the first one from `low` up, and the notes are those of the scale. */
export function pitchIn(key: Key, low: number, degree: number): number {
  const { steps } = MODES[key.mode], tonic = low + ((((key.tonic - low) % 12) + 12) % 12), octave = Math.floor(degree / 7);
  return Math.min(127, Math.max(0, tonic + octave * 12 + steps[degree - octave * 7]));
}
/** Ticks from the start of the loop. */
export function notesOf(l: NoteLoop, key: Key, ts: TimeSignature): NoteEvent[] {
  const bar = stepsPerBar(ts);
  return l.notes.flatMap(({ at, len, degree }) => {
    const b = Math.floor(at / 16), from = inBar(at);
    if (from >= bar) return [];
    // What is held to the bar line is held to the new one.
    const to = from + len >= 16 ? bar : Math.min(bar, from + len);
    return [makeNote({ pitch: pitchIn(key, l.low, degree), start: (b * bar + from) * STEP_TICKS, dur: (to - from) * STEP_TICKS, vel: from % 4 === 0 ? 100 : 86 })];
  });
}

export function patchOf(l: StarterSound): Patch {
  if (isDrumLoop(l)) return kitPatch(KITS.find((k) => k.id === l.kit)!);
  if (!isShot(l)) return presetPatch(getPreset(l.preset));
  const { sound } = l;
  if ('preset' in sound) return presetPatch(getPreset(sound.preset));
  const kit = kitPatch(KITS.find((k) => sound.drum.startsWith(`${k.id}-`))!), pad = kit.pads.find((p) => p.sound === `drum:${sound.drum}`)!;
  return { ...kit, pads: [{ ...pad, pan: 0 }] } satisfies PadsPatch;
}
export const trackOf = (l: StarterSound): Track => {
  const patch = patchOf(l), drum = patch.type === 'pads', low = !isShot(l) && !isDrumLoop(l) && l.low < 48;
  return { ...newTrack('piano', l.name.slice(0, LIMITS.trackName)), patch, ...(drum ? { kind: 'drum' as const } : {}), clef: low ? 'bass' : 'treble' };
};

export interface Laid {
  project: Project;
  trackId: string;
  /** Notes that lie past the end of the section, which were left out. */
  cut: number;
  /** Times the section is played. */
  repeat: number;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** A track that has this very sound and is free there, or a new one. */
function trackFor(p: Project, l: StarterSound, free: (t: Track) => boolean): { project: Project; id: string } | null {
  const made = trackOf(l), old = p.tracks.find((t) => t.kind === made.kind && same(t.patch, made.patch) && free(t));
  if (old) return { project: p, id: old.id };
  return p.tracks.length >= LIMITS.tracks ? null : { project: addTrack(p, made), id: made.id };
}
/**
 * Put a loop into the song at the bar that holds `tick`. 'full' when there is no room for a track or pattern, and
 * 'outside' for notes after the last section, where there is nothing to write them in.
 */
export function layLoop(p: Project, l: DrumLoop | NoteLoop, tick: number): Laid | 'full' | 'outside' {
  const layout = layoutSong(p), { start, ts } = barAt(layout.metres, tick);
  if (isDrumLoop(l)) {
    const pattern = patternOf(l, ts), end = start + l.bars * barTicks(ts);
    const to = trackFor(p, l, (t) => !p.blocks.some((b) => b.trackId === t.id && b.start < end && b.start + b.length > start));
    if (!to) return 'full';
    const known = p.patterns.find((x) => x.name === pattern.name && same({ ...x, id: '' }, { ...pattern, id: '' }));
    const project = known ? placePattern(to.project, to.id, known.id, start) : placeAll(to.project, to.id, [pattern], start);
    return !project || project.blocks.length === p.blocks.length ? 'full' : { project, trackId: to.id, cut: 0, repeat: 1 };
  }
  const seg = layout.segments.find((s) => start >= s.start && start < s.start + s.length);
  if (!seg) return 'outside';
  const section = p.sections[seg.sectionIndex], at = start - seg.start, all = notesOf(l, sectionKey(p, section), ts);
  const notes = all.filter((n) => at + n.start < seg.length).map((n) => ({ ...n, start: at + n.start, dur: Math.min(n.dur, seg.length - at - n.start) })), end = at + l.bars * barTicks(ts);
  const to = trackFor(p, l, (t) => !partNotes(section, t.id).some((n) => n.start < end && n.start + n.dur > at));
  if (!to) return 'full';
  return { project: editPart(to.project, seg.sectionIndex, to.id, (old) => [...old, ...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch)), trackId: to.id, cut: all.length - notes.length, repeat: section.repeat };
}
