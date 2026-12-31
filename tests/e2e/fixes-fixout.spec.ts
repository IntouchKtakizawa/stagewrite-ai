// What reviewers of the finished app found in export, print, lyrics and the song library.
import { expect, test, type Page } from '@playwright/test';

const chords = (id: string) => [0, 9, 5, 7].map((root, i) => ({ id: `${id}-c${i}`, root, quality: root === 9 ? 'm' : '', beats: 4 }));
/** A song as version 2 stored it, which any later version reads. */
const song = (id: string, name: string, more: Record<string, unknown> = {}) => ({
  id, name, tonic: 0, mode: 'major', genre: 'pop', mood: 'happy', complexity: 'standard', length: 4, bpm: 100, activeSection: 0, notes: '',
  sections: [{ id: `${id}-s`, name: 'Verse', chords: chords(id), repeat: 1 }, { id: `${id}-t`, name: 'Chorus', chords: chords(`${id}t`).slice(1), repeat: 1 }],
  createdAt: 1_700_000_000_000, updatedAt: 1_700_000_100_000, ...more,
});
async function start(page: Page, library: unknown[], ui: Record<string, unknown> = {}, more: Record<string, string> = {}) {
  await page.goto('/favicon.svg');
  await page.evaluate(([lib, extra, u]) => {
    localStorage.setItem('stagewrite2:library', JSON.stringify(lib));
    localStorage.setItem('sw3:workspace', JSON.stringify(u));
    for (const [k, v] of Object.entries(extra as Record<string, string>)) localStorage.setItem(k, v);
  }, [library, more, { mode: 'studio', level: 'simple', ...ui }] as const);
  await page.goto('/');
  await expect(page.locator('.topbar')).toBeVisible();
}
const records = (page: Page, store = 'songs') => page.evaluate((s) => new Promise<Record<string, unknown>[]>((resolve, reject) => {
  const open = indexedDB.open('stagewrite3');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => { const q = open.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { open.result.close(); resolve(q.result as Record<string, unknown>[]); }; };
}), store);
const stored = async (page: Page, id: string) => (await records(page)).find((x) => x.id === id) as Record<string, unknown> & { name: string; folder: string; sections: { name: string }[]; notes: string } | undefined;
const row = (page: Page, name: string) => page.locator('[data-song]').filter({ hasText: name });
const undoKey = 'ControlOrMeta+z';
const command = async (page: Page, name: string) => {
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByLabel('Command', { exact: true })).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
};
const CURRENT = { 'stagewrite2:current': 'a', 'stagewrite3:current': 'a' };

