import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { returning } from './studio';

/** A song as version 2 stored it. */
const v2Song = (id: string, name: string, more: Record<string, unknown> = {}) => ({
  id, name, tonic: 0, mode: 'major', genre: 'pop', mood: 'happy', complexity: 'standard', length: 4, bpm: 100, activeSection: 0, notes: '',
  sections: [{ id: `${id}-s`, name: 'Verse', chords: [0, 9, 5, 7].map((root, i) => ({ id: `${id}-c${i}`, root, quality: root === 9 ? 'm' : '', beats: 4 })), repeat: 1 }],
  createdAt: 1_700_000_000_000, updatedAt: 1_700_000_100_000, ...more,
});
const NAMES = ['Harbour lights', 'Paper boats', 'Night bus', 'Winter coat', 'Low tide'];
const LIBRARY = NAMES.map((name, i) => v2Song(`s${i}`, name, { updatedAt: 1_700_000_100_000 + (NAMES.length - i) * 1000, bpm: 90 + i, notes: i === 2 ? 'The last one home turns off the light' : '' }));

/** Put a version 2 library in the browser before StageWrite runs for the first time. */
async function start(page: Page, library: unknown[] = LIBRARY, more: Record<string, string> = {}, mode = 'projects') {
  await page.goto('/favicon.svg');
  await page.evaluate(([lib, extra, m]) => {
    localStorage.setItem('stagewrite2:library', JSON.stringify(lib));
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: m }));
    for (const [k, v] of Object.entries(extra as Record<string, string>)) localStorage.setItem(k, v);
  }, [library, more, mode] as const);
  await page.goto('/');
  await expect(page.locator('.app')).toBeVisible();
}
const row = (page: Page, name: string) => page.locator('[data-song]').filter({ hasText: name });
const names = (page: Page) => page.locator('[data-song] .pj-name').allTextContents();
const list = (page: Page) => page.getByRole('grid', { name: 'Songs' });
const mode = (page: Page, name: 'Projects' | 'Studio') => page.getByRole('button', { name, exact: true }).first().click();
const command = async (page: Page, name: string) => {
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByLabel('Command', { exact: true })).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Command', { exact: true })).toHaveCount(0);
};
const saved = (page: Page) => expect(page.locator('.doc-state')).toHaveText('Saved');
/** Undo from the notice that says `what`. Waiting for it matters: the notice before it has an Undo too. */
const undo = async (page: Page, what: string | RegExp) => {
  await expect(page.getByText(what)).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
};
/** Keep this tab's changes to itself, as when the other tab is asleep and has not heard of them. */
const goQuiet = (page: Page) => page.evaluate(() => { BroadcastChannel.prototype.postMessage = () => {}; });
const stored = (page: Page, store = 'songs') => page.evaluate((s) => new Promise<unknown[]>((resolve, reject) => {
  const open = indexedDB.open('stagewrite3');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const q = open.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { open.result.close(); resolve(q.result); }; };
}), store);
/** Any change to the open song will do. */
const addSection = (page: Page) => command(page, 'Add section');
const sectionCount = async (page: Page, id: string) => ((await stored(page)) as { id: string; sections: unknown[] }[]).find((s) => s.id === id)?.sections.length;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
});

