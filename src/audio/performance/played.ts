// The performance as plain notes and a pedal: what a MIDI file or the piano roll can hold of it. Bends and the
// noises of playing stay behind.
import type { TempoMap } from '../../music/tempo';
import { CONTROL } from '../../state/schema';
import { segmentAt, type Arrangement } from '../arrange';
import type { ControlLine } from '../controls';
import { performed, type PerformedNote } from './index';

export interface PlayedNote extends PerformedNote { /** Tick it is written at, which says what it belongs to. */ written: number }
/** When the pedal is down so that these notes sound as long as they do after the keys let go: [down, up] in ticks. */
export function pedalUnder(notes: readonly PlayedNote[]): [number, number][] {
  const out: [number, number][] = [];
  for (const [from, to] of notes.flatMap((n): [number, number][] => (n.play?.pedal && n.held !== undefined && n.dur > n.held ? [[n.tick + n.held, n.tick + n.dur]] : [])).sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to); else out.push([from, to]);
  }
  // A tick early, so that no key is up before it when both are rounded.
  return out.map(([from, to]) => [Math.max(0, Math.floor(from) - 1), Math.round(to)]);
}

/** The arrangement with its notes at the time, strength and length at which they are heard. In ticks, with fractions. */
export function asPlayed(arr: Arrangement, tempo: TempoMap): Omit<Arrangement, 'notes'> & { notes: PlayedNote[] } {
  const notes: PlayedNote[] = [];
  for (const n of performed(arr).notes as PerformedNote[]) {
    if (n.play?.noise) continue;
    const late = n.play ? n.play.shift : n.delay ?? 0;
    if (!late) { notes.push({ ...n, written: n.tick }); continue; }
    // It lasts as many seconds as it was going to, from where it falls now.
    const tick = Math.max(0, tempo.after(n.tick, late)), long = (t: number) => tempo.after(tick, tempo.between(n.tick, n.tick + t)) - tick;
    notes.push({ ...n, written: n.tick, tick, dur: long(n.dur), ...(n.held === undefined ? {} : { held: long(n.held) }) });
  }
  notes.sort((a, b) => a.tick - b.tick);
  // Where somebody played or drew the pedal it is in the song already.
  const pedalled = new Map<string, PlayedNote[]>();
  for (const n of notes) if (n.play?.pedal && !arr.played?.pedals[n.channel]?.includes(segmentAt(arr, n.written)?.sectionId ?? '')) { const l = pedalled.get(n.channel); if (l) l.push(n); else pedalled.set(n.channel, [n]); }
  const controls: Record<string, ControlLine[]> = { ...arr.moves?.controls };
  for (const [id, list] of pedalled) {
    const made = pedalUnder(list).flatMap(([down, up]) => [{ tick: down, value: 1 }, { tick: up, value: 0 }]), old = controls[id] ?? [], own = old.find((l) => l.control === CONTROL.sustain);
    if (made.length) controls[id] = [...old.filter((l) => l !== own), { control: CONTROL.sustain, points: [...(own?.points ?? []), ...made].sort((a, b) => a.tick - b.tick) }];
  }
  return { ...arr, notes, ...(pedalled.size ? { moves: { bends: {}, ...arr.moves, controls } } : {}) };
}
