// What a playing surface needs to know: which finger holds which notes, how hard a place is hit, and what lies where.
import { voicingFor } from '../../audio/arrange';
import type { ChordInstrument } from '../../audio/presets';
import { MODES, type Chord } from '../../music/theory';
import type { Project } from '../../state/project';
import type { SongKey } from '../../state/schema';

export interface Voice { press: (pitch: number, vel: number, at: number) => void; lift: (pitch: number, at: number) => void }

/** Several fingers may hold the same note, as two chords do. It ends when the last of them lets go. */
export class Fingers {
  private down = new Map<number, readonly number[]>();
  private voice: Voice;
  constructor(voice: Voice) { this.voice = voice; }
  has(finger: number) { return this.down.has(finger); }
  /** A finger that already holds something lets go of what it does not hold any more. */
  hold(finger: number, pitches: readonly number[], vel: number, at: number) {
    const was = this.down.get(finger) ?? [];
    this.down.set(finger, pitches);
    this.end(was.filter((p) => !pitches.includes(p)), at);
    for (const p of pitches) this.voice.press(p, vel, at);
  }
  release(finger: number, at: number) {
    const was = this.down.get(finger) ?? [];
    this.down.delete(finger);
    this.end(was, at);
  }
  clear() { this.down.clear(); }
  private end(pitches: readonly number[], at: number) {
    const held = new Set([...this.down.values()].flat());
    for (const p of pitches) if (!held.has(p)) this.voice.lift(p, at);
  }
}

const SOFT = 40, LOUD = 120;
/** The same loudness wherever a key is touched. */
export const EVEN = 96;
/** Soft at the top of a key and loud at its foot. `y` goes from 0 to 1. */
export const velocityAt = (y: number) => Math.round(SOFT + (LOUD - SOFT) * Math.max(0, Math.min(1, y)));

/** The narrowest key, in pixels, that a finger still finds. */
const FINGER = 44;
export interface Rows { columns: number; rows: number }
/** How many notes of a scale fit beside each other, and how many rows of them above each other. Every row is an octave, or two. */
export function scaleLayout(width: number, height: number): Rows {
  const columns = width >= 15 * 60 ? 15 : width >= 8 * FINGER ? 8 : 7;
  return { columns, rows: Math.max(1, Math.min(columns > 8 ? 2 : 4, Math.floor(height / 90))) };
}
/** The notes of the scale from low to high. The lowest row comes last, as it is drawn. */
export function scaleRows({ tonic, mode }: SongKey, octave: number, { columns, rows }: Rows): number[][] {
  const steps = MODES[mode].steps, low = 12 * (octave + 1) + tonic, per = Math.floor(columns / steps.length);
  return Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, i) => low + 12 * ((rows - 1 - r) * per + Math.floor(i / steps.length)) + steps[i % steps.length]).filter((p) => p < 128));
}
/** White keys in a row of the piano, and rows. Together they are about four octaves at most. */
export function pianoLayout(width: number, height: number): Rows {
  const columns = Math.max(7, Math.min(22, Math.floor(width / FINGER)));
  return { columns, rows: Math.max(1, Math.min(3, Math.floor(4 / Math.floor(columns / 7)), Math.floor(height / 130))) };
}
const WHITE = MODES.major.steps;
export function pianoRows(octave: number, { columns, rows }: Rows): number[][] {
  const low = 12 * (octave + 1), per = Math.floor(columns / 7), top = 12 * Math.floor((columns - 1) / 7) + WHITE[(columns - 1) % 7];
  return Array.from({ length: rows }, (_, r) => Array.from({ length: top + 1 }, (_, i) => low + 12 * (rows - 1 - r) * per + i).filter((p) => p < 128));
}

/** Pads in rows: as many as fit, as near to square as they come, and with few gaps. */
export function padLayout(count: number, width: number, height: number, least: { width: number; height: number }): { columns: number; perPage: number } {
  const most = Math.max(1, Math.floor(width / least.width)), deep = Math.max(1, Math.floor(height / least.height)), n = Math.max(1, Math.min(count, most * deep));
  let columns = most, best = Infinity;
  for (let c = 1; c <= most; c++) {
    const rows = Math.ceil(n / c);
    if (rows > deep) continue;
    const off = Math.abs(Math.log((width / c) / (height / rows))) + 1.5 * (1 - n / (c * rows));
    if (off < best - 1e-9) { best = off; columns = c; }
  }
  return { columns, perPage: columns * deep };
}

const chordKey = (a: Chord) => `${a.root} ${a.quality} ${a.bass ?? ''}`;
const distinct = (chords: readonly Chord[]) => { const seen = new Set<string>(); return chords.filter((c) => !seen.has(chordKey(c)) && !!seen.add(chordKey(c))); };
/** The chords to play along with: those of the open section, or else of the whole song. Null when nothing is written yet. */
export function songChords(p: Pick<Project, 'sections'>, sectionId: string): Chord[] | null {
  const own = distinct(p.sections.find((s) => s.id === sectionId)?.chords ?? []);
  if (own.length) return own;
  const all = distinct(p.sections.flatMap((s) => s.chords));
  return all.length ? all : null;
}
/** Each chord as the band plays it, led on from the one before. */
export function voiced(chords: readonly Chord[], instrument: ChordInstrument): { chord: Chord; notes: number[] }[] {
  const out: { chord: Chord; notes: number[] }[] = [];
  for (const chord of chords) out.push({ chord, notes: voicingFor(chord, instrument, out.at(-1)?.notes) });
  return out;
}
/** The low note under a chord: its root, or the note after the slash. */
export const bassOf = (c: Pick<Chord, 'root' | 'bass'>) => 36 + (c.bass ?? c.root);
