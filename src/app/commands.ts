// Every action in the app is a command. Menus, toolbar tooltips, keyboard shortcuts, the command
// palette and the shortcut list are all generated from this registry, so they cannot disagree.
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { keysFor, onOwnKeys, useOwnKeys } from './keys';
import { levelOfCommand, WORDS, type Level } from './levels';
import { raiseLevel } from './studio';

export type MenuId = 'File' | 'Edit' | 'Song' | 'Notes' | 'Playback' | 'View' | 'Help';
export const MENUS: MenuId[] = ['File', 'Edit', 'Song', 'Notes', 'Playback', 'View', 'Help'];

export interface Command {
  id: string;
  label: string;
  menu: MenuId;
  /** Commands with the same group sit together; a rule is drawn between groups. */
  group?: string;
  /** Such as 'Mod+Shift+Z', 'Space', 'ArrowUp'. Mod is Cmd on a Mac and Ctrl elsewhere. The first one is displayed. */
  keys?: string[];
  /** The keys it comes with, where people chose others. */
  given?: string[];
  run: () => void;
  /** In place of `run` when it was chosen in the search, with what was typed there. */
  search?: (typed: string) => void;
  /** Asked when it is chosen. When it says no, `run` only says why, so nothing more is shown for it. */
  can?: () => boolean;
  enabled?: boolean;
  /** Why it cannot be used now. Shown where a disabled command is shown. */
  why?: string;
  /** The browser would use the key otherwise. While the command cannot be used, its press runs it all the same, and the command says why not. */
  holdsKey?: boolean;
  /** Shown with a tick when true. */
  checked?: boolean;
  /** Keep out of the menu bar (still in the palette and shortcut list). */
  hidden?: boolean;
  /** Fire repeatedly while the key is held. */
  repeat?: boolean;
  /** It changes regions on the timeline, so its keys do nothing while the editor below has the focus. */
  timeline?: boolean;
  /** The lowest level at which it has its control on the screen. Filled in from levels.ts. Menus leave out what is hidden; the command search never does. */
  level?: Level;
  /** Other words it is found by. Filled in from levels.ts where that has some. */
  words?: string;
  /** It belongs to an open editor, whose keys go before all others. Filled in here. */
  editor?: boolean;
}

/** Which of two editors side by side a component is part of. */
export type EditorPlace = 'main' | 'side';
export const EditorPlaceContext = createContext<EditorPlace | null>(null);
/** Of two open editors, the one that was used last. Its commands and keys win. */
let working: EditorPlace = 'main';
export function workIn(place: EditorPlace) { if (place !== working) { working = place; rebuild(); } }

/** `app`: what works anywhere. It leads every menu, and gives way to the timeline (`true`), which gives way to an editor. */
type Base = boolean | 'app';
const groups = new Map<symbol, { commands: Command[]; base: Base; place: EditorPlace | null }>();
let all: Command[] = [];
const listeners = new Set<() => void>();
const rebuild = () => {
  // The open editor wins over the commands of the app itself, in whichever order they were registered:
  // an editor that is ready before the first picture registers first. After that, later wins.
  const byId = new Map<string, Command>();
  const rank = (g: { base: Base; place: EditorPlace | null }) => (g.base === 'app' ? 0 : g.base ? 1 : g.place && g.place !== working ? 2 : 3);
  for (const r of [0, 1, 2, 3]) for (const g of groups.values()) if (rank(g) === r) for (const c of g.commands) { byId.delete(c.id); byId.set(c.id, { ...c, keys: keysFor(c.id, c.keys), given: c.keys, editor: !!g.place }); }
  all = [...byId.values()];
  listeners.forEach((l) => l());
};

onOwnKeys(rebuild);

export const getCommands = () => all;
export const getCommand = (id: string) => all.find((c) => c.id === id);
export const runCommand = (id: string) => { const c = getCommand(id); if (c && c.enabled !== false) c.run(); };
export function useAllCommands(): Command[] {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getCommands);
}

export const useCommand = (id: string): Command | undefined => useAllCommands().find((c) => c.id === id);
/** Tooltip for a button that runs a command: its name and shortcut, or why it is off. */
export const tipOf = (c: Command | undefined, name = c?.label ?? ''): string =>
  (c?.enabled === false && c.why ? `${name}: ${c.why}` : c?.keys?.[0] ? `${name} (${keyLabel(c.keys[0])})` : name);

