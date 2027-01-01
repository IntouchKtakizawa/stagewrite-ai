// Small songs for the tests of this folder: notes, chords and a style, without the rest of a project.
import { TempoMap } from '../../music/tempo';
import type { Chord } from '../../music/theory';
import { COMMON_TIME, type TimeSignature, barTicks } from '../../music/timing';
import type { Arrangement, RenderedNote } from '../arrange';
import { addInfo } from '../library/catalogue';
import type { Family, LibraryInfo } from '../library/types';
import type { PlayStyle } from '../../state/performance';
import { performed, type PerformedNote } from './index';

export const BAR = 1920;
export type Written = Partial<RenderedNote> & { pitch: number; tick: number };
export interface Setup {
  style?: PlayStyle; seed?: number; human?: boolean; bpm?: number; bars?: number; ts?: TimeSignature; sections?: Record<string, number>;
  /** Root of the chord, one for each bar. None: a song without chords. */
  chords?: readonly number[];
  /** Ways of playing that were recorded. `null`: a built-in instrument without recordings. */
  arts?: LibraryInfo['articulations'] | null;
  channel?: string;
}
const BUILT: Partial<Record<Family, RenderedNote['instrument']>> = { piano: 'piano', keys: 'epiano', organ: 'organ', mallet: 'vibraphone', bell: 'vibraphone', harp: 'piano' };

/** A set of recordings that exists for the tests alone. */
const info = (family: Family, articulations: LibraryInfo['articulations']): LibraryInfo => ({
  id: `test-${family}`, rev: 1, name: family, family, about: '', tags: [], range: [21, 108], home: 60, articulations, layers: 1, robins: 1, recordings: 1, spacing: 1, bytes: [1, 1, 1],
  like: 'piano', gm: 0, source: { title: '', author: '', url: '', version: '', licence: 'Public domain', changes: '' }, sound: { level: 0, release: 0.2, sense: family === 'organ' ? 10 : 30, voices: 64 },
});
export function arrangement(family: Family, notes: readonly Written[], o: Setup = {}): Arrangement {
  const ts = o.ts ?? COMMON_TIME, bar = barTicks(ts), channel = o.channel ?? 't1', instrument = BUILT[family] ?? 'piano';
  const bars = o.bars ?? Math.max(1, Math.ceil(Math.max(...notes.map((n) => n.tick + 1)) / bar)), chord = (root: number): Chord => ({ id: `c${root}`, root, quality: '', beats: bar / 480 });
  const set = o.arts === null ? undefined : info(family, o.arts ?? ['sustain']);
  if (set) addInfo(set);
  return {
    notes: notes.map((n) => ({ dur: 440, vel: 0.65, channel, instrument, ...n })).sort((a, b) => a.tick - b.tick),
    segments: [{ sectionIndex: 0, sectionId: 's0', pass: 0, start: 0, length: bars * bar }], total: bars * bar, timeSig: ts, metres: [{ tick: 0, ts, bar: 0 }],
    chords: (o.chords ?? []).map((root, i) => ({ sectionIndex: 0, chordIndex: i, start: i * bar, length: bar, chord: chord(root) })),
    ...(set ? { patches: { [channel]: { type: 'samples', set: set.id, name: set.name, params: {} } } } : {}),
    played: { performance: { seed: o.seed ?? 7, song: o.style ?? {}, channels: {}, sections: o.sections ?? {} }, tempo: new TempoMap(o.bpm ?? 120), swing: 0, pedals: {}, human: o.human ?? true },
  };
}
/** The notes as they are played, in order of place and pitch, without the noises. */
export const play = (family: Family, notes: readonly Written[], o: Setup = {}): PerformedNote[] =>
  (performed(arrangement(family, notes, o)).notes as PerformedNote[]).filter((n) => !n.play?.noise).sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
export const mean = (x: readonly number[]) => x.reduce((a, b) => a + b, 0) / x.length;
export const spread = (x: readonly number[]) => { const m = mean(x); return Math.sqrt(mean(x.map((v) => (v - m) ** 2))); };
/** How alike neighbours are: 0 for white noise, 1 for a line that hardly moves. */
export const follows = (x: readonly number[], lag = 1) => { const m = mean(x), d = x.map((v) => v - m); return d.slice(lag).reduce((a, v, i) => a + v * d[i], 0) / d.reduce((a, v) => a + v * v, 0); };
/** The same chord or line in every bar: `[pitches, tick, dur]`. */
export const everyBar = (bars: number, notes: readonly (readonly [number, number, number])[]): Written[] => Array.from({ length: bars }, (_, b) => notes.map(([pitch, tick, dur]) => ({ pitch, tick: b * BAR + tick, dur }))).flat();
