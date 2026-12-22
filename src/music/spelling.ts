// Pitch spelling: which letter and accidental a MIDI pitch is written with in a given key.
// Names sit on the line of fifths (… B♭ F C G D …), where C is 0. A key signature is a window of
// seven neighbouring names, so "belongs to the key" and "is far from the key" are plain arithmetic.
import { chordSymbol, QUALITIES, type Chord, type ModeId, type Quality } from './theory';

export type Letter = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export const LETTERS: readonly Letter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const FIFTHS = 'FCGDAEB';

export interface Spelled {
  letter: Letter;
  /** -2 (double flat) .. 2 (double sharp) */
  acc: number;
  /** Scientific octave of the written name: C4 is middle C, and B♯3 sounds the same. */
  octave: number;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

/** Semitones from the mode's tonic up to the tonic of the major key with the same signature. */
const RELATIVE: Record<ModeId, number> = { major: 0, lydian: 7, mixolydian: 5, minor: 3, dorian: 10, phrygian: 8, harmonic: 3 };
/** Fifths between the mode's tonic and that major tonic. */
const TONIC_FIFTH: Record<ModeId, number> = { major: 0, lydian: -1, mixolydian: 1, minor: 3, dorian: 2, phrygian: 4, harmonic: 3 };

/** The mode a signature belongs to when a major-scale mode has to be named (MusicXML, for example). */
export const relativeMajor = (tonic: number, mode: ModeId) => mod(tonic + RELATIVE[mode], 12);

/**
 * Sharps (positive) or flats (negative) in the signature. Three signatures have two names
 * (B/C♭, F♯/G♭, C♯/D♭) and `flats` decides between them; for all others there is one sensible answer.
 */
export function keyFifths(tonic: number, mode: ModeId, flats: boolean): number {
  const major = relativeMajor(tonic, mode);
  const sharpSide = mod(major * 7, 12);
  if (sharpSide >= 5 && sharpSide <= 7) return flats ? sharpSide - 12 : sharpSide;
  return sharpSide > 7 ? sharpSide - 12 : sharpSide;
}

/** The tonic for a signature and mode, as a pitch class. */
export const tonicOf = (fifths: number, mode: ModeId) => mod(fifths * 7 - RELATIVE[mode], 12);

export const letterAt = (q: number): Letter => FIFTHS[mod(q + 1, 7)] as Letter;
export const accAt = (q: number) => Math.floor((q + 1) / 7);
const fifthOf = (letter: Letter, acc: number) => FIFTHS.indexOf(letter) - 1 + acc * 7;

/** Accidental each letter carries in the signature. */
export function keyAccidental(letter: Letter, fifths: number): number {
  const i = FIFTHS.indexOf(letter);
  if (fifths > 0) return Math.floor((fifths - i + 6) / 7);
  return -Math.floor((-fifths + i) / 7) || 0;
}

/** Line-of-fifths position for a pitch class that is diatonic in the signature, or null. */
function diatonicFifth(pc: number, fifths: number): number | null {
  for (let q = fifths - 1; q <= fifths + 5; q++) if (mod(q * 7, 12) === pc) return q;
  return null;
}

/** Letter steps above the root for each interval a chord quality can contain. */
const INTERVAL_STEPS: Record<number, number> = { 0: 0, 2: 1, 3: 2, 4: 2, 5: 3, 6: 4, 7: 4, 8: 4, 9: 5, 10: 6, 11: 6, 13: 1, 14: 1, 15: 1, 17: 3, 18: 3, 21: 5 };
const DIMINISHED: ReadonlySet<Quality> = new Set(['dim', 'dim7', 'm7b5']);

/** Name of a chord root. Roots outside the key are lowered degrees (♭III, ♭VI, ♭VII), except passing diminished chords, which rise. */
export function spellRoot(chord: Pick<Chord, 'root' | 'quality'>, fifths: number): { letter: Letter; acc: number } {
  let q = diatonicFifth(chord.root, fifths);
  if (q === null) {
    const [lo, hi] = DIMINISHED.has(chord.quality) ? [fifths + 6, fifths + 10] : [fifths - 6, fifths - 2];
    for (let i = lo; i <= hi; i++) if (mod(i * 7, 12) === chord.root) q = i;
    // Far from C this would need double accidentals; use the plain name instead.
    if (q === null || Math.abs(accAt(q)) > 1) q = plainFifth(chord.root, fifths >= 0);
  }
  return { letter: letterAt(q), acc: accAt(q) };
}

/** The name of a pitch class without double accidentals. */
function plainFifth(pc: number, sharps: boolean): number {
  const [lo, hi] = sharps ? [-1, 10] : [-6, 5];
  for (let q = lo; q <= hi; q++) if (mod(q * 7, 12) === pc) return q;
  return 0;
}

export interface SpellContext {
  /** The chord sounding under the note. */
  chord?: Pick<Chord, 'root' | 'quality'> | null;
  /** The pitch that follows in the same line: C♯ rises to D, D♭ falls to C. */
  next?: number | null;
  mode?: ModeId;
}

function at(pitch: number, q: number): Spelled {
  const letter = letterAt(q), acc = accAt(q);
  return { letter, acc, octave: Math.floor((pitch - acc) / 12) - 1 };
}

/** Spell one pitch. Notes of the key always keep their name; others follow the harmony, then the direction of the line. */
export function spellPitch(pitch: number, fifths: number, { chord, next, mode = 'major' }: SpellContext = {}): Spelled {
  const pc = mod(pitch, 12);
  const own = diatonicFifth(pc, fifths);
  if (own !== null) return at(pitch, own);

  const tonicQ = fifths + TONIC_FIFTH[mode];
  const minorish = mode === 'minor' || mode === 'harmonic' || mode === 'dorian' || mode === 'phrygian';
  // The leading note and the raised sixth of a minor key are always sharpened, even to a double sharp.
  if (minorish) {
    if (mod((tonicQ + 5) * 7, 12) === pc) return at(pitch, tonicQ + 5);
    if (mod((tonicQ + 3) * 7, 12) === pc && next !== undefined && next !== null && next > pitch) return at(pitch, tonicQ + 3);
  }

  if (chord) {
    const root = spellRoot(chord, fifths);
    const interval = QUALITIES[chord.quality].intervals.find((i) => mod(chord.root + i, 12) === pc);
    const steps = interval === undefined ? undefined : INTERVAL_STEPS[interval];
    if (steps !== undefined) {
      const letter = LETTERS[(LETTERS.indexOf(root.letter) + (interval === 9 && chord.quality === 'dim7' ? 6 : steps)) % 7];
      let acc = pc - LETTER_PC[letter];
      if (acc > 6) acc -= 12; else if (acc < -6) acc += 12;
      if (Math.abs(acc) <= 1) return at(pitch, fifthOf(letter, acc));
    }
  }

  const sharp = pick(pc, fifths + 6, fifths + 10);
  const flat = pick(pc, fifths - 6, fifths - 2);
  if (sharp !== null && flat !== null && next !== undefined && next !== null) {
    if (next === pitch + 1) return at(pitch, sharp);
    if (next === pitch - 1) return at(pitch, flat);
  }
  // Nearest to the key wins: ♯4 and ♯1 before ♭5 and ♭2, but ♭7, ♭3 and ♭6 before ♯6, ♯2 and ♯5.
  const centre = fifths + 2;
  const order = [sharp, flat].filter((q): q is number => q !== null).sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre));
  return at(pitch, order[0] ?? plainFifth(pc, fifths >= 0));
}

