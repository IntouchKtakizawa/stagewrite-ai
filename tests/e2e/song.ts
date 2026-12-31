import type { Page } from '@playwright/test';

/** Written to the old journal key and marked as a clean close, so the app opens the song without a recovery notice. */
export const seedJournal = (project: unknown) => JSON.stringify({ project, closing: true });

/** The open song as it is kept: the crash journal while an edit is on its way to the database, the database after that, without its bookkeeping. `empty` stands for it while nothing is kept yet. */
export const storedSong = <T>(page: Page, empty?: Partial<T>): Promise<T> => page.evaluate(async (none) => {
  const id = localStorage.getItem('stagewrite3:current')!;
  if (!id && none) return none;
  const read = () => {
    const key = Object.keys(localStorage).find((k) => k.startsWith(`stagewrite3:journal:${id}:`));
    if (key) return Promise.resolve((JSON.parse(localStorage.getItem(key)!) as { project: unknown }).project);
    return new Promise<unknown>((resolve, reject) => {
      const open = indexedDB.open('stagewrite3');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const q = open.result.transaction('songs').objectStore('songs').get(id);
        q.onerror = () => { open.result.close(); reject(q.error); };
        q.onsuccess = () => { open.result.close(); if (!q.result) { resolve(undefined); return; } const { rev: _rev, by: _by, ...kept } = q.result; resolve(kept); };
      };
    });
  };
  // A new song reaches the disk a moment after its first edit.
  for (let n = 0; n < 60; n++) {
    const song = await read();
    if (song) return song;
    if (none) return none;
    await new Promise((ok) => { setTimeout(ok, 50); });
  }
  throw new Error('The song was not saved within three seconds.');
}, empty) as Promise<T>;