for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
  test(`Export in Simple is laid out properly at ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await start(page, [song('a', 'Alpha')], {}, CURRENT);
    await command(page, 'Export');
    const options = page.getByRole('group', { name: 'Options' }), formats = page.getByRole('radiogroup', { name: 'Format' });
    await expect(options).toBeVisible();
    const [o, f] = [(await options.boundingBox())!, (await formats.boundingBox())!];
    if (width > 700) { expect(o.x).toBeGreaterThanOrEqual(f.x + f.width - 1); expect(o.width).toBeGreaterThan(380); } else expect(o.width).toBeGreaterThan(330);
    // No label sticks out of its button, and no button out of the options.
    const out = await options.evaluate((el) => {
      const edge = el.getBoundingClientRect().right;
      return [...el.querySelectorAll('.seg > *, .input, button')].filter((x) => x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().right > edge + 1).map((x) => x.textContent);
    });
    expect(out).toEqual([]);
    expect((await page.getByLabel('Artist').boundingBox())!.width).toBeGreaterThan(180);
  });
}

test('Export says beside the button why it is off, and shows more formats without changing the level', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page, [song('a', 'Alpha', { sections: [{ id: 's', name: 'Verse', chords: [], repeat: 1 }] })], {}, CURRENT);
  await command(page, 'Export');
  await expect(page.getByRole('button', { name: 'Export', exact: true }).last()).toBeDisabled();
  await expect(page.getByText('This song has no notes, chords or recordings yet.')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('radio', { name: /Stems/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'More formats' }).click();
  await page.getByRole('radio', { name: /Chord chart/ }).check({ force: true });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sw3:workspace')!).level)).toBe('simple');
});

test('Undo in Projects undoes what was done to songs, and never the open song', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await start(page, [song('a', 'Alpha'), song('b', 'Beta')], {}, { 'stagewrite3:current': 'b' });
  await command(page, 'Add section');
  await expect.poll(async () => (await stored(page, 'b'))?.sections.length).toBe(3);
  await page.getByRole('button', { name: 'Projects', exact: true }).first().click();
  const undo = page.locator('.topbar').getByRole('button', { name: 'Undo', exact: true });
  // Nothing has been done here yet, so there is nothing to undo here.
  await expect(undo).toBeDisabled();
  await page.keyboard.press(undoKey);
  await row(page, 'Alpha').click();
  await page.keyboard.press('Delete');
  await expect(row(page, 'Alpha')).toHaveCount(0);
  await page.keyboard.press(undoKey);
  await expect(row(page, 'Alpha')).toHaveCount(1);
  await row(page, 'Alpha').click();
  await page.keyboard.press('F2');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Omega');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Omega')).toHaveCount(1);
  await undo.click();
  await expect(row(page, 'Alpha')).toHaveCount(1);
  await expect(undo).toBeDisabled();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.waitForTimeout(1000);
  expect((await stored(page, 'b'))!.sections).toHaveLength(3);
});

/** Break the stored record of a song from outside the app, as a fault on the disk would. */
async function damage(page: Page, id: string) {
  await page.goto('/favicon.svg');
  await page.evaluate((key) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('stagewrite3');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const store = open.result.transaction('songs', 'readwrite').objectStore('songs'), q = store.get(key);
      q.onsuccess = () => { const w = store.put({ ...q.result, sections: 'gone' }, store.keyPath ? undefined : key); w.onsuccess = () => { open.result.close(); resolve(); }; w.onerror = () => reject(w.error); };
    };
  }), id);
  await page.goto('/');
  await expect(page.locator('.topbar')).toBeVisible();
}

test('a damaged song is named, its last version opens as a copy, and its record is left as it is', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await start(page, [song('a', 'Big song')], {}, CURRENT);
  await command(page, 'Version history');
  await page.getByPlaceholder('Name, such as').fill('good one');
  await page.getByRole('button', { name: 'Save a version' }).click();
  await expect(page.locator('.pj-versions li')).toHaveCount(1);
  await damage(page, 'a');
  const before = await stored(page, 'a');
  expect(before!.sections).toBe('gone');
  const strip = page.locator('.guard');
  await expect(strip).toContainText('"Big song" could not be opened');
  // Refreshing does not make it go unsaid.
  await page.reload();
  await expect(strip).toContainText('"Big song" could not be opened');
  // Projects names it, and its versions can be looked at there.
  await page.getByRole('button', { name: 'Projects', exact: true }).first().click();
  await expect(page.locator('.pj-strip')).toContainText('Big song');
  await page.locator('.pj-strip').getByRole('button', { name: 'Versions' }).click();
  const versions = page.getByRole('dialog', { name: 'Version history' });
  await expect(versions.getByText('good one')).toBeVisible();
  await expect(versions.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0);
  await expect(versions.getByRole('button', { name: 'Save a version' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Song', exact: true }).first().click();
  await strip.getByRole('button', { name: 'Open its last version' }).click();
  await expect(page.getByLabel('Song name')).toHaveValue(/^Big song \(/);
  await expect(strip).toHaveCount(0);
  expect(await stored(page, 'a')).toEqual(before);
  await expect.poll(async () => (await records(page)).length).toBeGreaterThan(1);
});

const WORDS = 'Hum along\n\n[Verse]\nMorning on the water\n\n[Chorus]\nCarry me home';
const noPrinter = (page: Page) => page.addInitScript(() => { window.print = () => { document.documentElement.dataset.printed = `${Number(document.documentElement.dataset.printed ?? 0) + 1}`; }; });

test('words and chords print together, alone on the page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await noPrinter(page);
  await start(page, [song('a', 'Kitchen light', { notes: WORDS })], {}, { ...CURRENT, 'sw2:theme': 'dark' });
  await command(page, 'print');
  await expect(page.locator('html')).toHaveAttribute('data-printed', '1');
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  const sheet = page.locator('.ly-print');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('Kitchen light');
  await expect(sheet).toContainText('100 BPM');
  await expect(sheet).toContainText('Morning on the water');
  await expect(sheet).toContainText('Am');
  await expect(page.locator('.app')).toBeHidden();
  expect(await sheet.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor])).toEqual(['rgb(0, 0, 0)', 'rgb(255, 255, 255)']);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(sheet).toHaveCount(0);
  await page.emulateMedia({ media: 'screen' });
  // The same from the page itself.
  await page.getByRole('tab', { name: 'Lyrics' }).click();
  await page.getByText('Read with chords').click();
  await page.locator('.ly').getByRole('button', { name: 'Print' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-printed', '2');
});
