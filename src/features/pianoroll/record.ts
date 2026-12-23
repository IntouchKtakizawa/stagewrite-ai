// Turning live playing into notes. Times come from the key press itself, not from when it was handled.
import { clampPitch, clampVel, MIN_NOTE_TICKS, makeNote, type NoteEvent } from '../../music/notes';
import { STEP_TICKS } from '../../music/timing';
import type { Segment } from '../../audio/arrange';
import { locate } from './geometry';

/**
 * Playback pushes the second sixteenth of every eighth note late when the song swings
 * (see renderArrangement). A recorded note must have that taken out, or it would swing twice.
 * `tick` counts from the start of the section and `bar` is the length of a bar.
 */
export function unswing(tick: number, swing: number, bar: number): number {
  const late = swing * STEP_TICKS * 0.66;
  if (!late) return tick;
  const cell = STEP_TICKS * 2;
  const inBar = tick % bar, x = inBar % cell, long = STEP_TICKS + late;
  if (inBar - x + cell > bar) return tick;
  return tick - x + (x <= long ? (x * STEP_TICKS) / long : STEP_TICKS + ((x - long) * STEP_TICKS) / (STEP_TICKS - late));
}

/** Playing this close before the section starts again means its first beat. */
export const EARLY_TICKS = 70;

export interface Take {
  pitch: number;
  vel: number;
  /** Song tick when the key went down, as heard. */
  tick: number;
  /** How long the key was held, in ticks. */
  held: number;
}

export interface TakeContext { segments: readonly Segment[]; sectionIndex: number; swing: number; bar: number; /** The music returns to the start of the section after its end. */ repeats: boolean }

/** Null when the key was pressed while another section was playing. */
export function takeToNote(t: Take, { segments, sectionIndex, swing, bar, repeats }: TakeContext): NoteEvent | null {
  const at = locate(segments, sectionIndex, t.tick);
  if (!at) return null;
  const { seg } = at;
  let start = Math.round(unswing(t.tick - seg.start, swing, bar));
  let dur = t.held;
  if (repeats && seg.length - start <= EARLY_TICKS) { dur -= seg.length - start; start = 0; }
  start = Math.min(seg.length - 1, Math.max(0, start));
  return makeNote({ pitch: clampPitch(t.pitch), vel: clampVel(t.vel), start, dur: Math.max(MIN_NOTE_TICKS, Math.round(Math.min(dur, seg.length - start))) });
}

export type MidiMessage = { type: 'on'; pitch: number; vel: number } | { type: 'off'; pitch: number } | { type: 'pedal'; down: boolean } | null;

export function parseMidi(data: ArrayLike<number>): MidiMessage {
  const kind = data[0] & 0xf0;
  if (kind === 0x90 && data[2] > 0) return { type: 'on', pitch: data[1], vel: data[2] };
  // Many keyboards send "note on with no force" instead of note off.
  if (kind === 0x80 || kind === 0x90) return { type: 'off', pitch: data[1] };
  if (kind === 0xb0 && data[1] === 64) return { type: 'pedal', down: data[2] >= 64 };
  return null;
}
