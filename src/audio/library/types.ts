// What a recorded instrument is: who made it, what it can do, and which file answers to which note.
import type { InstrumentId } from '../presets';
import type { Articulation } from '../../state/performance';

/** Decides how an instrument is played: see `audio/performance/behaviours`. */
export type Family = 'guitar' | 'ukulele' | 'bass' | 'piano' | 'keys' | 'organ' | 'mallet' | 'bell' | 'harp' | 'strings' | 'brass' | 'woodwind' | 'drums' | 'percussion' | 'electronic';

/** One recording, and the notes it answers to. Kept short, because a set has hundreds: it is the line of a file. */
export interface LibraryZone {
  file: string;
  /** Key it sounds at when it is played as it was recorded. In a kit, the key that plays it. */
  root: number;
  /** Semitones, with fractions, that bring it in tune. */
  tune?: number;
  lo: number; hi: number;
  /** Loudness it answers to, 1..127, both included. Every one when missing. */
  vlo?: number; vhi?: number;
  /** Which of several recordings of the same note it is, from 0. */
  rr?: number;
  /** 'sustain' when missing. */
  art?: Articulation | 'release' | 'pedal-down' | 'pedal-up' | 'fret' | 'slide';
  /** String it was recorded on, 0 for the lowest sounding. */
  string?: number;
  stroke?: 'down' | 'up';
  /**
   * dB that bring it to its place among the others: every file is stored as loud as it can be. Keys and takes keep
   * the differences they were recorded with. Layers are evened out, because the engine makes soft notes soft.
   */
  gain?: number;
  /** Seconds between which a held note goes round. Already blended in the file. */
  loop?: readonly [from: number, to: number];
  /** 1: in every quality. 2: from Balanced on. 3: High and Studio, and always in an export. */
  tier?: 1 | 2 | 3;
  /** Pads of a kit with the same number silence each other. */
  choke?: number;
  pan?: number;
}

export interface LibraryInfo {
  /** Saved in songs. Never rename one. */
  id: string;
  /** Goes up when its recordings change. Files that were published stay as they are, because browsers keep them. */
  rev: number;
  name: string;
  /** Short name for narrow places. */
  short?: string;
  family: Family;
  about: string;
  tags: readonly string[];
  /** Lowest and highest key that sounds natural. */
  range: readonly [number, number];
  home: number;
  articulations: readonly Articulation[];
  /** Counted in the files, and shown as they are. */
  layers: number; robins: number; recordings: number;
  /** Keys between two recordings at most. */
  spacing: number;
  /** Bytes up to and including each tier. */
  bytes: readonly [number, number, number];
  /** Strings it was recorded on, from the lowest: open strings as keys. */
  strings?: readonly number[];
  /** Built-in instrument that stands in for it where it is not known: an older version of StageWrite. */
  like: InstrumentId | 'drums';
  /** General MIDI programme, counted from 0. */
  gm: number;
  source: { title: string; author: string; url: string; version: string; licence: 'CC0-1.0' | 'CC-BY-3.0' | 'CC-BY-4.0' | 'Public domain' | 'Iowa MIS'; /** Words that have to stand beside it, when the licence asks for that. */ credit?: string; changes: string };
  /** What is not as it should be, in words for the user. */
  limits?: string;
  sound: LibrarySound;
}
/** How the recordings are turned into notes. */
export interface LibrarySound {
  /** dB for the whole set, so that instruments stand at a like loudness. */
  level: number;
  /** Seconds the sound takes to die after the key goes up. */
  release: number;
  /** Seconds at the top and bottom of the range, where short strings are damped differently. Above `undamped` nothing is damped. */
  undamped?: number;
  /** It rings to its end whatever the key does: bells, cymbals. */
  rings?: boolean;
  /** dB that a note played with a tenth of full strength is softer than one with all of it. 30 is a piano, 10 an organ that hardly cares. */
  sense: number;
  /** Hz of the filter that darkens the softest note inside a layer, as a multiple of its pitch. None when missing. */
  dark?: number;
  /** dB of the release recordings against the note. */
  releaseLevel?: number;
  /** Joined to the note before, it starts this many seconds into its recording and comes in over so many. [0.06, 0.04] when missing. */
  legato?: readonly [into: number, fade: number];
  /** With one recording for each key, every other note borrows that of the key beside it, moved to its pitch, so repeated notes are not copies. */
  borrow?: boolean;
  /** dB at which notes that the pedal holds are sent through the other strings. None when missing. */
  resonance?: number;
  voices: number;
  /** One note at a time on each string or for the whole instrument. */
  mono?: 'string' | 'all';
}
/** File `zones.json` beside the recordings. */
export interface LibraryFile { version: 1; zones: LibraryZone[]; bytes: Record<string, number> }
