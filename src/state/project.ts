import { useCallback, useEffect, useRef, useState } from 'react';
import { generateProgression, GENRES, transposeChord, uid, type Chord } from '../music/theory';
import { clampPitch, type NoteEvent } from '../music/notes';
import { barQuarters, COMMON_TIME, stepsPerBar, type TimeSignature } from '../music/timing';
import { fitDrums, instrumentLabel, isBassInstrument, type InstrumentId } from '../audio/presets';
import { BAND_CHANNELS, LIMITS, playbackForGenre, SCHEMA_VERSION, type BandChannel, type PlaybackSettings, type Project, type Section, type Track } from './schema';
import { addSnapshot, getCurrentId, getSong, setCurrentId, upsertSong, writeJournal } from './library';
import { change, redo as redoStep, startHistory, undo as undoStep, type ChangeOptions, type History } from './history';

export * from './schema';

/** Stretch generated chords (always four beats) to fill one bar of the song's metre. */
export const fitToBar = (chords: Chord[], ts: TimeSignature): Chord[] => chords.map((c) => (c.beats === 4 ? { ...c, beats: barQuarters(ts) } : c));

export const emptySection = (name: string, bars = 4): Section => ({ id: uid(), name, chords: [], repeat: 1, bars, notes: {} });

export const newTrack = (instrument: InstrumentId, name = instrumentLabel(instrument)): Track => ({
  id: uid(), name, instrument, volume: 0.8, pan: 0, mute: false, solo: false, clef: isBassInstrument(instrument) ? 'bass' : 'treble',
});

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
    timeSig: COMMON_TIME,
    tracks: [newTrack('piano', 'Melody')],
    sections: [{ id: uid(), name: 'Verse', chords, repeat: 1, bars: 4, notes: {} }],
    activeSection: 0,
    notes: '',
    playback: playbackForGenre(genre),
    folder: '',
    favourite: false,
    createdAt: now,
    updatedAt: now,
  };
}

/** A song is worth keeping once the user has changed anything in it. */
export const isTouched = (p: Project) => p.updatedAt !== p.createdAt;

export const updateSection = (p: Project, idx: number, fn: (s: Section) => Section): Project => ({
  ...p,
  sections: p.sections.map((s, i) => (i === idx ? fn(s) : s)),
});

const SECTION_NAMES = ['Verse', 'Pre-chorus', 'Chorus', 'Bridge', 'Outro', 'Intro'];

