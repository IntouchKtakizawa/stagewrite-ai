// The performance as plain notes: what a MIDI file or the piano roll can hold of it. Bends, pedals and the noises
// of playing stay behind.
import type { TempoMap } from '../../music/tempo';
import type { Arrangement } from '../arrange';
import { performed, type PerformedNote } from './index';

export interface PlayedNote extends PerformedNote { /** Tick it is written at, which says what it belongs to. */ written: number }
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
  return { ...arr, notes: notes.sort((a, b) => a.tick - b.tick) };
}
