// What every part of the workspace shares: the open song, what is selected, and which editor is showing.
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Project, ProjectApi, Section, Track } from '../state/project';
import type { GridValue } from '../music/timing';
import { getLayout, onLayout } from './layout';

export type Mode = 'projects' | 'studio' | 'learn' | 'tune';
export type EditorId = 'chords' | 'piano' | 'score' | 'drums' | 'mixer' | 'lyrics' | 'audio' | 'sampler' | 'play';
/** On phones one pane is shown at a time. */
export type Pane = 'arrange' | 'editor' | 'inspector';
/** What the browser at the left shows. */
export type BrowserTab = 'sounds' | 'instruments' | 'effects';
export type InspectorTab = 'details' | 'compose';
export type DialogId = 'settings' | 'export' | 'import' | 'shortcuts' | 'palette' | 'history' | 'new' | 'recording' | null;
export type ThemePref = 'system' | 'dark' | 'light';
export type Spelling = 'auto' | 'sharps' | 'flats';

export interface ToastAction { label: string; run: () => void }
/** `stay` keeps the message until it is answered or closed. */
export type ToastFn = (msg: string, action?: ToastAction, stay?: boolean) => void;

export interface Studio {
  api: ProjectApi;
  project: Project;
  section: Section;
  /** The selected track, or null when the song has none. */
  track: Track | null;
  flats: boolean;
  /** The key, for spelling chords from outside it as musicians do (B flat in C major). Undefined when sharps or flats are forced in Settings. */
  spell: { tonic: number; mode: import('../music/theory').ModeId } | undefined;
  /** Instrument for chord diagrams, as chosen in Settings. */
  diagram: import('../features/chords/ChordEditor').DiagramKind;
  setDiagram: (d: import('../features/chords/ChordEditor').DiagramKind) => void;
  toast: ToastFn;
  openDialog: (d: DialogId) => void;
  togglePlay: () => void;
  auditionChord: (c: import('../music/theory').Chord) => void;
}

export const StudioContext = createContext<Studio | null>(null);
export function useStudio(): Studio {
  const s = useContext(StudioContext);
  if (!s) throw new Error('useStudio must be used inside the workspace');
  return s;
}

/** The selected track when it holds notes. Recordings have no notes to write, engrave or compose on. */
export function useNoteTrack(): Track | null {
  const { track } = useStudio();
  return track?.kind === 'audio' ? null : track;
}

// ---------- workspace state: small, outside React, readable from anywhere ----------

export interface UiState {
  mode: Mode;
  editor: EditorId;
  pane: Pane;
  inspector: InspectorTab;
  /** Whether the inspector is showing: beside the editor on a desktop, over it on a tablet. Phones use `pane`. */
  inspectorOpen: boolean;
  /** Height of the arrangement as a share of the workspace, 0.15 .. 0.75. */
  split: number;
  grid: GridValue;
  snap: boolean;
  trackId: string | null;
  /** Selected notes in the open section of the selected track. */
  noteIds: ReadonlySet<string>;
  /** Selected chord in the open section. */
  chordId: string | null;
  /** Loop region in song ticks; null loops everything (or the section, when playing a section). */
  loopRegion: { start: number; end: number } | null;
  /** The browser at the left of the workspace, or null when it is closed. */
  browser: BrowserTab | null;
  /** Selected recordings on the timeline. The first one is open in the audio editor. */
  clipIds: ReadonlySet<string>;
  /** Selected drum blocks on the timeline. Choosing recordings lets go of them, unless both are set together. */
  blockIds: ReadonlySet<string>;
  /** The effect whose controls are open, by the id of its insert. */
  insertId: string | null;
}

const KEY = 'sw3:workspace';
const PERSISTED = ['mode', 'editor', 'pane', 'inspector', 'inspectorOpen', 'split', 'grid', 'snap'] as const;
const NONE: ReadonlySet<string> = new Set();
const DEFAULTS: UiState = {
  mode: 'studio', editor: 'chords', pane: 'editor', inspector: 'details', inspectorOpen: true, split: 0.36,
  grid: '1/16', snap: true, trackId: null, noteIds: NONE, chordId: null, loopRegion: null, browser: null, clipIds: NONE, blockIds: NONE, insertId: null,
};
const ALLOWED: Partial<Record<keyof UiState, readonly unknown[]>> = {
  mode: ['projects', 'studio', 'learn', 'tune'], editor: ['chords', 'piano', 'score', 'drums', 'mixer', 'lyrics', 'audio', 'sampler', 'play'],
  pane: ['arrange', 'editor', 'inspector'], inspector: ['details', 'compose'],
  grid: ['1/1', '1/2', '1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32'],
};

function restore(): UiState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    const out: Record<string, unknown> = { ...DEFAULTS };
    for (const k of PERSISTED) {
      const v = raw[k];
      if (typeof v === typeof DEFAULTS[k] && (!ALLOWED[k] || ALLOWED[k].includes(v))) out[k] = v;
    }
    return out as unknown as UiState;
  } catch { return DEFAULTS; }
}

let ui = restore();
/** Open or closed as last chosen on a desktop. On a tablet the inspector covers the editor, so it starts closed there and is not remembered. */
let docked = ui.inspectorOpen;
if (getLayout() === 'tablet') ui = { ...ui, inspectorOpen: false };
onLayout(() => setUi({ inspectorOpen: getLayout() === 'tablet' ? false : docked }));

const listeners = new Set<() => void>();
export const getUi = () => ui;
export function setUi(patch: Partial<UiState>) {
  const next = { ...ui, ...patch };
  // Notes belong to one track and section, so choosing another track drops the note selection.
  if (patch.trackId !== undefined && patch.trackId !== ui.trackId && !patch.noteIds) next.noteIds = NONE;
  if (patch.clipIds && !patch.blockIds) next.blockIds = NONE;
  if (getLayout() !== 'tablet') docked = next.inspectorOpen;
  ui = next;
  if (PERSISTED.some((k) => k in patch)) {
    try { localStorage.setItem(KEY, JSON.stringify({ ...Object.fromEntries(PERSISTED.map((k) => [k, ui[k]])), inspectorOpen: docked })); } catch { /* not essential */ }
  }
  listeners.forEach((l) => l());
}
export function useUi<T>(select: (s: UiState) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => select(ui));
}
export const selectNotes = (ids: Iterable<string>) => setUi({ noteIds: new Set(ids) });
/** Show or hide the inspector, whatever that means at this screen size. */
export const toggleInspector = () => {
  if (getLayout() === 'phone') setUi({ mode: 'studio', pane: ui.mode === 'studio' && ui.pane === 'inspector' ? 'editor' : 'inspector' });
  else setUi({ mode: 'studio', inspectorOpen: ui.mode !== 'studio' || !ui.inspectorOpen });
};
/** Bring an editor into view, on any screen size. */
export const showEditor = (editor: EditorId) => setUi({ mode: 'studio', editor, pane: 'editor' });
