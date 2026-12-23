// Changes to the song as a whole, and how places and lengths are written and read back.
import { GENRES, MOODS, type GenreId, type ModeId, type MoodId } from '../../music/theory';
import { clampPitch } from '../../music/notes';
import { barTicks, beatTicks, GRID_VALUES, PPQ, STEP_TICKS, type TimeSignature } from '../../music/timing';
import { transposeChord } from '../../music/theory';
import { isGenreSound, playbackForGenre, updateSection, type Project } from '../../state/project';

/** Semitones from one key to another, the short way round: up five or down six at most. */
export const nearestShift = (from: number, to: number) => { const up = (((to - from) % 12) + 12) % 12; return up > 6 ? up - 12 : up; };

export const moodFor = (mode: ModeId, now: MoodId): MoodId => (MOODS[now].mode === mode ? now : (Object.keys(MOODS) as MoodId[]).find((m) => MOODS[m].mode === mode) ?? now);
export const setMode = (p: Project, mode: ModeId): Project => (p.mode === mode ? p : { ...p, mode, mood: moodFor(mode, p.mood) });
export const setMood = (p: Project, mood: MoodId): Project => ({ ...p, mood, mode: MOODS[mood].mode });

/** The tempo follows the genre until it has been set by hand, and so does the sound of the band. */
export function setGenre(p: Project, genre: GenreId): Project {
  return {
    ...p, genre,
    bpm: p.bpm === GENRES[p.genre].bpm ? GENRES[genre].bpm : p.bpm,
    playback: isGenreSound(p.playback, p.genre) ? playbackForGenre(genre, p.playback, p.timeSig) : p.playback,
  };
}

/** Move the chords and notes of one section. The key of the song stays. */
export const transposeSection = (p: Project, index: number, semis: number): Project => updateSection(p, index, (s) => ({
  ...s, chords: s.chords.map((c) => transposeChord(c, semis)),
  notes: Object.fromEntries(Object.entries(s.notes).map(([k, list]) => [k, list.map((n) => ({ ...n, pitch: clampPitch(n.pitch + semis) }))])),
}));

/** Move one track's notes, in every section. */
export const transposeTrack = (p: Project, trackId: string, semis: number): Project => ({
  ...p, sections: p.sections.map((s) => (s.notes[trackId]?.length ? { ...s, notes: { ...s.notes, [trackId]: s.notes[trackId].map((n) => ({ ...n, pitch: clampPitch(n.pitch + semis) })) } } : s)),
});

// ---------- typed values ----------

const LETTERS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
/** "C4", "f#3", "Bb-1", or a MIDI number. Middle C is C4. */
export function parsePitch(text: string): number | null {
  const t = text.trim();
  if (/^\d{1,3}$/.test(t)) return Number(t) <= 127 ? Number(t) : null;
  const m = /^([a-g])([#b♯♭]*)(-?\d)$/i.exec(t);
  if (!m) return null;
  const shift = [...m[2]].reduce((n, c) => n + (c === '#' || c === '♯' ? 1 : -1), 0);
  const pitch = LETTERS[m[1].toLowerCase()] + shift + (Number(m[3]) + 1) * 12;
  return pitch >= 0 && pitch <= 127 ? pitch : null;
}

/** Bar.beat.sixteenth, with any ticks left over after a plus sign, so nothing is hidden. */
export function formatPlace(tick: number, ts: TimeSignature): string {
  const bar = barTicks(ts), beat = beatTicks(ts), inBar = tick % bar, inBeat = inBar % beat, over = inBeat % STEP_TICKS;
  return `${Math.floor(tick / bar) + 1}.${Math.floor(inBar / beat) + 1}.${Math.floor(inBeat / STEP_TICKS) + 1}${over ? `+${over}` : ''}`;
}
export function parsePlace(text: string, ts: TimeSignature): number | null {
  const m = /^(\d+)(?:[.:\s](\d+))?(?:[.:\s](\d+))?(?:\+(\d+))?$/.exec(text.trim());
  if (!m) return null;
  const [bar, beat, step] = [m[1], m[2] ?? '1', m[3] ?? '1'].map(Number);
  if (!bar || !beat || !step || beat > ts.num) return null;
  return (bar - 1) * barTicks(ts) + (beat - 1) * beatTicks(ts) + (step - 1) * STEP_TICKS + Number(m[4] ?? 0);
}

/** "1/8", "1/8." and "1/8t", or a number of quarter notes. */
export function formatLength(ticks: number): string {
  for (const g of GRID_VALUES) {
    if (g.ticks === ticks) return g.value.replace('T', 't');
    if (!g.value.endsWith('T') && g.ticks * 1.5 === ticks) return `${g.value}.`;
  }
  return `${Number((ticks / PPQ).toFixed(3))} q`;
}
export function parseLength(text: string): number | null {
  const t = text.trim().toLowerCase().replace(',', '.');
  const m = /^(\d+)\/(\d+)\s*(\.|t)?$/.exec(t);
  if (m) {
    const whole = (Number(m[1]) / Number(m[2])) * PPQ * 4 * (m[3] === '.' ? 1.5 : m[3] === 't' ? 2 / 3 : 1);
    return Number.isFinite(whole) && whole > 0 ? Math.round(whole) : null;
  }
  const q = /^(\d*\.?\d+)\s*q?$/.exec(t);
  return q && Number(q[1]) > 0 ? Math.round(Number(q[1]) * PPQ) : null;
}
