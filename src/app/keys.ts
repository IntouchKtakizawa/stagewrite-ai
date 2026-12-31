// The keys people chose themselves. They belong to this browser and not to a song. Only what differs from the
// keys the app comes with is kept, so a better default still reaches everyone who left that command alone.
import { useSyncExternalStore } from 'react';

const KEY = 'sw3:keys';
/** By command: the keys that were chosen. An empty list means that the command has none. */
export type OwnKeys = ReadonlyMap<string, readonly string[]>;

const NAME = /^[\w.-]{1,60}$/, COMBO = /^(?:(?:Ctrl|Mod|Alt|Shift|Meta)\+){0,4}(?:\S|[A-Z][A-Za-z0-9]{1,20})$/;
/** What was stored, without anything that is not a list of keys. */
export function readKeys(text: string | null): OwnKeys {
  const out = new Map<string, readonly string[]>();
  try {
    const raw = JSON.parse(text ?? '{}') as unknown;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [id, keys] of Object.entries(raw)) if (NAME.test(id) && Array.isArray(keys) && keys.length < 5 && keys.every((k) => typeof k === 'string' && COMBO.test(k))) out.set(id, keys as string[]);
    }
  } catch { /* damaged: the keys of the app are used */ }
  return out;
}

const load = () => { try { return readKeys(localStorage.getItem(KEY)); } catch { return new Map() as OwnKeys; } };
let own = load();
const listeners = new Set<() => void>();
const show = (next: OwnKeys) => { own = next; listeners.forEach((l) => l()); };
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) show(load()); });

export const getOwnKeys = () => own;
export const onOwnKeys = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useOwnKeys = (): OwnKeys => useSyncExternalStore(onOwnKeys, getOwnKeys);
/** The keys of a command: those chosen for it, or else the ones it comes with. */
export function keysFor(id: string, given: string[] | undefined): string[] | undefined {
  const mine = own.get(id);
  return mine ? (mine.length ? [...mine] : undefined) : given;
}

/** Give several commands other keys at once. `null` goes back to the keys of the app. False when this browser did not store it. */
export function setKeys(changes: Readonly<Record<string, readonly string[] | null>>): boolean {
  const next = new Map(own);
  for (const [id, keys] of Object.entries(changes)) if (keys) next.set(id, keys); else next.delete(id);
  show(next);
  try { if (next.size) localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(next))); else localStorage.removeItem(KEY); return true; } catch { return false; }
}
export const resetKeys = () => setKeys(Object.fromEntries([...own.keys()].map((id) => [id, null])));

/** Where a command answers: everywhere, wherever the song shows, or in one editor or page. */
export type Place = 'app' | 'song' | 'chords' | 'piano' | 'score' | 'drums' | 'mixer' | 'lyrics' | 'audio' | 'sampler' | 'projects';
export interface Keyed { id: string; label: string; place: Place; keys: readonly string[] }

/** Whether two places can be on the screen together. Two editors stand side by side, but only the one in use hears the keys. */
export const together = (a: Place, b: Place) => a === b || a === 'app' || b === 'app' || (a !== 'projects' && b !== 'projects' && (a === 'song' || b === 'song'));
/** The other commands that hear this key while `id` does. */
export function clashes(all: readonly Keyed[], id: string, combo: string): Keyed[] {
  const homes = all.filter((c) => c.id === id).map((c) => c.place), seen = new Set<string>();
  return all.filter((c) => {
    if (c.id === id || !c.keys.includes(combo) || !homes.some((h) => together(h, c.place)) || seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
}
/** Whether both can keep the key, because one of the two places goes before the other. */
export const canShare = (all: readonly Keyed[], id: string, other: Keyed) => !all.some((c) => c.id === id && all.some((o) => o.id === other.id && o.place === c.place));

const ALONE = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Fn', 'FnLock', 'NumLock', 'Dead', 'Process', 'Unidentified', '']);
/** Only a modifier so far, or a key that says nothing by itself. */
export const unfinished = (key: string) => ALONE.has(key);

/** Why a key cannot be used, or null. Browsers never hand these to a page, or people need them to use the page at all. */
export function refusal(combo: string, mac: boolean): string | null {
  const parts = combo.split('+'), key = combo.endsWith('++') || combo === '+' ? '+' : parts.at(-1)!, mods = new Set(combo.slice(0, combo.length - key.length).split('+').filter(Boolean));
  if (key === 'Tab') return 'Tab moves between the controls of the page';
  if (key === 'Escape') return 'Esc closes and cancels';
  if (key === 'F11' || key === 'F12') return 'The browser uses this key itself';
  if (mods.has('Meta')) return 'This key belongs to the system';
  if (!mods.has('Mod')) return null;
  if (['T', 'N', 'W', 'Q'].includes(key)) return 'The browser keeps this key for its own tabs and windows';
  if (mac && ['H', 'M', 'Space', '`'].includes(key)) return 'This key belongs to the system';
  if (['=', '+', '-', '_', '0'].includes(key)) return 'This key makes the page larger or smaller';
  if (key === 'R' || (/^[1-9]$/.test(key) && !mods.has('Alt'))) return key === 'R' ? 'This key loads the page again' : 'The browser uses this key to change tabs';
  return null;
}
