// Chord progressions as producers write them down. A plain number is the chord of the scale on that degree, as rich
// as the style and the settings ask for. With a colon the chord is exact: `b6:maj9` is a major ninth on the lowered
// sixth, counted from the key note and not from the mode, and `5:7b9/3` has another bass. A comma puts two chords
// into the time of one.
import { MODES, QUALITIES, scalePitchClasses, type Chord, type ModeId, type Quality } from '../theory';
import { pcOf } from '../compose/scale';

export type Shape = Pick<Chord, 'root' | 'quality' | 'bass'>;
const natural = (mode: ModeId): ModeId => (mode === 'harmonic' ? 'minor' : mode);

/** The chord on a degree of the scale, as rich as is asked for. Diminished triads give way to the chord a third higher, which shares two of their notes. */
export function onDegree(degree: number, tonic: number, mode: ModeId, rich: number): Shape {
  const scale = scalePitchClasses(tonic, natural(mode)), at = (k: number) => scale[(degree - 1 + k) % 7], root = at(0), up = (k: number) => pcOf(at(k) - root), third = up(2), fifth = up(4), seventh = up(6), nine = up(1) === 2;
  if (fifth === 6) return rich > 0 && degree === 2 ? { root, quality: 'm7b5' } : onDegree(((degree + 1) % 7) + 1, tonic, mode, rich);
  const minor = third === 3;
  const quality: Quality = rich <= 0 ? (minor ? 'm' : '') : rich === 1 || !nine ? (minor ? 'm7' : seventh === 11 ? 'maj7' : '7') : minor ? 'm9' : seventh === 11 ? 'maj9' : '9';
  return { root, quality };
}

const STEPS: Record<string, number> = { 1: 0, b2: 1, 2: 2, b3: 3, 3: 4, 4: 5, '#4': 6, b5: 6, 5: 7, b6: 8, 6: 9, b7: 10, 7: 11 };
/** What is left of a chord when simple ones are wanted. */
const PLAIN: Partial<Record<Quality, [seventh: Quality, triad: Quality]>> = {
  m11: ['m7', 'm'], m9: ['m7', 'm'], m7: ['m7', 'm'], madd9: ['m', 'm'], maj9: ['maj7', ''], maj7: ['maj7', ''], add9: ['add9', ''], '69': ['6', ''], '6': ['6', ''], '9': ['7', ''], '13': ['7', ''], '7b9': ['7', '7'], '7#9': ['7', '7'], '7#11': ['7', ''], '7sus4': ['7sus4', 'sus4'], add11: ['', ''],
};

/** One chord of a progression. `rich` is 0 for triads, 1 for sevenths and 2 for everything that is written. */
export function readChord(token: string, tonic: number, mode: ModeId, rich: number): Shape {
  const [name, over] = token.split('/'), [degree, quality] = name.split(':');
  if (quality === undefined && /^[1-7]$/.test(degree)) return { ...onDegree(Number(degree), tonic, mode, rich), ...(over ? { bass: pcOf(tonic + STEPS[over]) } : {}) };
  if (!(degree in STEPS) || (quality && !(quality in QUALITIES)) || (over && !(over in STEPS))) throw new Error(`No such chord: ${token}`);
  const full = (quality ?? '') as Quality, less = rich >= 2 ? full : PLAIN[full]?.[rich <= 0 ? 1 : 0] ?? full, bass = over ? pcOf(tonic + STEPS[over]) : undefined;
  return { root: pcOf(tonic + STEPS[degree]), quality: less, ...(bass !== undefined ? { bass } : {}) };
}

/** A progression as bars of one or more chords. */
export const readLoop = (text: string): string[][] => text.split(' ').map((bar) => bar.split(','));

/** Share of chords with a major third, which is how bright a progression is. */
export function brightness(text: string, mode: ModeId): number {
  const all = readLoop(text).flat().map((t) => QUALITIES[readChord(t, 0, mode, 0).quality].intervals);
  return all.filter((i) => i.includes(4)).length / all.length;
}
export const isMinor = (mode: ModeId) => MODES[mode].minorish;
