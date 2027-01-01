// What every part of the workspace shares: the open song, what is selected, and which editor is showing.
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Project, ProjectApi, Section, Track } from '../state/project';
import type { GridValue } from '../music/timing';
import { getLayout, onLayout, useLayout } from './layout';
import { editorOf, levelName, shows, type Level } from './levels';

export type Mode = 'start' | 'projects' | 'studio' | 'learn' | 'tune';
export type EditorId = 'chords' | 'piano' | 'score' | 'drums' | 'mixer' | 'lyrics' | 'audio' | 'sampler' | 'play' | 'master' | 'generate';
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
  /** How many controls are shown. See levels.ts. */
  level: Level;
  /** The editor that was chosen. The level may hide it: `visibleEditor` says which one is showing. */
  editor: EditorId;
  /** The second editor, or null. It shows at the Advanced level on a desktop. */
  side: EditorId | null;
  pane: Pane;
  inspector: InspectorTab;
  /** Whether the inspector is showing: beside the editor on a desktop, over it on a tablet. Phones use `pane`. */
  inspectorOpen: boolean;
  /** Height of the arrangement as a share of the workspace, 0.15 .. 0.75. */
  split: number;
  /** Width of the first editor as a share of both, 0.25 .. 0.75. */
  sideSplit: number;
  /** Widths of the panels at the sides, in pixels. */
  inspectorWidth: number;
  browserWidth: number;
  /** What opens when there is no song to go back to: an empty project, or chords and a band. */
  fresh: 'empty' | 'chords';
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
const PERSISTED = ['mode', 'level', 'editor', 'side', 'sideSplit', 'pane', 'inspector', 'inspectorOpen', 'inspectorWidth', 'browser', 'browserWidth', 'split', 'fresh', 'grid', 'snap'] as const;
const NONE: ReadonlySet<string> = new Set();
const DEFAULTS: UiState = {
  mode: 'studio', level: 'advanced', editor: 'chords', side: null, sideSplit: 0.5, pane: 'editor', inspector: 'details', inspectorOpen: true, inspectorWidth: 288, browserWidth: 264, split: 0.36, fresh: 'chords',
  grid: '1/16', snap: true, trackId: null, noteIds: NONE, chordId: null, loopRegion: null, browser: null, clipIds: NONE, blockIds: NONE, insertId: null,
};
const EDITOR_IDS = ['chords', 'piano', 'score', 'drums', 'mixer', 'lyrics', 'audio', 'sampler', 'play', 'master', 'generate'];
const ALLOWED: Partial<Record<keyof UiState, readonly unknown[]>> = {
  mode: ['start', 'projects', 'studio', 'learn', 'tune'], level: ['simple', 'studio', 'advanced'], editor: EDITOR_IDS, side: [null, ...EDITOR_IDS],
  pane: ['arrange', 'editor', 'inspector'], inspector: ['details', 'compose'], browser: [null, 'sounds', 'instruments', 'effects'], fresh: ['empty', 'chords'],
  grid: ['1/1', '1/2', '1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32'],
};
/** How far each panel can be resized. */
export const LIMITS = { split: [0.15, 0.75], sideSplit: [0.25, 0.75], inspectorWidth: [240, 480], browserWidth: [220, 440] } as const;
export const within = (k: keyof typeof LIMITS, v: number) => Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v));

/** Whether this browser has kept a workspace before. Asked once, before anything is written. */
let known = false;
function restore(): UiState {
  try {
    const kept = localStorage.getItem(KEY), raw = JSON.parse(kept ?? '{}') as Record<string, unknown>;
    known = kept !== null;
    const out: Record<string, unknown> = { ...DEFAULTS };
    for (const k of PERSISTED) {
      const v = raw[k];
      if (ALLOWED[k] ? ALLOWED[k].includes(v) : typeof v === typeof DEFAULTS[k]) out[k] = typeof v === 'number' && k in LIMITS ? within(k as keyof typeof LIMITS, v) : v;
    }
    if (out.side === out.editor) out.side = null;
    return out as unknown as UiState;
  } catch { return DEFAULTS; }
}

let ui = restore();
/** Open or closed as last chosen on a desktop. On a tablet the inspector covers the editor, so it starts closed there and is not remembered. */
let docked = ui.inspectorOpen;
let lastBrowser: BrowserTab = ui.browser ?? 'sounds';
if (getLayout() === 'tablet') ui = { ...ui, inspectorOpen: false };
// The browser covers the music on small screens, so it is only open there when it was asked for.
if (getLayout() !== 'desk') ui = { ...ui, browser: null };
onLayout(() => setUi({ inspectorOpen: getLayout() === 'tablet' ? false : docked }));

