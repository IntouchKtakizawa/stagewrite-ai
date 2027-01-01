// What the instrument browser lists besides the presets that come with StageWrite: the user's own
// presets, favourites and what was used last. Presets are kept with the user's sounds in the audio
// database. A song never refers to one: loading copies all of it, so a song opens on any device.
import { useSyncExternalStore } from 'react';
import { INSTRUMENT_INFO, TRACK_INSTRUMENT_IDS, type InstrumentId } from '../../audio/presets';
import { PRESET_CATEGORIES, SOUNDS } from '../../audio/instruments/presets';
import { patchOf } from '../../audio/library/assign';
import { LIBRARY } from '../../audio/library/catalogue';
import { ARTICULATION_NAMES, FAMILY_NAMES } from '../../audio/library/facts';
import type { LibraryInfo } from '../../audio/library/types';
import { uid } from '../../music/theory';
import { dropAudio, listAudio, writeAudio } from '../../state/assets';
import { parsePatch, type Patch } from '../../state/daw';
import { STAND_INS } from '../../state/format';

/** One line of the browser. `patch` is null for the bundled recordings, which are chosen by `instrument`. */
export interface Entry { id: string; name: string; category: string; tags: readonly string[]; about?: string; patch: Patch | null; instrument: InstrumentId; home: number; drums: boolean; own?: boolean; /** Of the library of recorded instruments. */ info?: LibraryInfo }

export const RECORDED = 'Bundled with the band';
const familyCategory = (i: LibraryInfo) => `Recorded ${FAMILY_NAMES[i.family].toLowerCase()}`;
/** Recorded instruments of the library, by family. Only the families that have one. */
export const LIBRARY_CATEGORIES: readonly string[] = [...new Set(LIBRARY.map(familyCategory))];
export const CATEGORIES: readonly string[] = [...LIBRARY_CATEGORIES, ...PRESET_CATEGORIES, RECORDED];
/** A kit of the library is played from notes, as the other instruments are: it has no pads to change. */
const libraryEntry = (i: LibraryInfo): Entry => ({
  id: `lib-${i.id}`, name: i.name, category: familyCategory(i), tags: [...i.tags, 'recorded', ...i.articulations.map((a) => ARTICULATION_NAMES[a].toLowerCase())], about: i.about, patch: patchOf(i.id),
  instrument: i.like === 'drums' ? 'piano' : i.like, home: i.home, drums: false, info: i,
});

const HOME: Partial<Record<InstrumentId, number>> = { bass: 36, synthbass: 36 };
export const FACTORY: readonly Entry[] = [
  ...LIBRARY.map(libraryEntry),
  ...SOUNDS.map((s): Entry => ({ ...s, instrument: STAND_INS[s.id] ?? 'piano' })),
  ...TRACK_INSTRUMENT_IDS.map((id): Entry => ({ id: `band-${id}`, name: INSTRUMENT_INFO[id].label, category: RECORDED, tags: [INSTRUMENT_INFO[id].category.toLowerCase()], patch: null, instrument: id, home: HOME[id] ?? 60, drums: false })),
];

// ---------- the user's presets ----------

export interface OwnPreset { id: string; name: string; created: number; patch: Patch; home: number }
const PREFIX = 'preset:';

export function parseOwn(x: unknown): OwnPreset | null {
  const o = (x ?? {}) as Record<string, unknown>, patch = parsePatch(o.patch);
  if (!patch || typeof o.id !== 'string' || typeof o.name !== 'string' || !o.name.trim()) return null;
  return { id: o.id, name: o.name.slice(0, 60), created: Number(o.created) || 0, patch, home: Number.isFinite(o.home) ? Math.min(127, Math.max(0, Number(o.home))) : 60 };
}
export const ownEntry = (o: OwnPreset): Entry => ({ id: `own-${o.id}`, name: o.name, category: 'Your presets', tags: ['yours', { synth: 'synth', sampler: 'sampler', pads: 'drum kit', samples: 'recordings', zones: 'recordings' }[o.patch.type]], patch: o.patch, instrument: 'piano', home: o.home, drums: o.patch.type === 'pads', own: true });

