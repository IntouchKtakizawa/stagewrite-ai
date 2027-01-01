// Whole chords in one click, and the name of the chord that some notes make.
import { PITCH_MAX, PITCH_MIN, stepInScale, type NoteEvent } from '../../../music/notes';
import { QUALITIES, QUALITY_ORDER, scalePitchClasses, uid, type Chord, type Quality } from '../../../music/theory';
import { PPQ } from '../../../music/timing';
import { LIMITS, MAX_CHORD_BEATS, type SongKey } from '../../../state/schema';
import { nearestInScale } from './scale';

/** What the pencil adds. `key3` and `key4` are chords of three or four notes built from the scale, `song` is the chord written over the place. */
export type Stamp = 'note' | 'key3' | 'key4' | 'song' | `q:${Quality}`;
/** Fixed chords on offer. Fewer than the app knows, because the rest are quicker to add by hand. */
export const STAMP_QUALITIES: readonly Quality[] = ['', 'm', '7', 'maj7', 'm7', 'sus2', 'sus4', 'dim', 'aug', 'add9', '9', 'maj9', 'm9', '5'];
export const isStamp = (x: unknown): x is Stamp => typeof x === 'string' && (['note', 'key3', 'key4', 'song'].includes(x) || (x.startsWith('q:') && STAMP_QUALITIES.includes(x.slice(2) as Quality)));

const mod12 = (n: number) => ((n % 12) + 12) % 12;
/** The nearest pitch of a class. */
const nearest = (pitch: number, pc: number) => { const up = mod12(pc - pitch); return pitch + (up > 6 ? up - 12 : up); };

/** Pitches of a stamp at a place. `under` is the chord of the song there: without one, a chord of the key is used. */
export function stampPitches(stamp: Stamp, pitch: number, key: SongKey, inversion: number, under: Pick<Chord, 'root' | 'quality'> | undefined): number[] {
  if (stamp === 'note') return [pitch];
  let tones: number[];
  if (stamp === 'song' && under) { const root = nearest(pitch, under.root); tones = QUALITIES[under.quality].intervals.map((i) => root + i); }
  else if (stamp.startsWith('q:')) tones = QUALITIES[stamp.slice(2) as Quality].intervals.map((i) => pitch + i);
  else { const root = nearestInScale(pitch, key); tones = (stamp === 'key4' ? [0, 2, 4, 6] : [0, 2, 4]).map((d) => (d ? stepInScale(root, d, key.tonic, key.mode) : root)); }
  for (let i = 0; i < inversion && i < tones.length - 1; i++) tones = [...tones.slice(1), tones[0] + 12];
  return [...new Set(tones)].filter((p) => p >= PITCH_MIN && p <= PITCH_MAX).sort((a, b) => a - b);
}

export type Named = Pick<Chord, 'root' | 'quality' | 'bass'>;

/** The chord that these pitches make, or null when it has no name. The same notes can have two names: the one on the lowest note wins. */
export function nameChord(pitches: readonly number[]): Named | null {
  if (!pitches.length) return null;
  const low = mod12(Math.min(...pitches)), set = new Set(pitches.map(mod12)), roots = [low, ...[...set].filter((x) => x !== low).sort((a, b) => a - b)];
  if (set.size < 2) return null;
  const fits = (root: number, q: Quality, without: number | null) => {
    const tones = new Set(QUALITIES[q].intervals.filter((i) => i !== without).map((i) => mod12(root + i)));
    return tones.size === set.size && [...tones].every((t) => set.has(t));
  };
  // Players often leave the fifth out of a chord of four notes or more.
  for (const without of [null, 7]) for (const root of roots) for (const quality of QUALITY_ORDER) {
    if (without !== null && (QUALITIES[quality].intervals.length < 4 || set.size < 3)) continue;
    if (fits(root, quality, without)) return root === low ? { root, quality } : { root, quality, bass: low };
  }
  return null;
}

/** Chords that a part is likely to mean. Rarer ones would fit chance notes too easily. */
const LIKELY: readonly Quality[] = ['', 'm', '7', 'maj7', 'm7', 'dim', 'm7b5', 'sus4', 'sus2'];

/** The likeliest chord for how long each pitch class sounds. */
function guess(weight: readonly number[], low: number, key: SongKey): Named | null {
  const total = weight.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const scale = scalePitchClasses(key.tonic, key.mode);
  let best: Named | null = null, top = -Infinity;
  for (let root = 0; root < 12; root++) for (const quality of LIKELY) {
    const tones = QUALITIES[quality].intervals.map((i) => mod12(root + i));
    const inside = tones.reduce((s, t) => s + weight[t], 0) / total, missing = tones.filter((t) => weight[t] < total * 0.04).length;
    const score = inside * 2 - missing * 0.22 - (tones.length - 3) * 0.12 + (root === low ? 0.2 : 0) + (weight[root] / total) * 0.3 + (tones.every((t) => scale.includes(t)) ? 0.3 : 0) - (quality.startsWith('sus') ? 0.15 : 0);
    if (score > top + 1e-9) { top = score; best = { root, quality }; }
  }
  return best;
}

/** The harmony that a part suggests, one chord for each `step`. Silence carries the chord before it on. */
export function chordsUnder(notes: readonly NoteEvent[], { length, step, key }: { length: number; step: number; key: SongKey }): Chord[] {
  const out: Chord[] = [];
  let waiting = 0;
  for (let from = 0; from < length; from += step) {
    const to = Math.min(length, from + step), weight = Array<number>(12).fill(0);
    let low = Infinity;
    for (const n of notes) {
      const over = Math.min(to, n.start + n.dur) - Math.max(from, n.start);
      if (over <= 0) continue;
      weight[mod12(n.pitch)] += over;
      low = Math.min(low, n.pitch);
    }
    const found = guess(weight, mod12(low), key), beats = (to - from) / PPQ, last = out.at(-1);
    if (last && last.beats + beats <= MAX_CHORD_BEATS && (!found || (found.root === last.root && found.quality === last.quality))) last.beats += beats;
    else if (!found && !last) waiting += beats;
    else {
      const { root, quality } = (found ?? last)!;
      for (waiting += beats; waiting > 0; waiting -= MAX_CHORD_BEATS) out.push({ id: uid(), root, quality, beats: Math.min(waiting, MAX_CHORD_BEATS) });
      waiting = 0;
    }
  }
  return out.slice(0, LIMITS.chordsPerSection);
}