/** Append a new section with a freshly generated progression in the song's vibe, and select it. */
export function addSection(p: Project): Project {
  // Anything past the limit would be dropped the next time the song is opened.
  if (p.sections.length >= LIMITS.sections) return p;
  const used = new Set(p.sections.map((s) => s.name));
  const name = SECTION_NAMES.find((n) => !used.has(n)) ?? `Part ${p.sections.length + 1}`;
  const chords = fitToBar(generateProgression({ tonic: p.tonic, mode: p.mode, genre: p.genre, complexity: p.complexity, length: p.length }), p.timeSig);
  return { ...p, sections: [...p.sections, { id: uid(), name, chords, repeat: 1, bars: p.length, notes: {} }], activeSection: p.sections.length };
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

// ---------- tracks, notes and song-wide edits ----------

export const updateTrack = (p: Project, id: string, patch: Partial<Omit<Track, 'id'>>): Project => ({
  ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
});

export const addTrack = (p: Project, track: Track): Project => (p.tracks.length >= LIMITS.tracks ? p : { ...p, tracks: [...p.tracks, track] });

export const removeTrack = (p: Project, id: string): Project => ({
  ...p,
  tracks: p.tracks.filter((t) => t.id !== id),
  sections: p.sections.map((s) => {
    if (!s.notes[id]) return s;
    const { [id]: _removed, ...notes } = s.notes;
    return { ...s, notes };
  }),
});

export const partNotes = (s: Section | undefined, trackId: string | null): NoteEvent[] => (s && trackId ? s.notes[trackId] ?? NO_NOTES : NO_NOTES);
const NO_NOTES: NoteEvent[] = [];

/** Replace the notes of one track in one section. */
export const setPart = (p: Project, sectionIndex: number, trackId: string, notes: NoteEvent[]): Project =>
  updateSection(p, sectionIndex, (s) => ({ ...s, notes: { ...s.notes, [trackId]: notes } }));

export const editPart = (p: Project, sectionIndex: number, trackId: string, fn: (n: NoteEvent[]) => NoteEvent[]): Project =>
  setPart(p, sectionIndex, trackId, fn(p.sections[sectionIndex]?.notes[trackId] ?? []));

/** Copy a section with fresh ids, right after the original. */
export function duplicateSection(p: Project, index: number): Project {
  const s = p.sections[index];
  if (!s || p.sections.length >= LIMITS.sections) return p;
  const copy: Section = {
    ...s, id: uid(), chords: s.chords.map((c) => ({ ...c, id: uid() })),
    notes: Object.fromEntries(Object.entries(s.notes).map(([k, v]) => [k, v.map((n) => ({ ...n, id: uid() }))])),
  };
  return { ...p, sections: [...p.sections.slice(0, index + 1), copy, ...p.sections.slice(index + 1)], activeSection: index + 1 };
}

export function moveSection(p: Project, from: number, to: number): Project {
  if (from === to || to < 0 || to >= p.sections.length) return p;
  const active = p.sections[p.activeSection]?.id;
  const sections = [...p.sections];
  sections.splice(to, 0, ...sections.splice(from, 1));
  return { ...p, sections, activeSection: Math.max(0, sections.findIndex((s) => s.id === active)) };
}

/** Move the whole song: key, chords and written notes together. */
export const transposeSong = (p: Project, semis: number): Project => ({
  ...p,
  tonic: (((p.tonic + semis) % 12) + 12) % 12,
  sections: p.sections.map((s) => ({
    ...s,
    chords: s.chords.map((c) => transposeChord(c, semis)),
    notes: Object.fromEntries(Object.entries(s.notes).map(([k, v]) => [k, v.map((n) => ({ ...n, pitch: clampPitch(n.pitch + semis) }))])),
  })),
});

/** Change the metre. Chords that filled whole bars keep filling them, and drum patterns are refitted. */
export function setTimeSignature(p: Project, ts: TimeSignature): Project {
  const from = barQuarters(p.timeSig), to = barQuarters(ts);
  if (p.timeSig.num === ts.num && p.timeSig.den === ts.den) return p;
  return {
    ...p, timeSig: ts,
    sections: p.sections.map((s) => ({ ...s, chords: s.chords.map((c) => (c.beats % from === 0 ? { ...c, beats: Math.min(32, (c.beats / from) * to) } : c)) })),
    playback: { ...p.playback, drums: fitDrums(p.playback.drums, stepsPerBar(ts)) },
  };
}

/** Remove a section. The last one stays, because a song always has one. */
export function removeSection(p: Project, index: number): Project {
  if (p.sections.length < 2 || !p.sections[index]) return p;
  const active = p.activeSection > index || p.activeSection === p.sections.length - 1 ? p.activeSection - 1 : p.activeSection;
  return { ...p, sections: p.sections.filter((_, i) => i !== index), activeSection: Math.max(0, active) };
}

const whole = (v: number, max: number) => Math.min(max, Math.max(1, Math.round(v)));
export const setSectionRepeat = (p: Project, index: number, repeat: number): Project => {
  const v = whole(repeat, LIMITS.repeat);
  return !p.sections[index] || p.sections[index].repeat === v ? p : updateSection(p, index, (s) => ({ ...s, repeat: v }));
};
export const setSectionBars = (p: Project, index: number, bars: number): Project => {
  const v = whole(bars, LIMITS.bars);
  return !p.sections[index] || p.sections[index].bars === v ? p : updateSection(p, index, (s) => ({ ...s, bars: v }));
};

export function moveTrack(p: Project, from: number, to: number): Project {
  if (from === to || !p.tracks[from] || to < 0 || to >= p.tracks.length) return p;
  const tracks = [...p.tracks];
  tracks.splice(to, 0, ...tracks.splice(from, 1));
  return { ...p, tracks };
}

/** Copy a track and all its notes, right after the original. */
export function duplicateTrack(p: Project, id: string, copyId = uid()): Project {
  const at = p.tracks.findIndex((t) => t.id === id);
  if (at < 0 || p.tracks.length >= LIMITS.tracks) return p;
  const copy: Track = { ...p.tracks[at], id: copyId, name: `${p.tracks[at].name.slice(0, LIMITS.trackName - 5)} copy`, solo: false };
  return {
    ...p, tracks: [...p.tracks.slice(0, at + 1), copy, ...p.tracks.slice(at + 1)],
    sections: p.sections.map((s) => (s.notes[id]?.length ? { ...s, notes: { ...s.notes, [copyId]: s.notes[id].map((n) => ({ ...n, id: uid() })) } } : s)),
  };
}

/** Put a removed track back with the notes it had in `from`. Sections added since are left alone. */
export function restoreTrack(p: Project, from: Project, id: string): Project {
  const at = from.tracks.findIndex((t) => t.id === id);
  if (at < 0 || p.tracks.some((t) => t.id === id) || p.tracks.length >= LIMITS.tracks) return p;
  const notes = new Map(from.sections.map((s) => [s.id, s.notes[id]]));
  return {
    ...p, tracks: [...p.tracks.slice(0, at), from.tracks[at], ...p.tracks.slice(at)],
    sections: p.sections.map((s) => { const n = notes.get(s.id); return n?.length ? { ...s, notes: { ...s.notes, [id]: n } } : s; }),
  };
}

export const isBand = (id: string | null): id is BandChannel => BAND_CHANNELS.some((c) => c === id);
export const updatePlayback = (p: Project, patch: Partial<PlaybackSettings>): Project => ({ ...p, playback: { ...p.playback, ...patch } });

/** Flip mute or solo on a band channel or a track. */
export function toggleChannel(p: Project, id: string, what: 'mute' | 'solo'): Project {
  if (isBand(id)) return updatePlayback(p, { [what]: { ...p.playback[what], [id]: !p.playback[what][id] } });
  return { ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, [what]: !t[what] } : t)) };
}

