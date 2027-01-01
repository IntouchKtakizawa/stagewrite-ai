// How the project browser was left, and which songs were opened lately. Kept on this device.
import type { Place, Sort, SortKey } from './facts';

export interface BrowserPrefs { layout: 'list' | 'grid'; sort: Sort; place: Place }
const KEY = 'sw3:projects', OPENED = 'sw3:opened', KEEP = 60;
const DEFAULTS: BrowserPrefs = { layout: 'list', sort: { by: 'edited', down: true }, place: { kind: 'all' } };
const SORTS: SortKey[] = ['name', 'key', 'tempo', 'metre', 'length', 'parts', 'edited'];

const read = (key: string): Record<string, unknown> => {
  try { const v: unknown = JSON.parse(localStorage.getItem(key) ?? '{}'); return v && typeof v === 'object' ? v as Record<string, unknown> : {}; } catch { return {}; }
};
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* not essential */ } };

export function readPrefs(): BrowserPrefs {
  const raw = read(KEY);
  const sort = raw.sort as Partial<Sort> | undefined, place = raw.place as { kind?: unknown; name?: unknown } | undefined;
  return {
    layout: raw.layout === 'grid' ? 'grid' : 'list',
    sort: sort && SORTS.includes(sort.by as SortKey) ? { by: sort.by as SortKey, down: !!sort.down } : DEFAULTS.sort,
    place: place?.kind === 'folder' && typeof place.name === 'string' ? { kind: 'folder', name: place.name }
      : place?.kind === 'favourites' || place?.kind === 'recent' ? { kind: place.kind } : DEFAULTS.place,
  };
}
export const writePrefs = (p: BrowserPrefs) => write(KEY, p);

export const readOpened = (): Record<string, number> => Object.fromEntries(Object.entries(read(OPENED)).filter((e): e is [string, number] => typeof e[1] === 'number'));
export function noteOpened(id: string) {
  const all = { ...readOpened(), [id]: Date.now() };
  write(OPENED, Object.fromEntries(Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, KEEP)));
}

const TOLD = 'sw4:told-damaged';
/** Songs that cannot be read and that the user has been told of. */
export const readTold = (): string[] => { const ids = read(TOLD).ids; return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []; };
export const writeTold = (ids: string[]) => write(TOLD, { ids: ids.slice(-KEEP) });
