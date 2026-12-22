// The song library in localStorage. Every song is saved automatically; reads always go to
// storage (never a stale copy), and other tabs are kept in sync through the storage event.
import { parseProject, type Project } from './schema';

const LIB_KEY = 'stagewrite2:library';
const CURRENT_KEY = 'stagewrite2:current';
const LEGACY_DRAFT_KEY = 'stagewrite2:draft';

const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
const safeRemove = (k: string) => { try { localStorage.removeItem(k); } catch { /* ignore */ } };

type Listener = () => void;
const listeners = new Set<Listener>();
const notify = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === LIB_KEY || e.key === null) notify(); });
}

export function subscribeLibrary(l: Listener) { listeners.add(l); return () => { listeners.delete(l); }; }

/** All saved songs, most recently edited first. Damaged entries are skipped, never fatal. */
export function loadLibrary(): Project[] {
  let raw: unknown;
  try { raw = JSON.parse(safeGet(LIB_KEY) ?? '[]'); } catch { raw = []; }
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Project[] = [];
  for (const item of raw) {
    const p = parseProject(item);
    if (p && !seen.has(p.id)) { seen.add(p.id); out.push(p); }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

function write(list: Project[]): boolean {
  const ok = safeSet(LIB_KEY, JSON.stringify(list));
  notify();
  return ok;
}

/** Insert or replace one song, re-reading storage first so another tab's songs are kept. */
export function upsertSong(p: Project): boolean {
  const list = loadLibrary().filter((x) => x.id !== p.id);
  return write([p, ...list]);
}

export function upsertSongs(ps: Project[]): boolean {
  const ids = new Set(ps.map((p) => p.id));
  return write([...ps, ...loadLibrary().filter((x) => !ids.has(x.id))]);
}

export function removeSong(id: string): boolean {
  return write(loadLibrary().filter((x) => x.id !== id));
}

export function getSong(id: string): Project | undefined {
  return loadLibrary().find((x) => x.id === id);
}

export function getCurrentId(): string | null { return safeGet(CURRENT_KEY); }
export function setCurrentId(id: string) { safeSet(CURRENT_KEY, id); }

/**
 * One-time move of the version-2.0 autosaved draft into the library, so nothing the user
 * had open is lost when the save model changes. Returns the migrated song, if any.
 */
export function migrateLegacyDraft(): Project | null {
  const raw = safeGet(LEGACY_DRAFT_KEY);
  if (raw === null) return null;
  let p: Project | null = null;
  try { p = parseProject(JSON.parse(raw)); } catch { p = null; }
  if (p && !getSong(p.id)) upsertSong(p);
  safeRemove(LEGACY_DRAFT_KEY);
  if (p) setCurrentId(p.id);
  return p;
}

/** Everything StageWrite keeps on this device, for the recovery screen's download. */
export function rawStorageDump(): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('stagewrite') || k.startsWith('sw2:'))) out[k] = localStorage.getItem(k);
    }
  } catch { /* storage blocked */ }
  return out;
}
