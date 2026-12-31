import type { Page } from '@playwright/test';

/** Written to the old journal key and marked as a clean close, so the app opens the song without a recovery notice. */
export const seedJournal = (project: unknown) => JSON.stringify({ project, closing: true });

/** The open song as it is kept: the crash journal while an edit is on its way to the database, the database after that, without its bookkeeping. `empty` stands for it while nothing is kept yet. */
export const storedSong = <T>(page: Page, empty?: Partial<T>): Promise<T> => page.evaluate(async (none) => {
  const id = localStorage.getItem('stagewrite3:current')!;
  if (!id && none) return none;
  const key = Object.keys(localStorage).find((k) => k.startsWith(`stagewrite3:journal:${id}:`));
  if (key) return (JSON.parse(localStorage.getItem(key)!) as { project: unknown }).project;
  return new Promise<unknown>((resolve, reject) => {
    const open = indexedDB.open('stagewrite3');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const q = open.result.transaction('songs').objectStore('songs').get(id); q.onsuccess = () => { if (!q.result && none) { open.result.close(); resolve(none); return; } open.result.close(); const { rev: _rev, by: _by, ...kept } = q.result; resolve(kept); }; };
  });
}, empty) as Promise<T>;