test.describe('safety', () => {
  test('a version 2 library and draft come across, and the old keys stay byte for byte', async ({ page }) => {
    const draft = v2Song('draft', 'Unfinished idea', { bpm: 77 });
    const raw = JSON.stringify(LIBRARY), rawDraft = JSON.stringify(draft);
    await start(page, LIBRARY, { 'stagewrite2:draft': rawDraft, 'stagewrite2:current': 'draft' });
    await expect(list(page)).toBeVisible();
    expect((await names(page)).sort()).toEqual([...NAMES, 'Unfinished idea'].sort());
    await expect(row(page, 'Unfinished idea')).toContainText('Open');
    // Work on it, delete one, reload: the old copy is a way back and is never touched.
    await addSection(page);
    await saved(page);
    await row(page, 'Low tide').click();
    await page.keyboard.press('Delete');
    await expect(row(page, 'Low tide')).toHaveCount(0);
    await page.reload();
    await expect(list(page)).toBeVisible();
    await expect(row(page, 'Low tide')).toHaveCount(0);
    expect(await page.evaluate(() => [localStorage.getItem('stagewrite2:library'), localStorage.getItem('stagewrite2:draft')])).toEqual([raw, rawDraft]);
  });

  test('a reload straight after an edit loses nothing', async ({ page }) => {
    await start(page);
    await row(page, 'Night bus').dblclick();
    await addSection(page);
    await page.reload();
    await expect(page.locator('.doc-state')).toHaveText('Saved');
    await expect.poll(() => sectionCount(page, 's2')).toBe(2);
    // An ordinary reload is not a crash, so nothing is announced.
    await expect(page.getByText(/closed before everything was saved/)).toHaveCount(0);
  });

  test('work from a page that crashed is recovered, and said once', async ({ page, context }) => {
    await start(page);
    await row(page, 'Night bus').dblclick();
    await saved(page);
    // As a crash leaves it: the last edit is in the journal, and nothing else was written.
    await page.evaluate(() => {
      const w = window as unknown as { IDBObjectStore: { prototype: { put: unknown } } };
      w.IDBObjectStore.prototype.put = () => { throw new DOMException('gone', 'InvalidStateError'); };
    });
    await addSection(page);
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('stagewrite3:journal:')).length)).toBe(1);
    const journal = await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('stagewrite3:journal:'))!; return [k, localStorage.getItem(k)!]; });
    await page.close({ runBeforeUnload: false });
    const next = await context.newPage();
    await next.goto('/favicon.svg');
    await next.evaluate(([k, v]) => localStorage.setItem(k, v.replace('"closing":true', '"closing":false')), journal);
    await next.goto('/');
    await expect(next.getByText(/closed before everything was saved/)).toContainText('Night bus');
    await expect.poll(() => sectionCount(next, 's2')).toBe(2);
    await next.reload();
    await expect(next.locator('.app')).toBeVisible();
    await expect(next.getByText(/closed before everything was saved/)).toHaveCount(0);
  });

  test('an unanswered clash survives closing the tab, and open tabs hear about recovered work', async ({ page, context }) => {
    await start(page);
    await row(page, 'Night bus').dblclick();
    await saved(page);
    const other = await context.newPage();
    await other.goto('/');
    await expect(other.locator('.doc-state')).toHaveText('Saved');
    await goQuiet(page);
    await addSection(page);
    await saved(page);
    await other.locator('.doc-name').fill('Night bus, slower');
    await expect(other.getByRole('dialog', { name: 'Changed in another tab' })).toBeVisible();
    await other.close({ runBeforeUnload: false });
    // The next tab to start puts the lost work beside the song; the tab that was open all along shows it.
    const third = await context.newPage();
    await third.goto('/');
    await expect(third.getByText(/Recovered "Night bus, slower"/)).toBeVisible();
    await mode(page, 'Projects');
    await expect(row(page, 'Night bus, slower (unsaved changes)')).toBeVisible();
    expect(await sectionCount(page, 's2')).toBe(2);
  });

  test('two tabs: a change shows in the other, and a clash asks what to keep', async ({ page, context }) => {
    await start(page);
    await row(page, 'Night bus').dblclick();
    await saved(page);
    const other = await context.newPage();
    await other.goto('/');
    await expect(other.locator('.doc-state')).toHaveText('Saved');
    // The second tab has nothing unsaved, so it follows along.
    await addSection(page);
    await expect.poll(() => sectionCount(page, 's2')).toBe(2);
    await expect(other.getByText('Changed in another tab')).toHaveCount(0);
    await mode(other, 'Projects');
    await expect(row(other, 'Night bus')).toContainText('2 · 0');

    // Now both change it, and the second tab has not heard of the first one's change.
    await goQuiet(page);
    await addSection(page);
    await expect.poll(() => sectionCount(page, 's2')).toBe(3);
    await command(other, 'Add track');
    await expect(other.getByRole('dialog', { name: 'Changed in another tab' })).toBeVisible();
    await other.getByRole('button', { name: 'Keep both songs' }).click();
    await expect.poll(async () => ((await stored(other)) as { name: string }[]).filter((s) => s.name.startsWith('Night bus')).length).toBe(2);
    const both = ((await stored(other)) as { name: string; sections: unknown[]; tracks: unknown[] }[]).filter((s) => s.name.startsWith('Night bus'));
    // Neither edit is lost.
    expect(both.some((s) => s.sections.length === 3)).toBe(true);
    expect(both.some((s) => s.tracks.length === 1)).toBe(true);
  });

  for (const [button, stays, kept] of [["Use this tab's", 100, 140], ["Use the other tab's", 140, 100]] as const) {
    test(`a clash settled with "${button}" keeps the other version in the history`, async ({ page, context }) => {
      await start(page);
      await row(page, 'Night bus').dblclick();
      await saved(page);
      const other = await context.newPage();
      await other.goto('/');
      await expect(other.locator('.doc-state')).toHaveText('Saved');
      await goQuiet(page);
      const name = (bpm: number) => `Night bus at ${bpm}`;
      await page.locator('.doc-name').fill(name(140));
      await expect.poll(async () => ((await stored(page)) as { name: string }[]).some((x) => x.name === name(140))).toBe(true);
      await other.locator('.doc-name').fill(name(100));
      await other.getByRole('dialog', { name: 'Changed in another tab' }).getByRole('button', { name: button }).click();
      await expect(other.locator('.doc-name')).toHaveValue(name(stays));
      await saved(other);
      expect(((await stored(other)) as { id: string; name: string }[]).find((x) => x.id === 's2')?.name).toBe(name(stays));
      const versions = (await stored(other, 'snapshots')) as { kind: string; project: { name: string } }[];
      expect(versions.filter((v) => v.kind === 'named').map((v) => v.project.name)).toEqual([name(kept)]);
    });
  }

  test('a full disk is said plainly, and the work is saved once there is room', async ({ page }) => {
    await start(page);
    await row(page, 'Night bus').dblclick();
    await saved(page);
    await page.evaluate(() => {
      const w = window as unknown as { put?: unknown };
      w.put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
    });
    await addSection(page);
    await expect(page.locator('.doc-state')).toHaveText('Not saved');
    await expect(page.getByRole('alert')).toContainText('out of storage');
    await page.evaluate(() => { IDBObjectStore.prototype.put = (window as unknown as { put: typeof IDBObjectStore.prototype.put }).put; });
    await addSection(page);
    await saved(page);
    await expect(page.getByText(/out of storage/)).toHaveCount(0);
    expect(await sectionCount(page, 's2')).toBe(3);
  });

  test('without storage the app works and says that nothing is kept', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('no', 'SecurityError'); } }); });
    await returning(page);
    await page.goto('/');
    await addSection(page);
    await expect(page.locator('.doc-state')).toHaveText('Not saved');
    await expect(page.getByRole('alert')).toContainText('does not let StageWrite store songs');
  });

  test('songs that cannot be read are kept, counted and exported', async ({ page }) => {
    await start(page, [...LIBRARY, { id: 'odd', name: 'From the future', schemaVersion: 99, sections: 'new idea' }]);
    await expect(page.getByText('1 song could not be read.')).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export it' }).click();
    expect(readFileSync(await (await download).path(), 'utf8')).toContain('From the future');
    await expect(page.getByText('1 song could not be read.')).toBeVisible();
  });
});

