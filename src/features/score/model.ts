// The whole song as written music: every section once, with its bars, staves and chord symbols.
// Shared by the screen, the printed page and MusicXML. No engraver and no React in here.
import { isBassInstrument } from '../../audio/presets';
import { notatePart, sectionBars, type StaffBar } from '../../music/measures';
import { keyedSymbol, keyFifths } from '../../music/spelling';
import type { Chord, ModeId } from '../../music/theory';
import { PPQ, sameTs, type TimeSignature } from '../../music/timing';
import type { NoteEvent } from '../../music/notes';
import { sectionSig, sectionTicks, type Project, type Section, type Track } from '../../state/schema';

export interface ScoreChord { /** Ticks from the start of the bar. */ tick: number; symbol: string; chord: Chord; index: number }
export interface ScoreBar {
  /** Counted from 1 through the written score; a repeated section is counted once. */
  number: number;
  sectionIndex: number;
  sectionId: string;
  /** Name of the section, printed over its first bar. */
  name: string;
  /** Ticks from the start of the section. */
  start: number;
  ticks: number;
  ts: TimeSignature;
  /** The time signature is written in this bar: it is the first of the song, or the metre changes here. */
  signed: boolean;
  first: boolean;
  last: boolean;
  repeat: number;
  chords: ScoreChord[];
  /** Whether harmony covers this bar at its first beat. */
  harmony: boolean;
}

export const NO_NOTES: NoteEvent[] = [];

/**
 * Guitars and basses are written an octave above their sound, under a clef with an 8 below it.
 * Returns how many octaves higher the written note is.
 */
export const writtenOctave = (t: Pick<Track, 'instrument' | 'clef'>) =>
  ((isBassInstrument(t.instrument) && t.clef === 'bass') || (t.instrument.startsWith('guitar') && t.clef === 'treble') ? 1 : 0);

export interface ScoreKey { fifths: number; mode: ModeId; tonic: number }
export const scoreKey = (p: Pick<Project, 'tonic' | 'mode'>, flats: boolean): ScoreKey => ({ fifths: keyFifths(p.tonic, p.mode, flats), mode: p.mode, tonic: p.tonic });

const sectionCache = new WeakMap<Section, { key: string; bars: Omit<ScoreBar, 'number' | 'sectionIndex' | 'signed'>[] }>();

/** Every written bar of the song, in order. `song` is the metre of the song. */
export function scoreBars(sections: readonly Section[], song: TimeSignature, fifths: number): ScoreBar[] {
  const out: ScoreBar[] = [];
  sections.forEach((s, sectionIndex) => {
    const ts = sectionSig({ timeSig: song }, s), key = `${ts.num}/${ts.den}/${fifths}`;
    let hit = sectionCache.get(s);
    if (!hit || hit.key !== key) {
      const starts: { at: number; chord: Chord }[] = [];
      let t = 0;
      for (const chord of s.chords) { starts.push({ at: t, chord }); t += chord.beats * PPQ; }
      const frame = sectionBars(sectionTicks(s, ts), ts);
      hit = {
        key,
        bars: frame.map((b, i) => ({
          sectionId: s.id, name: s.name, start: b.start, ticks: b.ticks, ts, first: i === 0, last: i === frame.length - 1, repeat: s.repeat, harmony: b.start < t,
          chords: starts.flatMap((c, index) => (c.at >= b.start && c.at < b.start + b.ticks ? [{ tick: c.at - b.start, chord: c.chord, index, symbol: keyedSymbol(c.chord, fifths) }] : [])),
        })),
      };
      sectionCache.set(s, hit);
    }
    for (const b of hit.bars) out.push({ ...b, sectionIndex, signed: !out.length || !sameTs(out[out.length - 1].ts, b.ts), number: out.length + 1 });
  });
  return out;
}

const partCache = new WeakMap<readonly NoteEvent[], { key: string; chords: readonly Chord[]; bars: StaffBar[] }>();

/** The written bars of one track in one section. Editing one part leaves every other part's result in the cache. */
export function partBars(s: Section, trackId: string, song: TimeSignature, key: ScoreKey): StaffBar[] {
  const ts = sectionSig({ timeSig: song }, s);
  const notes = s.notes[trackId];
  const length = sectionTicks(s, ts);
  const ctx = { length, timeSig: ts, fifths: key.fifths, mode: key.mode, chords: s.chords };
  if (!notes?.length) return notatePart(NO_NOTES, ctx);
  const id = `${length}/${ts.num}/${ts.den}/${key.fifths}/${key.mode}`;
  const hit = partCache.get(notes);
  if (hit && hit.key === id && hit.chords === s.chords) return hit.bars;
  const bars = notatePart(notes, ctx);
  partCache.set(notes, { key: id, chords: s.chords, bars });
  return bars;
}
