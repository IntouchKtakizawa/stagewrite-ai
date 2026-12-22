// Edits of a chord list. Chords follow one another without gaps, so a length or a position is all there
// is to change. Each returns the same list when nothing changes.
import { chordFunction, diatonicChords, MODES, QUALITIES, scalePitchClasses, type Chord, type ChordFunction, type ModeId, type Quality } from '../../music/theory';
import { barQuarters, beatTicks, PPQ, type TimeSignature } from '../../music/timing';
import { MAX_CHORD_BEATS } from '../../state/project';

export const CANNOT_READ = 'Try a name such as C, Am7, F#m7b5, Bbmaj9 or C/E.';
/** Shortest chord, in quarter notes: a sixteenth. */
export const MIN_BEATS = 0.25;
const tidy = (beats: number) => Math.min(MAX_CHORD_BEATS, Math.max(MIN_BEATS, Math.round(beats * 4) / 4));

export const setChordAt = (chords: Chord[], id: string, patch: Partial<Chord>): Chord[] => chords.map((c) => (c.id === id ? { ...c, ...patch } : c));
export function resize(chords: Chord[], id: string, beats: number): Chord[] {
  const v = tidy(beats);
  return chords.some((c) => c.id === id && c.beats !== v) ? setChordAt(chords, id, { beats: v }) : chords;
}
export function reorder(chords: Chord[], from: number, to: number): Chord[] {
  if (from === to || !chords[from] || to < 0 || to >= chords.length) return chords;
  const out = [...chords];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}
/** Put chords after the one with this id, or at the end. */
export function insertAfter(chords: Chord[], id: string | null, added: Chord[]): Chord[] {
  const at = chords.findIndex((c) => c.id === id);
  return at < 0 ? [...chords, ...added] : [...chords.slice(0, at + 1), ...added, ...chords.slice(at + 1)];
}

/** Where to cut a chord in two: at the nearest beat to its middle, or in half when it is no longer than a beat. */
export function splitLengths(beats: number, ts: TimeSignature): [number, number] | null {
  const beat = beatTicks(ts) / PPQ;
  const first = beats > beat ? Math.max(beat, Math.round(beats / 2 / beat) * beat) : beats / 2;
  return first >= MIN_BEATS && beats - first >= MIN_BEATS && Number.isInteger(first * 4) ? [first, beats - first] : null;
}
export function split(chords: Chord[], id: string, newId: string, ts: TimeSignature): Chord[] {
  const c = chords.find((x) => x.id === id), cut = c && splitLengths(c.beats, ts);
  if (!c || !cut) return chords;
  return insertAfter(setChordAt(chords, id, { beats: cut[0] }), id, [{ ...c, id: newId, beats: cut[1] }]);
}

/** Changing the root keeps a slash bass at the same distance: C/E becomes D/F sharp. */
export const moveRoot = (c: Chord, root: number): Chord => ({ ...c, root, bass: c.bass === undefined ? undefined : (((c.bass - c.root + root) % 12) + 12) % 12 });

/** "1 bar", "3 beats", "1.5 beats", counted in the beats of the metre. */
export function beatsLabel(beats: number, ts: TimeSignature): string {
  const bars = beats / barQuarters(ts);
  if (Number.isInteger(bars)) return `${bars} ${bars === 1 ? 'bar' : 'bars'}`;
  const n = Number(((beats * PPQ) / beatTicks(ts)).toFixed(2));
  return `${n} ${n === 1 ? 'beat' : 'beats'}`;
}

// ---------- chords to pick from ----------

export interface PaletteChord { root: number; quality: Quality; fn: ChordFunction }
export interface PaletteGroup { id: 'key' | 'borrowed' | 'leading'; label: string; about: string; chords: PaletteChord[] }

const same = (a: PaletteChord, b: PaletteChord) => a.root === b.root && a.quality === b.quality;
/** Chords of the key, chords borrowed from the parallel key, and dominants that lead to a chord of the key. */
export function palette(tonic: number, mode: ModeId, sevenths: boolean): PaletteGroup[] {
  const give = (root: number, quality: Quality): PaletteChord => ({ root, quality, fn: chordFunction({ id: '', root, quality, beats: 4 }, tonic, mode) });
  const scale = scalePitchClasses(tonic, mode);
  const inKey = (root: number, quality: Quality) => QUALITIES[quality].intervals.every((i) => scale.includes((root + i) % 12));
  const add: Partial<Record<Quality, Quality[]>> = { '': ['maj7', '7'], m: ['m7'], dim: ['m7b5', 'dim7'] };
  const form = (c: { root: number; quality: Quality }) => (sevenths ? (add[c.quality] ?? []).find((q) => inKey(c.root, q)) ?? c.quality : c.quality);
  const key = diatonicChords(tonic, mode).map((c) => give(c.root, form(c)));
  const parallel: ModeId = MODES[mode].minorish ? 'major' : 'minor';
  const other = scalePitchClasses(tonic, parallel);
  const lent = diatonicChords(tonic, parallel).filter((c) => c.quality !== 'dim').map((c) => {
    const q = sevenths ? (add[c.quality] ?? []).find((x) => QUALITIES[x].intervals.every((i) => other.includes((c.root + i) % 12))) ?? c.quality : c.quality;
    return give(c.root, q);
  }).filter((c) => !key.some((k) => same(k, c)));
  const leading = diatonicChords(tonic, mode).filter((c) => c.quality !== 'dim' && c.quality !== 'aug').map((c) => give((c.root + 7) % 12, '7'));
  return [
    { id: 'key', label: 'In the key', about: 'Built from the notes of the scale', chords: key },
    { id: 'borrowed', label: 'Borrowed', about: `From the ${MODES[parallel].label.toLowerCase()} on the same root`, chords: lent },
    { id: 'leading', label: 'Leading', about: 'Each one is the dominant of a chord in the key', chords: leading.filter((c, i) => leading.findIndex((x) => same(x, c)) === i) },
  ];
}
