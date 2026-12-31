// The whole song as written music: every section once, with its bars, staves and chord symbols.
// Shared by the screen, the printed page and MusicXML. No engraver and no React in here.
import { isBassInstrument } from '../../audio/presets';
import { notatePart, sectionBars, type StaffBar } from '../../music/measures';
import { keyedSymbol, keyFifths } from '../../music/spelling';
import { prefersFlats, type Chord, type ModeId } from '../../music/theory';
import { groupStarts, isCompound, PPQ, type TimeSignature } from '../../music/timing';
import type { NoteEvent } from '../../music/notes';
import { layoutSong } from '../../audio/arrange';
import { sectionKey, sectionSig, sectionTicks, type Project, type Section, type Track } from '../../state/schema';

export interface ScoreChord { /** Ticks from the start of the bar. */ tick: number; symbol: string; chord: Chord; index: number }
/** A tempo written over a bar: a number, or a word where the tempo starts to change gradually. */
export interface TempoMark { /** Ticks from the start of the section, and in a bar from the start of that bar. */ tick: number; bpm?: number; word?: 'accel.' | 'rit.' }
/** What a line ends with when the next one starts in another key or metre. `was` is the key it leaves. */
export interface Caution { fifths?: number; was: number; ts?: TimeSignature }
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
  /** The key signature: sharps, or flats below zero. */
  fifths: number;
  caution?: Caution;
  tempi: TempoMark[];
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

/** The key signature of one section. `flats` is how the key of the song is written, or how every key is when Settings say so. */
export function sectionScoreKey(p: Pick<Project, 'tonic' | 'mode'>, s: Section | undefined, flats: boolean, forced: boolean): ScoreKey {
  const key = sectionKey(p, s);
  return scoreKey(key, s?.key && !forced ? prefersFlats(key.tonic, key.mode) : flats);
}

/** Where the beats of a bar are marked on a slash staff: its groups, or its single beats when it is one short group. */
export function slashTicks(bar: Pick<ScoreBar, 'ts' | 'ticks'>): number[] {
  const starts = groupStarts(bar.ts), step = 1920 / bar.ts.den;
  const all = starts.length > 1 || isCompound(bar.ts) ? starts : Array.from({ length: bar.ts.num }, (_, i) => i * step);
  return all.filter((t) => t < bar.ticks);
}

/**
 * The tempo marks of each section. A repeated section is written once, so what happens in a later pass is not on
 * paper; the section after it then starts with the tempo it is really played in.
 */
export function tempoMarks(p: Project): TempoMark[][] {
  const { segments } = layoutSong(p), points = [...(p.tempo ?? [])].sort((a, b) => a.tick - b.tick), out: TempoMark[][] = p.sections.map(() => []);
  let written: number | null = null;
  for (const seg of segments) {
    if (seg.pass) continue;
    const marks = out[seg.sectionIndex], end = seg.start + seg.length, now = points.findLast((t) => t.tick <= seg.start)?.bpm ?? p.bpm;
    if (now !== written) marks.push({ tick: 0, bpm: now });
    written = now;
    points.forEach((t, i) => {
      const from = i ? points[i - 1].tick : 0, was = i ? points[i - 1].bpm : p.bpm;
      if (t.glide && t.bpm !== was && from < end && t.tick > seg.start && from >= seg.start) marks.push({ tick: from - seg.start, word: t.bpm > was ? 'accel.' : 'rit.' });
      if (t.tick <= seg.start || t.tick >= end) return;
      if (t.bpm !== written) marks.push({ tick: t.tick - seg.start, bpm: t.bpm });
      written = t.bpm;
    });
  }
  return out;
}

const TIMES = ['', '2nd', '3rd'];
/** The song's markers by section, from the start of the section. One in a later pass of a repeat says in which. */
export function songMarks(p: Project): { tick: number; text: string }[][] {
  const out: { tick: number; text: string }[][] = p.sections.map(() => []);
  for (const seg of layoutSong(p).segments) for (const m of p.markers) {
    if (m.tick >= seg.start && m.tick < seg.start + seg.length) out[seg.sectionIndex].push({ tick: m.tick - seg.start, text: seg.pass ? `${m.name} (${TIMES[seg.pass] ?? `${seg.pass + 1}th`} time)` : m.name });
  }
  return out;
}

const sectionCache = new WeakMap<Section, { key: string; bars: Omit<ScoreBar, 'number' | 'sectionIndex' | 'signed' | 'caution' | 'tempi'>[] }>();
const NO_MARKS: TempoMark[] = [];
const groupsOfKey = (ts: TimeSignature) => `${ts.num}/${ts.den}/${ts.groups ?? ''}`;

/** Every written bar of the song, in order. `song` is the metre of the song, `keys` the key signature of each section or of all. */
export function scoreBars(sections: readonly Section[], song: TimeSignature, keys: number | readonly number[], tempi: readonly TempoMark[][] = []): ScoreBar[] {
  const out: ScoreBar[] = [];
  sections.forEach((s, sectionIndex) => {
    const ts = sectionSig({ timeSig: song }, s), fifths = typeof keys === 'number' ? keys : keys[sectionIndex], key = `${groupsOfKey(ts)}/${fifths}`;
    let hit = sectionCache.get(s);
    if (!hit || hit.key !== key) {
      const starts: { at: number; chord: Chord }[] = [];
      let t = 0;
      for (const chord of s.chords) { starts.push({ at: t, chord }); t += chord.beats * PPQ; }
      const frame = sectionBars(sectionTicks(s, ts), ts);
      hit = {
        key,
        bars: frame.map((b, i) => ({
          sectionId: s.id, name: s.name, start: b.start, ticks: b.ticks, ts, fifths, first: i === 0, last: i === frame.length - 1, repeat: s.repeat, harmony: b.start < t,
          chords: starts.flatMap((c, index) => (c.at >= b.start && c.at < b.start + b.ticks ? [{ tick: c.at - b.start, chord: c.chord, index, symbol: keyedSymbol(c.chord, fifths) }] : [])),
        })),
      };
      sectionCache.set(s, hit);
    }
    const last = out.at(-1), metre = !!last && (last.ts.num !== ts.num || last.ts.den !== ts.den);
    // A section always starts a new line, so the change is announced at the end of the line before it.
    if (last && (metre || last.fifths !== fifths)) last.caution = { was: last.fifths, ...(last.fifths !== fifths ? { fifths } : {}), ...(metre ? { ts } : {}) };
    for (const b of hit.bars) {
      const marks = tempi[sectionIndex]?.filter((m) => m.tick >= b.start && m.tick < b.start + b.ticks) ?? NO_MARKS;
      out.push({ ...b, sectionIndex, signed: b.first && (!last || metre), tempi: marks.length ? marks.map((m) => ({ ...m, tick: m.tick - b.start })) : NO_MARKS, number: out.length + 1 });
    }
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
  const id = `${length}/${groupsOfKey(ts)}/${key.fifths}/${key.mode}`;
  const hit = partCache.get(notes);
  if (hit && hit.key === id && hit.chords === s.chords) return hit.bars;
  const bars = notatePart(notes, ctx);
  partCache.set(notes, { key: id, chords: s.chords, bars });
  return bars;
}