export interface OwnState { status: 'loading' | 'ready' | 'failed'; list: readonly OwnPreset[] }
let own: OwnState = { status: 'loading', list: [] };
let asked = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const listen = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export async function loadOwn(): Promise<void> {
  asked = true;
  if (own.status === 'failed') { own = { status: 'loading', list: [] }; tell(); }
  try {
    const rows = (await listAudio<unknown>('sounds', PREFIX)).map(parseOwn).filter((x): x is OwnPreset => !!x);
    own = { status: 'ready', list: rows.sort((a, b) => a.name.localeCompare(b.name)) };
  } catch { own = { status: 'failed', list: [] }; }
  tell();
}
export function useOwn(): OwnState {
  return useSyncExternalStore((l) => { if (!asked) void loadOwn(); return listen(l); }, () => own);
}
/** Throws when the browser cannot store it, for example because it is full. */
export async function saveOwn(name: string, patch: Patch, home = 60): Promise<OwnPreset> {
  const id = uid() + uid(), o: OwnPreset = { id, name: name.trim().slice(0, 60), created: Date.now(), patch: { ...patch, name: name.trim().slice(0, 60) }, home };
  await writeAudio([['sounds', PREFIX + id, o]]);
  await loadOwn();
  return o;
}
export async function restoreOwn(o: OwnPreset) { await writeAudio([['sounds', PREFIX + o.id, o]]); await loadOwn(); }
export async function deleteOwn(id: string) { await dropAudio([['sounds', PREFIX + id]]); await loadOwn(); }

// ---------- favourites and recently used ----------

const KEY = 'sw4:instruments', RECENT = 24;
interface Marks { fav: readonly string[]; recent: readonly string[] }
const ids = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string').slice(0, 500) : []);
function read(): Marks {
  try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>; return { fav: ids(o.fav), recent: ids(o.recent) }; } catch { return { fav: [], recent: [] }; }
}
let marks: Marks | null = null;
const getMarks = () => (marks ??= read());
function setMarks(m: Marks) {
  marks = m;
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* not essential */ }
  tell();
}
export const useMarks = (): Marks => useSyncExternalStore(listen, getMarks);
export const toggleFavourite = (id: string) => { const m = getMarks(); setMarks({ ...m, fav: m.fav.includes(id) ? m.fav.filter((x) => x !== id) : [...m.fav, id] }); };
export const markUsed = (id: string) => { const m = getMarks(); setMarks({ ...m, recent: [id, ...m.recent.filter((x) => x !== id)].slice(0, RECENT) }); };

// ---------- finding ----------

/** Names that people type for sounds that are called something else. They are found, but not shown. */
const ALSO: readonly [words: string, ...ids: string[]][] = [
  ['supersaw', 'lead-super', 'lead-super-dark', 'pad-super'], ['reese', 'bass-reese', 'bass-reese-notch'], ['303', 'bass-acid-saw', 'bass-acid-square'],
  ['contrabass upright bass string bass', 'contrabass'], ['contrabass double bass', 'bass-upright', 'bass-upright-slap'], ['english horn', 'cor-anglais'], ['taiko', 'perc-taiko'], ['erhu', 'erhu'], ['shakuhachi', 'shakuhachi'], ['kettle drum', 'timpani', 'timpani-hard'],
  ['nylon acoustic guitar', 'lib-guitar-nylon'], ['acoustic guitar', 'lib-guitar-flattop', 'lib-guitar-steel'], ['drums drum kit', 'lib-kit-brush', 'lib-kit-virtuosity'],
  ['electric piano', 'recorded-epiano', 'lib-wurly-ep200'],
  // The recordings are of one, and the other imitates one. The recorded Wurlitzer is another instrument, and is found by its own name.
  ['rhodes', 'recorded-epiano', 'ep-tine'],
];
const alsoOf = (e: Entry) => [...ALSO.filter(([, ...ids]) => ids.includes(e.id)).map(([words]) => words), ...(/(^|-)fm-/.test(e.id) && !e.own ? ['fm'] : [])];

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const texts = new WeakMap<Entry, { name: string; also: string; all: string; recorded: boolean }>();
const textOf = (e: Entry) => {
  let t = texts.get(e);
  if (!t) {
    // A family of several kinds, such as electric pianos and keys, does not say which of them this one is.
    const also = plain([...(e.info && !/ and /.test(FAMILY_NAMES[e.info.family]) ? [FAMILY_NAMES[e.info.family]] : []), ...alsoOf(e)].join(' ')), recorded = !!e.info || e.id.startsWith('recorded-');
    texts.set(e, (t = { name: plain(e.name), also, all: plain([e.name, e.category, ...e.tags, also].join(' ')), recorded }));
  }
  return t;
};
/**
 * Entries in which every word is found, those with a word at the start of the name first. A recorded instrument
 * counts as well by what it is, and comes before the others that fit as well.
 */
export function search(list: readonly Entry[], query: string): readonly Entry[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const starts = (s: string, w: string) => s.split(' ').some((x) => x.startsWith(w));
  const rank = (e: Entry) => { const t = textOf(e); return (t.name.startsWith(words[0]) || (t.recorded && starts(t.also, words[0])) ? 0 : words.some((w) => starts(t.name, w)) ? 2 : 4) + (t.recorded ? 0 : 1); };
  return list.filter((e) => words.every((w) => textOf(e).all.includes(w))).map((e) => [rank(e), e] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}
