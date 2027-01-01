import { prettySymbol } from '../../components/ui';
import { noteName } from '../../music/theory';
import { ARTICULATION_NAMES } from '../../audio/library/facts';
import type { NoteEvent } from '../../music/notes';
import { barBeat, GRID_VALUES, PPQ, type TimeSignature } from '../../music/timing';

/** "C4" is middle C (MIDI 60). */
export const pitchName = (pitch: number, flats: boolean) => `${prettySymbol(noteName(pitch % 12, flats))}${Math.floor(pitch / 12) - 1}`;

export function lengthName(ticks: number): string {
  const plain = GRID_VALUES.find((g) => g.ticks === ticks);
  if (plain) return plain.label;
  const dotted = GRID_VALUES.find((g) => g.ticks * 1.5 === ticks);
  if (dotted) return `${dotted.label} dotted`;
  const quarters = Number((ticks / PPQ).toFixed(2));
  return `${quarters} quarter${quarters === 1 ? '' : 's'}`;
}

/** Bar, beat and sixteenth, counting bars on from `firstBar`. */
export function placeName(tick: number, ts: TimeSignature, firstBar = 1): string {
  const b = barBeat(tick, ts);
  return `${b.bar + firstBar - 1}.${b.beat}.${b.sixteenth}`;
}

/** How a note is played, as far as it says so itself. */
function touchName(n: NoteEvent): string {
  return [
    n.art && ARTICULATION_NAMES[n.art].toLowerCase(), n.string !== undefined && 'on a chosen string', n.stroke && `${n.stroke} stroke`, n.human !== undefined && `human touch ${Math.round(n.human * 100)}%`,
  ].filter(Boolean).map((x) => `, ${x as string}`).join('');
}

export function describeNote(n: NoteEvent, ts: TimeSignature, flats: boolean, firstBar = 1): string {
  const b = barBeat(n.start, ts);
  return `${pitchName(n.pitch, flats)}, bar ${b.bar + firstBar - 1} beat ${b.beat}, length ${lengthName(n.dur)}, velocity ${n.vel}${touchName(n)}`;
}