/** Level of any mixer channel, 0..1. */
export function setChannelVolume(p: Project, id: string, volume: number): Project {
  const v = Math.min(1, Math.max(0, volume));
  if (isBand(id) || id === 'click') return updatePlayback(p, { mix: { ...p.playback.mix, [id]: v } });
  return updateTrack(p, id, { volume: v });
}
export const channelVolume = (p: Project, id: string): number =>
  (isBand(id) || id === 'click' ? p.playback.mix[id] : p.tracks.find((t) => t.id === id)?.volume ?? 0);

// ---------- hook: open song, undo/redo, autosave ----------

const JOURNAL_MS = 150;
const AUTOSAVE_MS = 700;
/** While a song is being worked on, keep a restorable version this often. */
const SNAPSHOT_MS = 10 * 60_000;

export type SaveState = 'saved' | 'saving' | 'failed';

function initialProject(): Project {
  const id = getCurrentId();
  return (id ? getSong(id) : undefined) ?? newProject();
}

export function useProject() {
  const [h, setH] = useState<History<Project>>(() => startHistory(initialProject()));
  // Mirror for synchronous reads inside callbacks (never read during render).
  const ref = useRef(h);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const lastSaved = useRef<Project>(h.present);
  const lastSnapshot = useRef(0);

  const commit = useCallback((next: History<Project>) => { ref.current = next; setH(next); }, []);

  const save = useCallback(async (p: Project) => {
    if (p === lastSaved.current || (!isTouched(p) && !getSong(p.id))) { setSaveState((s) => (s === 'saving' ? 'saved' : s)); return true; }
    const ok = await upsertSong(p);
    if (ok) lastSaved.current = p;
    // A newer edit may have been made while this one was being written.
    if (ref.current.present === p || !ok) setSaveState(ok ? 'saved' : 'failed');
    if (ok && Date.now() - lastSnapshot.current > SNAPSHOT_MS) {
      if (lastSnapshot.current) void addSnapshot(p, 'Automatic');
      lastSnapshot.current = Date.now();
    }
    return ok;
  }, []);

  useEffect(() => {
    const p = h.present;
    setCurrentId(p.id);
    if (!isTouched(p) || p === lastSaved.current) return;
    const journal = window.setTimeout(() => writeJournal(p), JOURNAL_MS);
    const disk = window.setTimeout(() => { void save(p); }, AUTOSAVE_MS);
    return () => { clearTimeout(journal); clearTimeout(disk); };
  }, [h.present, save]);

  // Never lose the last few hundred milliseconds when the page is hidden or closed.
  useEffect(() => {
    const flush = () => { const p = ref.current.present; if (isTouched(p)) writeJournal(p); void save(p); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => { document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('pagehide', flush); };
  }, [save]);

  /** Apply a change. Returns the new project so a caller can later check it is still the latest. */
  const update = useCallback((fn: (p: Project) => Project, opts: ChangeOptions = {}): Project => {
    const prev = ref.current;
    const changed = fn(prev.present);
    if (changed === prev.present) return changed;
    const next = { ...changed, updatedAt: Date.now() };
    if (opts.record !== false || isTouched(prev.present)) setSaveState('saving');
    // Looking at another section of an untouched song is not a reason to save it.
    else next.updatedAt = prev.present.updatedAt;
    commit(change(prev, next, opts, Date.now()));
    return next;
  }, [commit]);

  /** Open another song. The current one is saved first, so switching never loses work. */
  const switchTo = useCallback((p: Project) => {
    void save(ref.current.present);
    lastSaved.current = p;
    lastSnapshot.current = 0;
    setSaveState('saved');
    commit(startHistory(p));
    setCurrentId(p.id);
  }, [commit, save]);

  const step = useCallback((fn: (x: History<Project>) => History<Project>) => {
    const next = fn(ref.current);
    if (next === ref.current) return;
    setSaveState('saving');
    commit({ ...next, present: { ...next.present, updatedAt: Date.now() } });
  }, [commit]);
  const undo = useCallback(() => step(undoStep), [step]);
  const redo = useCallback(() => step(redoStep), [step]);

  /** Undo only if `p` is still the latest state, so a toast's Undo never reverts a later edit. */
  const undoIfLatest = useCallback((p: Project) => {
    if (ref.current.present !== p) return false;
    undo();
    return true;
  }, [undo]);

  return {
    project: h.present, update, switchTo, undo, redo, undoIfLatest, saveState,
    /** Latest state, for event handlers that outlive a render. */
    current: useCallback(() => ref.current.present, []),
    canUndo: h.past.length > 0, canRedo: h.future.length > 0,
  };
}

export type ProjectApi = ReturnType<typeof useProject>;
