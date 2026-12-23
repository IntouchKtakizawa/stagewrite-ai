// Miniature drawings of real notes, as SVG path data in ticks across and 0..100 down.
// Paths are stretched by the browser, so zooming never has to build them again.
import type { Arrangement, RenderedNote, Segment } from '../../audio/arrange';
import { firstAt } from '../../audio/arrange';
import { noteSpan, type NoteEvent } from '../../music/notes';
import { STEP_TICKS } from '../../music/timing';
import type { Section } from '../../state/project';

export interface PitchRange { low: number; high: number }
/** Never zoom in on fewer pitches than this, or a repeated note would fill the lane. */
const MIN_RANGE = 14;

export function widen(r: PitchRange | null): PitchRange {
  if (!r) return { low: 60 - MIN_RANGE / 2, high: 60 + MIN_RANGE / 2 };
  const extra = Math.max(0, MIN_RANGE - (r.high - r.low));
  return { low: r.low - Math.floor(extra / 2), high: r.high + Math.ceil(extra / 2) };
}

const spans = new WeakMap<NoteEvent[], PitchRange | null>();
const spanOf = (notes: NoteEvent[]) => { let s = spans.get(notes); if (s === undefined) { s = noteSpan(notes); spans.set(notes, s); } return s; };

/** Pitches used by a track anywhere in the song, so its regions share one scale. */
export function trackRange(sections: readonly Section[], trackId: string): PitchRange {
  let out: PitchRange | null = null;
  for (const s of sections) {
    const r = s.notes[trackId]?.length ? spanOf(s.notes[trackId]) : null;
    if (r) out = out ? { low: Math.min(out.low, r.low), high: Math.max(out.high, r.high) } : { low: r.low, high: r.high };
  }
  return widen(out);
}

const round = (v: number) => Math.round(v * 10) / 10;
const box = (x: number, y: number, w: number, h: number) => `M${round(x)} ${round(y)}h${round(w)}v${round(h)}h${round(-w)}z`;

/** Notes as bars. `notes` must start at or after 0 to be drawn; ends are cut at `length`. */
export function pitchPath(notes: readonly { start: number; dur: number; pitch: number }[], length: number, { low, high }: PitchRange): string {
  const row = 100 / (high - low + 1);
  const h = Math.max(row * 0.86, 3);
  let d = '';
  for (const n of notes) {
    if (n.start >= length) continue;
    // A hair of space at the end keeps repeated notes apart.
    const w = Math.max(STEP_TICKS * 0.25, Math.min(n.dur, length - n.start) - 14);
    d += box(n.start, (high - n.pitch) * row + (row - h) / 2, w, h);
  }
  return d;
}

const DRUM_ROW: Record<string, number> = { crash: 0, open: 1, ride: 1, hat: 1, tom: 2, snare: 2, kick: 3 };
/** Drum hits as ticks in four rows: cymbals, hats, snare and toms, kick. */
export function drumPath(notes: readonly { start: number; drum?: string }[]): string {
  let d = '';
  for (const n of notes) d += box(n.start, DRUM_ROW[n.drum ?? 'kick'] * 25 + 4, STEP_TICKS * 0.55, 17);
  return d;
}

export interface BandNotes { bass: RenderedNote[]; drums: RenderedNote[]; bassRange: PitchRange }
export function bandNotes(a: Pick<Arrangement, 'notes'>): BandNotes {
  const bass: RenderedNote[] = [], drums: RenderedNote[] = [];
  let low = 127, high = 0;
  for (const n of a.notes) {
    if (n.channel === 'drums') drums.push(n);
    else if (n.channel === 'bass') { bass.push(n); low = Math.min(low, n.pitch); high = Math.max(high, n.pitch); }
  }
  return { bass, drums, bassRange: widen(bass.length ? { low, high } : null) };
}
/** The notes of one pass of a section, counted from its start. `list` must be sorted by tick. */
export function within(list: readonly RenderedNote[], seg: Pick<Segment, 'start' | 'length'>) {
  return list.slice(firstAt(list, seg.start), firstAt(list, seg.start + seg.length)).map((n) => ({ start: n.tick - seg.start, dur: n.dur, pitch: n.pitch, drum: n.drum }));
}

const parts = new WeakMap<NoteEvent[], Map<string, string>>();
/** Written notes only change when they are edited, so their drawing is kept until then. */
export function partPath(notes: NoteEvent[], length: number, range: PitchRange): string {
  let m = parts.get(notes);
  if (!m) parts.set(notes, m = new Map());
  const key = `${length}/${range.low}/${range.high}`;
  let d = m.get(key);
  if (d === undefined) { d = pitchPath(notes, length, range); m.set(key, d); }
  return d;
}