const listeners = new Set<() => void>();
export const getUi = () => ui;
let tell: ToastFn | null = null;
/** Where a change of level is announced. The workspace connects it once it can show messages. */
export const connectLevels = (toast: ToastFn, untoast?: (msg: string) => void) => { tell = toast; untell = untoast ?? null; };
/** What was said last. It is no longer true once another level is chosen. */
let told = '', untell: ((msg: string) => void) | null = null;
/** The level these changes need to be seen, and what they open. */
function needs(patch: Partial<UiState>): { level: Level; what: string } | null {
  if (patch.editor) { const e = editorOf(patch.editor); return { level: e.level, what: e.label === 'Mixer' || e.label === 'Score' || e.label === 'Sampler' ? `The ${e.label.toLowerCase()}` : e.label }; }
  if (patch.insertId) return { level: 'studio', what: 'A single effect' };
  return null;
}
function announce(what: string, level: Level, back: UiState) {
  const { mode, editor, pane, inspectorOpen } = back;
  told = `${what} belongs to ${levelName(level)}, so more controls are showing now.`;
  tell?.(told, { label: 'Go back', run: () => setUi({ level: back.level, mode, editor, pane, inspectorOpen }) });
}
/** Show at least `level`, for something that belongs to it, and say so with a way back. The song is not touched. */
export function raiseLevel(level: Level, what: string) {
  if (shows(ui.level, level)) return;
  const back = ui;
  setUi({ level });
  announce(what, level, back);
}
export function setUi(patch: Partial<UiState>) {
  const back = ui, next = { ...ui, ...patch };
  // Whatever opens something that the level hides raises the level, wherever it was asked for.
  const need = patch.level ? null : needs(patch), raised = need && !shows(ui.level, need.level) ? need : null;
  if (raised) next.level = raised.level;
  // Choosing the editor that is open at the side changes places with it.
  if (patch.editor && patch.editor === ui.side && patch.side === undefined) next.side = visibleEditor(ui);
  if (next.side === next.editor) next.side = null;
  // Notes belong to one track and section, so choosing another track drops the note selection.
  if (patch.trackId !== undefined && patch.trackId !== ui.trackId && !patch.noteIds) next.noteIds = NONE;
  if (patch.clipIds && !patch.blockIds) next.blockIds = NONE;
  if (getLayout() !== 'tablet') docked = next.inspectorOpen;
  // There is room for one of them over the music: the one that was asked for last.
  else if (patch.browser) next.inspectorOpen = false;
  else if (patch.inspectorOpen) next.browser = null;
  if (next.browser) lastBrowser = next.browser;
  ui = next;
  if (patch.level && patch.level !== back.level && told) { untell?.(told); told = ''; }
  if (raised || PERSISTED.some((k) => k in patch)) keep();
  listeners.forEach((l) => l());
  if (raised) announce(raised.what, raised.level, back);
}
function keep() {
  try { localStorage.setItem(KEY, JSON.stringify({ ...Object.fromEntries(PERSISTED.map((k) => [k, ui[k]])), inspectorOpen: docked })); } catch { /* not essential */ }
}
export function useUi<T>(select: (s: UiState) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => select(ui));
}

// ---------- levels ----------

export const firstVisit = () => !known;
/**
 * Settle the level of a browser that has no workspace yet, once its songs are known. Whoever has songs keeps
 * everything they had. Someone new starts with the first screen and few controls.
 */
export function settleLevel(songs: boolean, link: boolean) {
  if (known) return;
  known = true;
  setUi(songs ? { level: 'advanced' } : { level: 'simple', fresh: 'empty', mode: link ? 'studio' : 'start' });
}
export const useLevel = () => useUi((s) => s.level);
/** Whether the controls of `level` are shown. */
export const useShows = (level: Level) => useUi((s) => shows(s.level, level));
/** The editor that is showing: the chosen one, or the nearest thing the level has instead. It returns with its level. */
export const visibleEditor = (s: UiState): EditorId => (shows(s.level, editorOf(s.editor).level) ? s.editor : s.clipIds.size ? 'audio' : 'chords');
export const useEditor = () => useUi(visibleEditor);
/** The second editor, where there is room for it. */
export function useSide(): EditorId | null {
  const side = useUi((s) => (shows(s.level, 'advanced') ? s.side : null)), layout = useLayout();
  return layout === 'desk' ? side : null;
}

export const selectNotes = (ids: Iterable<string>) => setUi({ noteIds: new Set(ids) });
/** Show or hide the inspector, whatever that means at this screen size. */
export const toggleInspector = () => {
  if (getLayout() === 'phone') setUi({ mode: 'studio', pane: ui.mode === 'studio' && ui.pane === 'inspector' ? 'editor' : 'inspector' });
  else setUi({ mode: 'studio', inspectorOpen: ui.mode !== 'studio' || !ui.inspectorOpen });
};
/** Show or hide the browser, on the tab it had. */
export const toggleBrowser = () => setUi({ mode: 'studio', browser: ui.mode === 'studio' && ui.browser ? null : ui.browser ?? lastBrowser });
/** Bring an editor into view, on any screen size. One that is open at the side already stays there. */
export const showEditor = (editor: EditorId) => setUi(editor === ui.side && shows(ui.level, 'advanced') && getLayout() === 'desk' ? { mode: 'studio' } : { mode: 'studio', editor, pane: 'editor' });
