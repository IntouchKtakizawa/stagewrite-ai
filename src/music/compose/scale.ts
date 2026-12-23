// Which notes fit where: the chord at a moment, the scale that goes with it, and the range a player is comfortable in.
import { chordPitchClasses, scalePitchClasses, type Chord, type ModeId } from '../theory';
import { PPQ } from '../timing';
import { INSTRUMENT_INFO, isBassInstrument, type InstrumentId } from '../../audio/presets';

export interface Key { tonic: number; mode: ModeId }
export type ChordShape = Pick<Chord, 'root' | 'quality' | 'bass'>;
export interface Span { start: number; end: number; chord: ChordShape }

export const pcOf = (n: number) => ((n % 12) + 12) % 12;

export function chordSpans(chords: readonly (ChordShape & { beats: number })[]): Span[] {
  let at = 0;
  return chords.map((chord) => { const start = at; at += chord.beats * PPQ; return { start, end: at, chord }; });
}

/** The chord sounding at `tick`, or null where the section has no harmony. */
export const chordAt = (spans: readonly Span[], tick: number): ChordShape | null => spans.find((s) => tick >= s.start && tick < s.end)?.chord ?? null;

/** The home chord, assumed where nothing is written. */
export function homeChord({ tonic, mode }: Key): ChordShape {
  const steps = scalePitchClasses(tonic, mode);
  return { root: tonic, quality: steps.includes(pcOf(tonic + 3)) && !steps.includes(pcOf(tonic + 4)) ? 'm' : '' };
}

export const tonesOf = (chord: ChordShape | null, key: Key): Set<number> => {
  const c = chord ?? homeChord(key);
  return new Set([...chordPitchClasses(c), ...(c.bass !== undefined ? [c.bass] : [])]);
};

const memo = new Map<string, Set<number>>();
/**
 * The song's scale, bent to include the chord. Over A7 in C major the C gives way to C sharp, because the
 * two would rub against each other.
 */
export function chordScale(chord: ChordShape | null, key: Key): Set<number> {
  const c = chord ?? homeChord(key);
  const id = `${c.root}|${c.quality}|${c.bass ?? ''}|${key.tonic}|${key.mode}`;
  const hit = memo.get(id);
  if (hit) return hit;
  const scale = scalePitchClasses(key.tonic, key.mode);
  const tones = chordPitchClasses(c);
  const foreign = tones.filter((t) => !scale.includes(t));
  const out = new Set(scale.filter((p) => tones.includes(p) || !foreign.some((f) => pcOf(f - p) === 1 || pcOf(p - f) === 1)));
  for (const t of tonesOf(c, key)) out.add(t);
  memo.set(id, out);
  return out;
}

/** The part of an instrument's range where a line is easy to play and to hear. */
export function comfortable(instrument: InstrumentId): [number, number] {
  const [lo, hi] = INSTRUMENT_INFO[instrument].range;
  if (isBassInstrument(instrument)) return [Math.max(lo, 28), Math.min(hi, 52)];
  const [a, b] = INSTRUMENT_INFO[instrument].category === 'Guitars' && instrument !== 'ukulele' ? [52, 79] : [57, 84];
  return [Math.max(lo, a), Math.min(hi, b)];
}

/** Every pitch between lo and hi whose pitch class is in the set. */
export function pitchesIn(pcs: ReadonlySet<number>, lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let p = Math.ceil(lo); p <= hi; p++) if (pcs.has(pcOf(p))) out.push(p);
  return out;
}

/** Position of a pitch on a ladder of scale steps, so intervals can be compared as steps. Notes off the scale round down. */
export function stepOf(pitch: number, key: Key): number {
  const steps = scalePitchClasses(key.tonic, key.mode).map((p) => pcOf(p - key.tonic));
  const rel = pitch - key.tonic;
  const oct = Math.floor(rel / 12);
  const pc = rel - oct * 12;
  let i = 0;
  for (let k = 0; k < steps.length; k++) if (steps[k] <= pc) i = k;
  return oct * steps.length + i;
}
export function pitchOfStep(step: number, key: Key): number {
  const steps = scalePitchClasses(key.tonic, key.mode).map((p) => pcOf(p - key.tonic));
  const oct = Math.floor(step / steps.length);
  return key.tonic + oct * 12 + steps[step - oct * steps.length];
}
