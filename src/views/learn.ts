// What Learn says about a song. Plain rules from music theory, worked out from the chords as they are now.
import {
  chordFunction, chordRole, chordSymbol, detectCadence, detectKey, MODES, noteName, QUALITIES, scalePitchClasses,
  type Chord, type ChordFunction, type Quality,
} from '../music/theory';
import { sectionKey, updateSection, type Project, type Section } from '../state/project';
import { namesIn, type Names } from '../state/keys';

export const FUNCTIONS: Record<ChordFunction, string> = {
  tonic: 'Home', subdominant: 'Away', dominant: 'Tension', borrowed: 'Borrowed', secondary: 'Applied', chromatic: 'Outside',
};

/** What a chord is called. A chord that only sounds like home is not called home. */
export const roleName = (c: Chord, key: Pick<Project, 'tonic' | 'mode'>): string => { const fn = chordFunction(c, key.tonic, key.mode); return fn === 'tonic' ? chordRole(c, key.tonic, key.mode).label : FUNCTIONS[fn]; };

const ENDINGS: Record<string, string> = {
  'Authentic cadence': 'V to I, the strongest way to arrive home.',
  'Plagal cadence': 'IV to I, the soft ending heard on "amen".',
  'Half cadence': 'It stops on V, so the phrase sounds unfinished and wants to go on.',
  'Deceptive cadence': 'V promises home, then goes somewhere else.',
  'Backdoor cadence': '♭VII to I, a relaxed way home that is common in rock and soul.',
  'Aeolian cadence': '♭VI to I, a broad, dramatic way home.',
  'Resolves home': 'The phrase comes to rest on the home chord.',
  'Open ending': 'It does not land on home, which suits a part that repeats or leads into another.',
};
export function endingOf(s: Section, tonic: number): { name: string; text: string } | null {
  const c = detectCadence(s.chords, tonic);
  return c && { name: c.name, text: ENDINGS[c.name] ?? c.description };
}

export function explain(c: Chord, next: Chord | undefined, p: Pick<Project, 'tonic' | 'mode'>, flats: boolean, spell?: Pick<Project, 'tonic' | 'mode'>): string {
  const fn = chordFunction(c, p.tonic, p.mode);
  const interval = (c.root - p.tonic + 12) % 12;
  const name = chordSymbol(c, flats, spell);
  if (fn === 'secondary' && next) return `${name} acts as the dominant of ${noteName((c.root + 5) % 12, flats)} for a moment, so it leans into what comes next.`;
  if (fn === 'borrowed') return `${name} is borrowed from ${noteName(p.tonic, flats)} ${MODES[p.mode].minorish ? 'major' : 'minor'}, which changes the light for a moment.`;
  if (fn === 'chromatic') return `${name} is outside the key, so it stands out.`;
  if (interval === 0) return `${name} is home. Starting or ending here sounds settled.`;
  if (fn === 'dominant') return `${name} wants to move on to the home chord${next ? `. Here it goes to ${chordSymbol(next, flats, spell)}` : ''}.`;
  if (fn === 'subdominant') return `${name} steps away from home and sets the phrase moving.`;
  return `${name} shares notes with the home chord, so it sounds like a softer version of home.`;
}

export interface Summary {
  chords: { chord: Chord; section: string; sectionIndex: number; chordIndex: number }[];
  /** One of each chord, in order of appearance. */
  unique: [string, Chord][];
  counts: Partial<Record<ChordFunction, number>>;
  outside: number;
  extended: number;
  /** The key the chords suggest, or null when there are too few to tell. */
  detected: { tonic: number; mode: Project['mode']; confidence: number } | null;
}

export function summarise(p: Pick<Project, 'sections' | 'tonic' | 'mode'>, flats: boolean, spell?: Names['spell']): Summary {
  const chords = p.sections.flatMap((s, sectionIndex) => s.chords.map((chord, chordIndex) => ({ chord, section: s.name, sectionIndex, chordIndex })));
  const unique = new Map<string, Chord>();
  const counts: Summary['counts'] = {};
  for (const { chord, sectionIndex } of chords) {
    const home = namesIn(p, p.sections[sectionIndex], { flats, spell }), name = chordSymbol(chord, home.flats, home.spell), fn = chordFunction(chord, home.key.tonic, home.key.mode);
    if (!unique.has(name)) unique.set(name, chord);
    counts[fn] = (counts[fn] ?? 0) + 1;
  }
  return {
    chords, unique: [...unique], counts,
    outside: (counts.borrowed ?? 0) + (counts.secondary ?? 0) + (counts.chromatic ?? 0),
    extended: chords.filter(({ chord }) => QUALITIES[chord.quality].intervals.length > 3).length,
    detected: unique.size > 1 ? detectKey(chords.map((x) => x.chord)) : null,
  };
}

const SEVENTHS: Partial<Record<Quality, Quality>> = { m: 'm7', dim: 'm7b5' };
/** The same chords with the seventh that belongs to the key added to each plain triad. Locked chords stay as they are. */
export function withSevenths(p: Project, sectionIndex: number): Project {
  const { tonic, mode } = sectionKey(p, p.sections[sectionIndex]), scale = scalePitchClasses(tonic, mode);
  const seventh = (c: Chord): Quality => (c.quality !== '' ? SEVENTHS[c.quality] ?? c.quality : (c.root - tonic + 12) % 12 !== 7 && scale.includes((c.root + 11) % 12) ? 'maj7' : '7');
  return updateSection(p, sectionIndex, (s) => ({ ...s, chords: s.chords.map((c) => (c.locked ? c : { ...c, quality: seventh(c) })) }));
}

/** The last chord replaced by the one a deceptive cadence goes to. */
export function withDeceptiveEnding(p: Project, sectionIndex: number): Project {
  const { tonic, mode } = sectionKey(p, p.sections[sectionIndex]), minor = MODES[mode].minorish;
  return updateSection(p, sectionIndex, (s) => ({
    ...s, chords: s.chords.map((c, i) => (i === s.chords.length - 1 ? { ...c, root: (tonic + (minor ? 8 : 9)) % 12, quality: minor ? '' : 'm', bass: undefined } : c)),
  }));
}