/**
 * Register commands while a component is mounted. `run` is always the latest closure; the registry
 * is only rebuilt when something visible (label, state, keys) changes. `base` is for the commands of
 * the app itself, which give way to an open editor that uses the same keys.
 */
export function useCommands(commands: Command[], base: Base = false) {
  // Hints beside these commands are written with their keys, so they are drawn again when those change.
  useOwnKeys();
  const latest = useRef(commands);
  useEffect(() => { latest.current = commands; });
  const shape = JSON.stringify(commands.map(({ run: _run, search: _search, can: _can, ...c }) => c));
  const stable = useMemo(() => (JSON.parse(shape) as Omit<Command, 'run' | 'search' | 'can'>[]).map((c) => {
    const go = (typed?: string) => {
      const now = latest.current.find((x) => x.id === c.id);
      // Turning something off never needs more controls.
      if (!c.checked && now?.can?.() !== false) raiseLevel(levelOfCommand(c.id), c.label.replace('…', ''));
      if (now?.search && typed !== undefined) now.search(typed); else now?.run();
    };
    return { ...c, level: levelOfCommand(c.id), words: WORDS[c.id] ?? c.words, run: () => go(), search: (typed: string) => go(typed) };
  }), [shape]);
  const place = useContext(EditorPlaceContext);
  // One key for the life of the component, so an update keeps its place among the others.
  const [key] = useState(() => Symbol('commands'));
  useEffect(() => { groups.set(key, { commands: stable, base, place }); rebuild(); }, [key, stable, base, place]);
  useEffect(() => () => { groups.delete(key); rebuild(); }, [key]);
}

// ---------- keyboard ----------

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const NAMES: Readonly<Record<string, string>> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backspace: '⌫', Delete: 'Del', Enter: '↵', Escape: 'Esc', Space: 'Space' };
export function keyLabel(combo: string, mac = isMac): string {
  // The plus sign is a key as well as what stands between them.
  const parts = combo.replace(/\+$/, 'plus').split('+');
  const key = parts.pop()!.replace('plus', '+');
  const mods = parts.map((m) => (mac ? { Ctrl: '⌃', Mod: '⌘', Shift: '⇧', Alt: '⌥' }[m] ?? m : { Mod: 'Ctrl' }[m] ?? m));
  return [...mods, NAMES[key] ?? (key.length > 1 ? key : key.toUpperCase())].join(mac ? '' : '+');
}
/** The key that a command has now, for a hint that names it by hand. `given` is the key it comes with. */
export const keyNow = (id: string, given: string): string | undefined => { const k = keysFor(id, [given])?.[0]; return k && keyLabel(k); };
/** A tooltip with that key behind it, or without when the command has none. */
export const withKey = (text: string, id: string, given: string): string => { const k = keyNow(id, given); return k ? `${text} (${k})` : text; };