test.describe('project browser', () => {
  test('finds, sorts and opens songs', async ({ page }) => {
    await start(page);
    await expect(list(page)).toBeVisible();
    expect(await names(page)).toEqual(NAMES);
    await page.getByRole('button', { name: 'Name', exact: true }).click();
    expect(await names(page)).toEqual([...NAMES].sort());
    await page.getByRole('button', { name: 'Tempo' }).click();
    expect((await names(page))[0]).toBe('Low tide');
    await expect(page.getByRole('columnheader', { name: 'Tempo' })).toHaveAttribute('aria-sort', 'descending');

    const search = page.getByLabel('Search songs');
    await search.fill('turns off');
    await expect(page.locator('[data-song]')).toHaveCount(1);
    await expect(row(page, 'Night bus')).toContainText('in lyrics');
    await search.fill('am');
    await expect(page.locator('[data-song]')).toHaveCount(5);
    await search.fill('nothing like it');
    await expect(page.getByRole('heading', { name: 'No match for "nothing like it"' })).toBeVisible();
    await page.getByRole('button', { name: 'Clear search' }).last().click();
    await row(page, 'Paper boats').dblclick();
    await expect(page.locator('.doc-name')).toHaveValue('Paper boats');
    await mode(page, 'Projects');
    await expect(row(page, 'Paper boats')).toContainText('Open');
  });

  test('works from the keyboard', async ({ page }) => {
    await start(page);
    await list(page).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('F2');
    await page.getByLabel('Rename song').fill('Paper planes');
    await page.keyboard.press('Enter');
    await expect(row(page, 'Paper planes')).toBeVisible();
    // Renaming dates the song, so it is now first in the list; the keyboard stays with it.
    await expect(list(page)).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowUp');
    await expect(page.getByText('2 selected')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.getByText('5 selected')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('5 songs', { exact: true })).toBeVisible();
    await page.keyboard.type('low');
    await expect(row(page, 'Low tide')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menu', { name: 'Song actions' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    await expect(page.locator('.workspace, .ws').first()).toBeVisible();
    await saved(page);
    expect(await page.evaluate(() => localStorage.getItem('stagewrite3:current'))).toBe('s4');
  });

  test('deletes with undo, also the open song, and restores later', async ({ page }) => {
    await start(page);
    await row(page, 'Night bus').dblclick();
    await addSection(page);
    await mode(page, 'Projects');
    await row(page, 'Night bus').click();
    await page.keyboard.press('Delete');
    await expect(row(page, 'Night bus')).toHaveCount(0);
    await undo(page, '"Night bus" deleted');
    // The very last edit comes back too, and it is the open song again.
    await expect(row(page, 'Night bus')).toContainText('2 · 0');
    await expect(row(page, 'Night bus')).toContainText('Open');

    await row(page, 'Paper boats').click();
    await row(page, 'Winter coat').click({ modifiers: ['ControlOrMeta'] });
    await page.keyboard.press('Delete');
    await page.getByRole('dialog', { name: 'Delete 2 songs' }).getByRole('button', { name: 'Delete 2 songs' }).click();
    await expect(page.locator('[data-song]')).toHaveCount(3);
    await page.reload();
    await page.getByRole('button', { name: 'Recently deleted' }).click();
    await expect(page.locator('[data-song]')).toHaveCount(2);
    await row(page, 'Paper boats').click();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.locator('[data-song]')).toHaveCount(1);
    await row(page, 'Winter coat').click();
    await page.getByRole('button', { name: 'Delete permanently', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('cannot be undone');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete permanently' }).click();
    await expect(page.getByRole('heading', { name: 'Nothing deleted' })).toBeVisible();
    await page.getByRole('button', { name: 'All songs' }).click();
    await expect(page.locator('[data-song]')).toHaveCount(4);
  });

  test('keeps folders: drag, menu, rename, delete without losing songs', async ({ page }) => {
    await start(page);
    await page.getByRole('button', { name: 'New folder' }).click();
    await page.getByLabel('Folder name').fill('Album');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: '"Album" is empty' })).toBeVisible();
    await page.getByRole('button', { name: 'Show all songs' }).click();
    await row(page, 'Night bus').dragTo(page.getByRole('button', { name: /^Album/ }));
    await expect(row(page, 'Night bus')).toContainText('Album');
    await row(page, 'Low tide').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move to folder…' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Album' }).click();
    await page.getByRole('button', { name: /^Album/ }).click();
    await expect(page.locator('[data-song]')).toHaveCount(2);
    await page.getByRole('button', { name: /^Album/ }).dblclick();
    await page.getByLabel('Folder name').fill('First album');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-song]')).toHaveCount(2);
    await page.getByRole('button', { name: /^First album/ }).hover();
    await page.getByRole('button', { name: 'Actions for folder First album' }).click();
    await page.getByRole('menuitem', { name: 'Delete folder, keep songs' }).click();
    await expect(page.locator('[data-song]')).toHaveCount(5);
    await undo(page, /^Folder "First album" deleted/);
    await page.getByRole('button', { name: /^First album/ }).click();
    await expect(page.locator('[data-song]')).toHaveCount(2);
  });

  test('stars, duplicates and exports', async ({ page }) => {
    await start(page);
    await row(page, 'Low tide').getByRole('button', { name: 'Favourite' }).click();
    await page.getByRole('button', { name: /^Favourites/ }).click();
    await expect(page.locator('[data-song]')).toHaveCount(1);
    await row(page, 'Low tide').getByRole('button', { name: 'Actions for Low tide' }).click();
    await page.getByRole('menuitem', { name: 'Export…' }).click();
    const midi = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'MIDI file' }).click();
    expect((await midi).suggestedFilename()).toBe('low-tide.mid');
    await page.getByRole('button', { name: 'All songs' }).click();
    await row(page, 'Low tide').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect(row(page, 'Low tide (copy)')).toHaveAttribute('aria-selected', 'true');
  });

  test('stays quick with a thousand full songs', async ({ page }) => {
    test.slow();
    await start(page, []);
    await command(page, 'New from template');
    const dialog = page.getByRole('dialog', { name: 'New from template' });
    await dialog.getByText('Pop song', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Create song' }).click();
    await saved(page);
    // A thousand copies of a whole pop song, put straight into the database.
    const kilobytes = await page.evaluate(() => new Promise<number>((resolve, reject) => {
      const open = indexedDB.open('stagewrite3');
      open.onsuccess = () => {
        const tx = open.result.transaction('songs', 'readwrite'), o = tx.objectStore('songs');
        let size = 0;
        const all = o.getAll();
        all.onsuccess = () => {
          const one = all.result[0];
          size = JSON.stringify(one).length;
          for (let i = 1; i < 1000; i++) o.put({ ...one, id: `m${i}`, name: `Song ${i}`, bpm: 60 + (i % 140), lyrics: '', notes: i === 777 ? 'needle' : '', updatedAt: one.updatedAt - i * 1000 }, `m${i}`);
        };
        tx.oncomplete = () => { open.result.close(); resolve(Math.round(size / 1000)); };
        tx.onabort = () => reject(tx.error);
      };
    }));
    await mode(page, 'Projects');
    await page.reload();
    await expect(page.getByText('1,000 songs').first()).toBeVisible();
    expect(await page.locator('[data-song]').count()).toBeLessThan(50);
    const timed = (what: string) => page.evaluate(async (w) => {
      const frame = () => new Promise<void>((r) => { requestAnimationFrame(() => setTimeout(r)); });
      const t = performance.now();
      if (w === 'sort') [...document.querySelectorAll<HTMLElement>('.pj-head button')].find((b) => b.textContent!.startsWith('Length'))!.click();
      else if (w === 'search') { const i = document.querySelector<HTMLInputElement>('.pj-search input')!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, 'needle'); i.dispatchEvent(new Event('input', { bubbles: true })); while (document.querySelectorAll('[data-song]').length !== 1) await frame(); }
      else document.querySelector('.pj-list')!.scrollTop = 20_000;
      await frame();
      return Math.round(performance.now() - t);
    }, what);
    const times = { sort: await timed('sort'), scroll: await timed('scroll'), search: await timed('search') };
    // From the start of the navigation until the list is on screen.
    await page.addInitScript(() => {
      const look = () => { if (document.querySelector('[data-song]')) (window as { shown?: number }).shown = Math.round(performance.now()); else requestAnimationFrame(look); };
      requestAnimationFrame(look);
    });
    await page.reload();
    await expect(page.locator('[data-song]').first()).toBeVisible();
    const startup = await page.evaluate(() => (window as { shown?: number }).shown!);
    console.log(`1,000 songs of ${kilobytes} KB, ms:`, JSON.stringify({ startup, ...times }));
    for (const ms of Object.values(times)) expect(ms).toBeLessThan(500);
    expect(startup).toBeLessThan(4000);
  });
});

