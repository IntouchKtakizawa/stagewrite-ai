import { useCallback, useEffect, useRef, useState } from 'react';
import { generateProgression, GENRES, uid, type Chord } from '../music/theory';
import type { PlayEvent } from '../audio/presets';
import { playbackForGenre, SCHEMA_VERSION, type Project, type Section } from './schema';
import { getCurrentId, getSong, migrateLegacyDraft, setCurrentId, upsertSong } from './library';

export * from './schema';

export function newProject(): Project {
  const genre = 'pop' as const;
  const tonic = 0;
  const chords = generateProgression({ tonic, mode: 'major', genre, complexity: 'standard', length: 4 });
  const now = Date.now();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: uid(),
    name: 'Untitled song',
    tonic, mode: 'major', genre, mood: 'happy', complexity: 'standard', length: 4, bpm: GENRES[genre].bpm,
    sections: [{ id: uid(), name: 'Verse', chords, repeat: 1 }],
    activeSection: 0,
    notes: '',
    playback: playbackForGenre(genre),
    createdAt: now,
    updatedAt: now,
  };
}

/** A song is worth keeping once the user has changed anything in it. */
export const isTouched = (p: Project) => p.updatedAt !== p.createdAt;

/** Flatten sections (with repeats) into a timeline. */
export function buildTimeline(p: Project, only?: number): PlayEvent[] {
  const events: PlayEvent[] = [];
  let beat = 0;
  p.sections.forEach((s, si) => {
    if (only !== undefined && si !== only) return;
    for (let r = 0; r < Math.max(1, s.repeat); r++) {
      s.chords.forEach((c, ci) => {
        events.push({ chord: c, sectionIndex: si, chordIndex: ci, startBeat: beat });
        beat += c.beats;
      });
    }
  });
  return events;
}

export const updateSection = (p: Project, idx: number, fn: (s: Section) => Section): Project => ({
  ...p,
  sections: p.sections.map((s, i) => (i === idx ? fn(s) : s)),
});

const SECTION_NAMES = ['Verse', 'Pre-chorus', 'Chorus', 'Bridge', 'Outro', 'Intro'];

/** Append a new section with a freshly generated progression in the song's vibe, and select it. */
export function addSection(p: Project): Project {
  const used = new Set(p.sections.map((s) => s.name));
  const name = SECTION_NAMES.find((n) => !used.has(n)) ?? `Part ${p.sections.length + 1}`;
  const chords = generateProgression({ tonic: p.tonic, mode: p.mode, genre: p.genre, complexity: p.complexity, length: p.length });
  return { ...p, sections: [...p.sections, { id: uid(), name, chords, repeat: 1 }], activeSection: p.sections.length };
}

/** Move a chord within the active section. */
export function moveChord(p: Project, from: number, to: number): Project {
  return updateSection(p, p.activeSection, (s) => {
    if (from === to || to < 0 || to >= s.chords.length) return s;
    const chords = [...s.chords];
    const [c] = chords.splice(from, 1);
    chords.splice(to, 0, c);
    return { ...s, chords };
  });
}

/** Put a removed chord back into its section (found by id), at its old position or the end. */
export const restoreChord = (p: Project, sectionId: string, index: number, chord: Chord): Project => ({
  ...p,
  sections: p.sections.map((s) => (s.id === sectionId && !s.chords.some((c) => c.id === chord.id)
    ? { ...s, chords: [...s.chords.slice(0, index), chord, ...s.chords.slice(index)] }
    : s)),
});

/** Put a removed section back at its old position and make it active. */
export const restoreSection = (p: Project, index: number, section: Section): Project => {
  if (p.sections.some((s) => s.id === section.id)) return p;
  const at = Math.min(index, p.sections.length);
  return { ...p, sections: [...p.sections.slice(0, at), section, ...p.sections.slice(at)], activeSection: at };
};

// ---------- hook: open song, undo/redo, autosave ----------

interface History { past: Project[]; present: Project; future: Project[] }
const HISTORY_LIMIT = 60;
const AUTOSAVE_MS = 400;

function initialProject(): Project {
  const migrated = migrateLegacyDraft();
  if (migrated) return migrated;
  const id = getCurrentId();
  const saved = id ? getSong(id) : undefined;
  return saved ?? newProject();
}

export function useProject() {
  const [h, setH] = useState<History>(() => ({ past: [], present: initialProject(), future: [] }));
  // Mirror for synchronous reads inside callbacks (never read during render).
  const ref = useRef(h);
  const [saveFailed, setSaveFailed] = useState(false);
  const pendingSave = useRef<number | null>(null);

  const commit = useCallback((next: History) => { ref.current = next; setH(next); }, []);

  const save = useCallback((p: Project) => {
    if (pendingSave.current !== null) { clearTimeout(pendingSave.current); pendingSave.current = null; }
    if (!isTouched(p) && !getSong(p.id)) return true;
    const ok = upsertSong(p);
    setSaveFailed(!ok);
    return ok;
  }, []);

  // Autosave the open song shortly after every change.
  useEffect(() => {
    const p = h.present;
    setCurrentId(p.id);
    pendingSave.current = window.setTimeout(() => { pendingSave.current = null; save(p); }, AUTOSAVE_MS);
    return () => { if (pendingSave.current !== null) clearTimeout(pendingSave.current); };
  }, [h.present, save]);

  // Never lose the last few hundred milliseconds when the page is hidden or closed.
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') save(ref.current.present); };
    const onHide = () => save(ref.current.present);
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', onHide);
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('pagehide', onHide); };
  }, [save]);

  /** Apply a change. Returns the new project so a caller can later check it is still the latest. */
  const update = useCallback((fn: (p: Project) => Project, record = true): Project => {
    const prev = ref.current;
    const next = { ...fn(prev.present), updatedAt: Date.now() };
    commit(record
      ? { past: [...prev.past.slice(-HISTORY_LIMIT), prev.present], present: next, future: [] }
      : { ...prev, present: next });
    return next;
  }, [commit]);

  /** Open another song. The current one is saved first, so switching never loses work. */
  const switchTo = useCallback((p: Project) => {
    save(ref.current.present);
    commit({ past: [], present: p, future: [] });
    setCurrentId(p.id);
  }, [commit, save]);

  const undo = useCallback(() => {
    const { past, present, future } = ref.current;
    const prev = past[past.length - 1];
    if (!prev) return;
    commit({ past: past.slice(0, -1), present: { ...prev, updatedAt: Date.now() }, future: [present, ...future] });
  }, [commit]);

  const redo = useCallback(() => {
    const { past, present, future } = ref.current;
    const next = future[0];
    if (!next) return;
    commit({ past: [...past, present], present: { ...next, updatedAt: Date.now() }, future: future.slice(1) });
  }, [commit]);

  /** Undo only if `p` is still the latest state, so a toast's Undo never reverts a later edit. */
  const undoIfLatest = useCallback((p: Project) => {
    if (ref.current.present !== p) return false;
    undo();
    return true;
  }, [undo]);

  return {
    project: h.present, update, switchTo, undo, redo, undoIfLatest, saveFailed,
    canUndo: h.past.length > 0, canRedo: h.future.length > 0,
  };
}

export type ProjectApi = ReturnType<typeof useProject>;
