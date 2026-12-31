// The key of a section: its own, or that of the song. Changing it, moving a section with it, and the names its notes go by.
import { clampPitch } from '../music/notes';
import { prefersFlats, transposeChord } from '../music/theory';
import { sectionKey, updateSection, type Project, type Section, type SongKey } from './project';

const turn = (pc: number, semis: number) => (((pc + semis) % 12) + 12) % 12;
export const sameKey = (a: SongKey, b: SongKey) => a.tonic === b.tonic && a.mode === b.mode;

/** Move the chords and notes of one section, and its key if it has one of its own. A section in the key of the song stays in it. */
export function transposeSection(p: Project, index: number, semis: number): Project {
  const drums = new Set(p.tracks.filter((t) => t.kind === 'drum').map((t) => t.id));
  return updateSection(p, index, (s) => ({
    ...s, ...(s.key ? { key: { ...s.key, tonic: turn(s.key.tonic, semis) } } : {}),
    chords: s.chords.map((c) => transposeChord(c, semis)),
    // The pitches of a drum track are its pads, which no key moves.
    notes: Object.fromEntries(Object.entries(s.notes).map(([k, list]) => [k, drums.has(k) ? list : list.map((n) => ({ ...n, pitch: clampPitch(n.pitch + semis) }))])),
  }));
}

/** Give a section a key of its own, or null for that of the song. `semis` moves its chords and notes along. */
export function setSectionKey(p: Project, index: number, key: SongKey | null, semis = 0): Project {
  const s = p.sections[index];
  if (!s || (!semis && (key ? !!s.key && sameKey(s.key, key) : !s.key))) return p;
  const moved = semis ? transposeSection(p, index, semis) : p;
  return updateSection(moved, index, ({ key: _was, ...rest }) => (key ? { ...rest, key: { tonic: key.tonic, mode: key.mode } } : rest));
}

export interface Names { flats: boolean; spell: SongKey | undefined }
/** How notes and chords are written in one section. Sharps or flats asked for in Settings hold in every key. */
export function namesIn(p: SongKey, s: Pick<Section, 'key'> | undefined, app: Names): Names & { key: SongKey } {
  const key = sectionKey(p, s);
  return s?.key && app.spell ? { key, flats: prefersFlats(key.tonic, key.mode), spell: key } : { key, flats: app.flats, spell: app.spell };
}