/** Alt changes what a key types on a Mac, so these are read from where they are. */
const MARKS: Readonly<Record<string, string>> = { Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`' };

export function comboOf(e: KeyboardEvent): string {
  // Alt changes e.key on a Mac, so letters and digits are read from the physical key then.
  const code = /^(?:Key|Digit)(.)$/.exec(e.code)?.[1] ?? MARKS[e.code];
  let key = e.code === 'Space' ? 'Space' : e.altKey && code ? code : e.key;
  if (key.length === 1) key = key.toUpperCase();
  // Shift is part of what makes "?" or "+", so it is not listed again for symbols.
  const symbol = key.length === 1 && !/[A-Z0-9]/.test(key);
  // The other one of Cmd and Ctrl is named too. Without that, Ctrl+K on a Mac would be K.
  return [isMac && e.ctrlKey && 'Ctrl', !isMac && e.metaKey && 'Meta', (isMac ? e.metaKey : e.ctrlKey) && 'Mod', e.altKey && 'Alt', e.shiftKey && (!symbol || e.altKey) && 'Shift', key].filter(Boolean).join('+');
}

const isTyping = (el: Element | null) => !!el?.closest('input:not([type=range]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable="true"]');
/**
 * The buttons that have or get focus because they were clicked, also when a dialog hands the focus back to one. Space
 * should then start the song, as it does in every studio, and not press the button again. A button reached with the
 * keyboard keeps Space for itself.
 */
const clicked = new WeakSet<Element>();
let walking = false;
/** A drum step. Enter turns it on and off, and Space plays the song from there, as it does among the notes of the piano roll. */
const STEP = '.steps-grid .step, .ds-step';
export const spacePlays = () => !!getCommand('play.toggle')?.keys?.includes('Space');
/** For the grid of steps: letting go of Space would press the step, also while the song cannot play. */
export const keepStep = (e: { key: string; target: EventTarget; preventDefault: () => void }) => { if (e.key === ' ' && spacePlays() && (e.target as Element).closest(STEP)) e.preventDefault(); };
/** Elements that use these keys themselves. */
const ownsKey = (el: Element | null, combo: string) => {
  const key = combo.split('+').pop()!;
  if (!el) return false;
  if (key === 'Space' && (clicked.has(el) || (combo === 'Space' && spacePlays() && el.closest(STEP)))) return false;
  if (key === 'Space' || key === 'Enter') return !!el.closest('button, a[href], summary, [role="button"], [role="switch"], [role="menuitem"], [role="tab"], [role="option"]');
  if (key.startsWith('Arrow') || key === 'Home' || key === 'End') return !!el.closest('input, [role="slider"], [role="menu"], [role="tablist"], [role="listbox"], [role="spinbutton"]') || (!/^(Mod|Alt)/.test(combo) && !!el.closest('[data-owns-arrows]'));
  return false;
};

/**
 * Escape lets go of whatever is being dragged, without changing anything. Every control already does that when the
 * browser takes the pointer away, so that is what it is told.
 */
export function installEscape(): () => void {
  let held: { el: Element; id: number } | null = null, last: PointerEvent | null = null;
  const got = (e: PointerEvent) => { held = { el: e.target as Element, id: e.pointerId }; };
  const lost = () => { held = null; };
  const moved = (e: PointerEvent) => { last = e; };
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !held) return;
    const { el, id } = held;
    held = null;
    e.preventDefault(); e.stopPropagation();
    el.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: id, clientX: last?.clientX, clientY: last?.clientY }));
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
  };
  document.addEventListener('gotpointercapture', got, true);
  document.addEventListener('lostpointercapture', lost, true);
  document.addEventListener('pointermove', moved, true);
  window.addEventListener('keydown', key, true);
  return () => {
    document.removeEventListener('gotpointercapture', got, true);
    document.removeEventListener('lostpointercapture', lost, true);
    document.removeEventListener('pointermove', moved, true);
    window.removeEventListener('keydown', key, true);
  };
}

export function installShortcuts(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;
    const el = e.target as Element | null;
    if (document.querySelector('dialog[open], [role="menu"]')) return;
    const combo = comboOf(e);
    // In a field, keys belong to the text. Only the search, printing, and going to another part of the window work from there too, as long as the key types nothing.
    const typing = isTyping(el);
    if (typing ? !/^(Mod|Ctrl|Meta)\+|^(Shift\+)?F6$/.test(combo) : ownsKey(el, combo)) return;
    // An open editor goes first. After that the last one wins, so the timeline goes before the app itself.
    const hear = getCommands().filter((x) => x.enabled !== false && x.keys?.includes(combo) && (!typing || x.id === 'help.palette' || x.id.startsWith('view.pane') || x.holdsKey || x.id === 'file.print') && !(x.timeline && el?.closest('.editor-body')));
    const c = hear.findLast((x) => x.editor) ?? hear.at(-1);
    if (!c) {
      const held = getCommands().findLast((x) => x.enabled === false && x.holdsKey && x.keys?.includes(combo));
      if (held) { e.preventDefault(); held.run(); }
      return;
    }
    e.preventDefault();
    if (e.repeat && !c.repeat) return;
    c.run();
  };
  const onPointer = (e: PointerEvent) => { const b = (e.target as Element).closest('button'); walking = false; if (b) clicked.add(b); };
  const onWalk = (e: KeyboardEvent) => { walking = /^(Tab|Arrow|Home|End|F6)/.test(e.key); };
  const onFocus = (e: FocusEvent) => { if (walking && e.target) clicked.delete(e.target as Element); };
  window.addEventListener('keydown', onWalk, true);
  window.addEventListener('keydown', onKey);
  window.addEventListener('pointerdown', onPointer, true);
  window.addEventListener('focusin', onFocus, true);
  return () => {
    window.removeEventListener('keydown', onWalk, true);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('focusin', onFocus, true);
  };
}