function pick(pc: number, lo: number, hi: number): number | null {
  for (let q = lo; q <= hi; q++) if (mod(q * 7, 12) === pc) return Math.abs(accAt(q)) > 1 ? null : q;
  return null;
}

const asciiAcc = (acc: number) => (acc < 0 ? 'b' : '#').repeat(Math.abs(acc));

/** The chord symbol with its root and bass named as the key and the notes below name them (C♭ in G♭ major, B♭ in F). */
export function keyedSymbol(chord: Pick<Chord, 'root' | 'quality' | 'bass'>, fifths: number): string {
  const root = spellRoot(chord, fifths);
  const quality = chordSymbol({ root: 0, quality: chord.quality }).slice(1);
  const symbol = root.letter + asciiAcc(root.acc) + quality;
  if (chord.bass === undefined || chord.bass === chord.root) return symbol;
  const bass = spellPitch(chord.bass + 60, fifths, { chord });
  return `${symbol}/${bass.letter}${asciiAcc(bass.acc)}`;
}

/** Sounding pitch of a written name. */
export const pitchOf = (s: Spelled) => (s.octave + 1) * 12 + LETTER_PC[s.letter] + s.acc;

/** Steps above C0 on the staff, ignoring accidentals: C4 is 28. One step is half a staff space. */
export const staffStep = (s: Pick<Spelled, 'letter' | 'octave'>) => s.octave * 7 + LETTERS.indexOf(s.letter);
export const stepName = (step: number): Pick<Spelled, 'letter' | 'octave'> => ({ letter: LETTERS[mod(step, 7)], octave: Math.floor(step / 7) });

const ACC_TEXT: Record<string, string> = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };
export const spelledName = (s: Spelled) => `${s.letter}${ACC_TEXT[s.acc] ?? ''}${s.octave}`;
const ACC_WORDS: Record<string, string> = { '-2': ' double flat', '-1': ' flat', 0: '', 1: ' sharp', 2: ' double sharp' };
/** For screen readers, which skip ♯ and ♭. */
export const spokenName = (s: Spelled) => `${s.letter}${ACC_WORDS[s.acc] ?? ''} ${s.octave}`;
