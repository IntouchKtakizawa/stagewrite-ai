// Between what is written and what is heard. `renderArrangement` gives the notes as written; `performed`
// (index.ts) gives the same song as a player would play it. Playback and audio export both take their notes
// from there. MIDI and notation take the written ones, unless the user asks for the performance.
import type { TempoMap } from '../../music/tempo';
import type { Metres } from '../../music/metre';
import type { Articulation } from '../../state/performance';
import type { ChordSpan, RenderedNote, Segment } from '../arrange';
import type { ParamDef } from '../fx/types';
import type { Family, LibraryInfo } from '../library/types';
import type { StylePreset } from './presets';

/** How one note is played. Everything about it is decided here, never while it is being started, so playing from the middle, loops and exports agree. */
export interface NotePlay {
  /** Seconds after its written place, or before it when negative. Never below -EARLIEST. */
  shift: number;
  /** A count that goes up with every note of the same key and kind: picks the recording among alike ones. */
  rr: number;
  art?: Articulation;
  string?: number; fret?: number;
  stroke?: 'down' | 'up';
  /** Loudness that picks the layer, 0..1, where it is not that of the note: a soft pedal is darker and not only quieter. */
  layer?: number;
  /** It is not struck but reached from the note before: hammered, pulled, slurred or slid. */
  from?: { pitch: number; /** Seconds the way takes. 0 for a hammer. */ glide: number };
  /** Semitones away from the pitch at seconds after its start: bends, scoops, falls. */
  bend?: readonly (readonly [seconds: number, semitones: number])[];
  vibrato?: { cents: number; hz: number; delay: number };
  /** Loudness over its length as [share of the length, gain]: swells, messa di voce. */
  swell?: readonly (readonly [share: number, gain: number])[];
  /** Seconds the release takes, when it is not that of the set. */
  release?: number;
  /** Loudness of the sound of letting go, 0..1. 0 leaves it out. */
  lift?: number;
  /** How far the dampers are off the strings while it sounds, 0..1. */
  pedal?: number;
  pan?: number;
  /** A sound of playing and not a note: fret squeaks, pedals, breaths. */
  noise?: 'fret' | 'slide' | 'pedal-down' | 'pedal-up';
}
export interface PerformedNote extends RenderedNote { play?: NotePlay }
/** Furthest a note may come before its place, in seconds. Must stay well inside the time playback plans ahead. */
export const EARLIEST = 0.04;

/** What a behaviour is given: one channel of the song, in order of time. */
export interface Part {
  channel: string;
  family: Family;
  /** The recordings it plays. None for a synthesiser or an old sound. */
  info?: LibraryInfo;
  /** Copies that may be changed. Add notes with `add`, and leave one out by giving it `vel` 0. */
  notes: PerformedNote[];
  /** Every parameter of the style filled in. */
  params: Readonly<Record<string, number>>;
  /** True for chords and bass of the band, which have no written notes: voicings may be chosen freely. */
  band: boolean;
  chords: readonly ChordSpan[];
  segments: readonly Segment[];
  metres: Metres;
  tempo: TempoMap;
  swing: number;
  /** Sections, by id, in which the song has a sustain pedal of its own for this channel. */
  pedalled: ReadonlySet<string>;
  /** Ticks at which the kick of any drums is struck, for those who play along with it. */
  kicks: ReadonlySet<number>;
  /** Always the same number 0..1 for the same note and `what`, wherever playback starts. */
  chance(n: RenderedNote, what: string): number;
  /** The same as a bell curve around 0, mostly within -1..1. */
  lean(n: RenderedNote, what: string): number;
  /** Share of the human touch for this note: amount of the style, of its section and of the note itself. */
  touch(n: RenderedNote): number;
}
export interface Behaviour {
  id: Family;
  /** Parameters of its own, besides those every channel has. */
  params: readonly ParamDef[];
  /** Ids of the shared parameters that mean nothing to it, so that nobody is offered them. */
  without?: readonly string[];
  /** Styles of its own, shown before those that every instrument has. */
  presets: readonly StylePreset[];
  perform(part: Part): PerformedNote[];
}
