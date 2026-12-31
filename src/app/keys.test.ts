import { afterEach, describe, expect, it, vi } from 'vitest';
import { comboOf, keyLabel } from './commands';
import { canShare, clashes, getOwnKeys, keysFor, readKeys, refusal, resetKeys, setKeys, type Keyed } from './keys';
import { CATALOGUE } from '../features/help/catalogue';
import { linesOf } from '../features/help/sheet';

afterEach(() => { vi.unstubAllGlobals(); resetKeys(); });
const all: Keyed[] = [
  { id: 'loop', label: 'Loop', place: 'app', keys: ['L'] }, { id: 'rename', label: 'Rename', place: 'song', keys: ['F2'] }, { id: 'draw', label: 'Draw', place: 'piano', keys: ['B'] },
  { id: 'copy', label: 'Copy', place: 'piano', keys: ['Mod+C'] }, { id: 'copy', label: 'Copy chord', place: 'chords', keys: ['Mod+C'] }, { id: 'tie', label: 'Tie', place: 'score', keys: ['T'] },
  { id: 'songs', label: 'Rename song', place: 'projects', keys: ['F2'] },
];

describe('own keys', () => {
  it('replaces, clears and gives back the keys of a command', () => {
    expect(keysFor('a', ['K'])).toEqual(['K']);
    setKeys({ a: ['Alt+K'], b: [] });
    expect(keysFor('a', ['K'])).toEqual(['Alt+K']);
    expect(keysFor('b', ['L'])).toBeUndefined();
    setKeys({ a: null });
    expect(keysFor('a', ['K'])).toEqual(['K']);
    expect([...getOwnKeys().keys()]).toEqual(['b']);
  });
  it('keeps them in this browser, and says when it cannot', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    expect(setKeys({ a: ['Mod++'], b: [] })).toBe(true);
    expect([...readKeys(store.get('sw3:keys')!)]).toEqual([['a', ['Mod++']], ['b', []]]);
    expect(resetKeys()).toBe(true);
    expect(store.size).toBe(0);
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('full'); } });
    expect(setKeys({ a: ['X'] })).toBe(false);
    expect(keysFor('a', undefined)).toEqual(['X']);
  });
  it('reads damaged storage as nothing, and leaves out what is not a key', () => {
    for (const bad of [null, '', '{', '[]', '7', 'null', '{"a":"K"}', '{"a":[1]}', '{"a":["K",""]}', '{"a":["<b>x</b>"]}', '{"a":["A","B","C","D","E"]}', '{"a b":["K"]}']) expect(readKeys(bad).size, String(bad)).toBe(0);
    expect(readKeys('{"__proto__":["K"],"a":["F5"]}').get('a')).toEqual(['F5']);
  });
});

describe('clashes', () => {
  it('names only commands that can hear the key at the same time', () => {
    const hit = (id: string, k: string) => clashes(all, id, k).map((c) => c.id);
    expect(hit('loop', 'B')).toEqual(['draw']);
    expect(hit('draw', 'L')).toEqual(['loop']);
    expect(hit('draw', 'T')).toEqual([]);
    expect(hit('rename', 'F2')).toEqual([]);
    expect(hit('loop', 'F2')).toEqual(['rename', 'songs']);
    expect(hit('rename', 'Mod+C')).toEqual(['copy']);
    expect(hit('loop', 'L')).toEqual([]);
  });
  it('lets two places share a key, but not two commands of one place', () => {
    expect(canShare(all, 'loop', all[2])).toBe(true);
    expect(canShare(all, 'draw', all[3])).toBe(false);
    expect(canShare(all, 'tie', all[3])).toBe(true);
    // Asked about the chords, but the same command is in the piano roll too.
    expect(canShare(all, 'draw', all[4])).toBe(false);
  });
});

it('refuses what a browser keeps, the system keeps, or people need', () => {
  for (const k of ['Mod+T', 'Mod+Shift+N', 'Mod+W', 'Mod+Q', 'Tab', 'Shift+Tab', 'Escape', 'Mod+=', 'Mod++', 'Mod+-', 'Mod+0', 'Mod+R', 'Mod+1', 'F12', 'Meta+K']) expect(refusal(k, false), k).toBeTruthy();
  for (const k of ['T', '+', '0', 'Alt+T', 'Mod+K', 'Shift+W', 'F5', 'Mod+M', 'Ctrl+K']) expect(refusal(k, false), k).toBeNull();
  expect(refusal('Mod+M', true)).toBeTruthy();
});

it('every key the app comes with has a name on both systems, and none is refused but Escape', () => {
  for (const [, id, , , keys] of CATALOGUE) for (const k of keys) {
    expect(keyLabel(k, true), id).not.toMatch(/undefined|Mod/);
    expect(keyLabel(k, false), id).not.toMatch(/undefined|Mod/);
    if (k !== 'Escape') for (const mac of [true, false]) expect(refusal(k, mac), `${id} ${k}`).toBeNull();
  }
  expect([keyLabel('Mod++', false), keyLabel('+', true), keyLabel('F2', true), keyLabel('Ctrl+k', true)]).toEqual(['Ctrl++', '+', 'F2', '⌃K']);
});

it('reads marks with Alt from where they are, and tells both control keys apart', () => {
  const e = (x: Partial<KeyboardEvent>) => comboOf({ key: '', code: '', altKey: false, shiftKey: false, metaKey: false, ctrlKey: false, ...x } as KeyboardEvent);
  expect(e({ key: '≤', code: 'Comma', altKey: true })).toBe('Alt+,');
  expect(e({ key: '?', code: 'Slash', shiftKey: true })).toBe('?');
  expect(e({ key: 'k', code: 'KeyK', metaKey: true })).not.toBe('K');
  expect(e({ key: 'k', code: 'KeyK', ctrlKey: true })).not.toBe('K');
});

it('the sheet shows the keys that hold, live or not', () => {
  const line = (own: [string, string[]][], live: Parameters<typeof linesOf>[1] = []) => (id: string, place?: string) => linesOf(CATALOGUE, live, new Map(own)).find((l) => l.id === id && (!place || l.place === place));
  const at = line([]);
  expect(at('play.loop')).toMatchObject({ keys: ['L'], own: false });
  setKeys({ 'play.loop': ['Alt+Y'], 'edit.copy': [] });
  const now = line([...getOwnKeys()].map(([k, v]) => [k, [...v]]));
  expect(now('play.loop')).toMatchObject({ keys: ['Alt+Y'], given: ['L'], own: true });
  expect(now('edit.copy', 'piano')?.keys).toEqual([]);
  expect(now('edit.copy', 'chords')?.keys).toEqual([]);
  // A command that the list does not know yet is shown all the same.
  expect(line([], [{ id: 'new.one', label: 'New one', menu: 'View', keys: ['Y'], given: ['Y'], run: () => {} }])('new.one')).toMatchObject({ keys: ['Y'] });
});
