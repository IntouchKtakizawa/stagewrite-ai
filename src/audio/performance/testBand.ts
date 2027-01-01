// A song and instruments for the tests of the behaviours.
import { TempoMap } from '../../music/tempo';
import type { TimeSignature } from '../../music/timing';
import type { NoteTouch, PlayStyle } from '../../state/performance';
import { newPerformance, type Articulation } from '../../state/performance';
import type { Arrangement, RenderedNote } from '../arrange';
import { addInfo } from '../library/catalogue';
import type { Family, LibraryInfo } from '../library/types';
import { performed } from './index';
import type { PerformedNote } from './types';

/** Put an instrument in the catalogue that has no recordings. Returns what takes it out again. */
export const fakeSet = (id: string, family: Family, articulations: readonly Articulation[] = ['sustain'], more: Partial<LibraryInfo> = {}) => addInfo({
  id, rev: 1, name: id, family, about: '', tags: [], range: [0, 127], home: 60, articulations, layers: 3, robins: 4, recordings: 1, spacing: 3, bytes: [1, 1, 1], like: 'piano', gm: 0,
  source: { title: '', author: '', url: '', version: '', licence: 'CC0-1.0', changes: '' }, sound: { level: 0, release: 0.2, sense: 20, voices: 32 }, ...more,
});

/** [tick, ticks long, key, loudness, what is written about it]. */
export type Line = readonly [tick: number, dur: number, pitch: number, vel?: number, touch?: NoteTouch];
export const written = (lines: readonly Line[], channel = 'lead'): RenderedNote[] =>
  lines.map(([tick, dur, pitch, vel = 0.7, touch]) => ({ tick, dur, pitch, vel, channel, instrument: 'strings', ...(touch ? { touch } : {}) }));

interface Options { set?: string; style?: PlayStyle; human?: boolean; bpm?: number; seed?: number; swing?: number; bars?: number; ts?: TimeSignature; patch?: 'pads' | 'synth' }
/** A song of one section, or of sections of `bars` bars. */
export function song(notes: RenderedNote[], o: Options = {}): Arrangement {
  const ts = o.ts ?? { num: 4, den: 4 }, bar = (ts.num * 1920) / ts.den, total = Math.max(bar, Math.ceil(Math.max(0, ...notes.map((n) => n.tick + 1)) / bar) * bar), length = o.bars ? o.bars * bar : total;
  const patch = o.set ? { type: 'samples', set: o.set, name: o.set, params: {} } : o.patch ? { type: o.patch, name: '', pads: [] } : undefined, channels = [...new Set(notes.map((n) => n.channel))];
  return {
    notes: [...notes].sort((a, b) => a.tick - b.tick), chords: [], total, timeSig: ts, metres: [{ tick: 0, bar: 0, ts }],
    segments: Array.from({ length: Math.ceil(total / length) }, (_, i) => ({ sectionIndex: i, sectionId: `s${i}`, pass: 0, start: i * length, length })),
    ...(patch ? { patches: Object.fromEntries(channels.map((c) => [c, patch])) as unknown as Arrangement['patches'] } : {}),
    played: { performance: { ...newPerformance(o.seed ?? 7), song: o.style ?? {} }, tempo: new TempoMap(o.bpm ?? 120), swing: o.swing ?? 0, pedals: {}, human: o.human ?? true },
  };
}
export const play = (notes: RenderedNote[], o: Options = {}): PerformedNote[] => performed(song(notes, o)).notes;