test.describe('templates and versions', () => {
  test('a template is heard without touching the open song, then starts a new one', async ({ page }) => {
    await start(page);
    await row(page, 'Night bus').dblclick();
    await saved(page);
    const before = JSON.stringify((await stored(page)).find((s) => (s as { id: string }).id === 's2'));
    await command(page, 'New from template');
    const dialog = page.getByRole('dialog', { name: 'New from template' });
    await expect(dialog.getByRole('button', { name: 'Listen' })).toBeDisabled();
    await dialog.getByText('Waltz', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Listen' }).click();
    await expect(dialog.getByRole('button', { name: 'Stop' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Stop' }).click();
    expect(JSON.stringify((await stored(page)).find((s) => (s as { id: string }).id === 's2'))).toBe(before);
    await dialog.getByRole('button', { name: 'Create song' }).click();
    await saved(page);
    await mode(page, 'Projects');
    await expect(row(page, 'Waltz')).toContainText('3/4');
    await expect(row(page, 'Night bus')).toHaveCount(1);
  });

  test('a song can be kept as a template, renamed and deleted', async ({ page }) => {
    await start(page);
    await row(page, 'Night bus').dblclick();
    await command(page, 'New from template');
    const dialog = page.getByRole('dialog', { name: 'New from template' });
    await dialog.getByRole('button', { name: 'Save this song as a template' }).click();
    await page.getByLabel('Template name').fill('My form');
    await page.getByRole('button', { name: 'Save template' }).click();
    await expect(dialog.getByRole('heading', { name: 'My form' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Rename' }).click();
    await page.getByLabel('Template name').fill('My shape');
    await page.getByLabel('Template name').press('Enter');
    await expect(dialog.getByRole('heading', { name: 'My shape' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Create song' }).click();
    await saved(page);
    await expect(page.locator('.doc-name')).toHaveValue('My shape');
    await command(page, 'New from template');
    await dialog.getByText('My shape').click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete template' }).click();
    await expect(dialog.getByText('My shape')).toHaveCount(0);
  });

  test('restores a version, and undoes it', async ({ page }) => {
    await start(page);
    await row(page, 'Night bus').dblclick();
    await command(page, 'Version history');
    const dialog = page.getByRole('dialog', { name: 'Version history' });
    await dialog.getByPlaceholder(/Before the new bridge/).fill('First sketch');
    await dialog.getByRole('button', { name: 'Save a version' }).click();
    await expect(dialog.getByText('First sketch')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Restore' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await addSection(page);
    await addSection(page);
    await expect.poll(() => sectionCount(page, 's2')).toBe(3);
    await command(page, 'Version history');
    const version = dialog.getByRole('listitem').filter({ hasText: 'First sketch' });
    await expect(version).toContainText('8 bars shorter');
    await version.getByRole('button', { name: 'Restore' }).click();
    await expect.poll(() => sectionCount(page, 's2')).toBe(1);
    await undo(page, /^Restored/);
    await expect.poll(() => sectionCount(page, 's2')).toBe(3);
    await command(page, 'Version history');
    await expect(dialog.getByText('Before restoring')).toBeVisible();
    await version.getByRole('button', { name: 'Open as copy' }).click();
    await expect(page.locator('.doc-name')).toHaveValue('Night bus (earlier version)');
  });
});

test('a version of a song that is not open can be restored and taken back', async ({ page }) => {
  await start(page);
  await row(page, 'Night bus').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Version history…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Version history' });
  await dialog.getByPlaceholder(/Before the new bridge/).fill('First sketch');
  await dialog.getByRole('button', { name: 'Save a version' }).click();
  await expect(dialog.getByText('First sketch')).toBeVisible();
  await page.keyboard.press('Escape');
  await row(page, 'Night bus').click();
  await page.keyboard.press('F2');
  await page.getByLabel('Rename song').fill('Day bus');
  await page.keyboard.press('Enter');
  await row(page, 'Day bus').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Version history…' }).click();
  await dialog.getByRole('listitem').filter({ hasText: 'First sketch' }).getByRole('button', { name: 'Restore' }).click();
  await expect(row(page, 'Night bus')).toBeVisible();
  await undo(page, /^Restored/);
  await expect(row(page, 'Day bus')).toBeVisible();
  await expect(row(page, 'Night bus')).toHaveCount(0);
});

test('settings: a backup restores what is missing and nothing twice', async ({ page }) => {
  await start(page);
  await command(page, 'Settings');
  const sheet = page.getByRole('dialog', { name: 'Settings' });
  const download = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'Back up all songs' }).click();
  const file = await (await download).path();
  await sheet.getByLabel('Backup file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: readFileSync(file) });
  await expect(sheet.getByText('Everything in backup.json is already here.')).toBeVisible();
  await sheet.getByRole('button', { name: 'OK' }).click();
  await sheet.getByRole('button', { name: 'Close settings' }).click();

  await row(page, 'Low tide').click();
  await page.keyboard.press('Delete');
  await list(page).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('F2');
  await page.getByLabel('Rename song').fill('Harbour lights, loud');
  await page.keyboard.press('Enter');
  await expect(row(page, 'loud')).toBeVisible();
  await command(page, 'Settings');
  await sheet.getByLabel('Backup file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: readFileSync(file) });
  await expect(sheet.getByRole('group', { name: 'Restore' })).toContainText('1 song to add');
  await expect(sheet.getByRole('group', { name: 'Restore' })).toContainText('1 song differ');
  await sheet.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(sheet.getByText('Restored.')).toBeVisible();
  await page.keyboard.press('Escape');
  expect((await names(page)).sort()).toEqual(['Harbour lights (from backup)', 'Harbour lights, loud', 'Low tide', 'Night bus', 'Paper boats', 'Winter coat']);

  await command(page, 'Settings');
  await sheet.getByRole('button', { name: 'Reduced' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await sheet.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('lists, selects, files and opens songs', async ({ page }) => {
    await start(page);
    await page.getByRole('button', { name: 'Folder actions' }).click();
    await page.getByRole('menuitem', { name: 'New folder…' }).click();
    await page.getByLabel('Folder name').fill('Gig');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await page.getByLabel('Show').selectOption('all');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Select songs' }).click();
    await row(page, 'Night bus').tap();
    await row(page, 'Low tide').tap();
    await expect(page.getByText('2 selected')).toBeVisible();
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Gig' }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByLabel('Show').selectOption('folder:Gig');
    await expect(page.locator('[data-song]')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await row(page, 'Low tide').tap();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('stagewrite3:current'))).toBe('s4');
  });
});
