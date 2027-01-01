// Every recorded instrument of the library. Each has a file in `sets`, written by scripts/library/build.mjs from
// the recordings themselves, so that the numbers shown to the user are counted and never claimed.
import type { LibraryInfo } from './types';

const files = import.meta.glob<LibraryInfo>('./sets/*.json', { eager: true, import: 'default' });
const FAMILIES = ['piano', 'keys', 'organ', 'guitar', 'ukulele', 'bass', 'strings', 'harp', 'brass', 'woodwind', 'mallet', 'bell', 'percussion', 'drums', 'electronic'];
export const LIBRARY: readonly LibraryInfo[] = Object.values(files).sort((a, b) => FAMILIES.indexOf(a.family) - FAMILIES.indexOf(b.family) || a.name.localeCompare(b.name));
const byId = new Map<string, LibraryInfo>(LIBRARY.map((i) => [i.id, i]));
export const infoOf = (id: string): LibraryInfo | undefined => byId.get(id);
/** For tests: put an instrument in the list. Returns what takes it out again. */
export function addInfo(i: LibraryInfo) { byId.set(i.id, i); return () => { byId.delete(i.id); }; }
