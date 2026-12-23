// Faults found in review, each pressed the way a person would come across it.
import { expect, test, type Page } from '@playwright/test';
import { seedJournal, storedSong } from './song';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
interface Song { sections: { name: string }[]; tracks: { name: string }[]; playback?: unknown }

async function open(page: Page, ui: object = {}) {
  const project = {
    schemaVersion: 3, id: 'e2e', name: 'Test song', tonic: 0, mode: 'major', genre: 'pop', mood: 'happy', complexity: 'standard', length: 4, bpm: 240,
    tracks: [{ id: 't0', name: 'Lead', instrument: 'piano', volume: 0.8, pan: 0 }, { id: 't1', name: 'Pad', instrument: 'piano', volume: 0.8, pan: 0 }],
    sections: ['Intro', 'Verse'].map((name, i) => ({ id: `s${i}`, name, repeat: 1, bars: 4, chords: [0, 7, 9, 5].map((root) => ({ id: `c${i}${root}`, root, quality: '', beats: 4 })), notes: { t0: [{ id: `n${i}`, pitch: 60, start: 0, dur: 480, vel: 90 }] } })),
    activeSection: 0, notes: '', createdAt: 1, updatedAt: Date.now(),
  };
  await page.addInitScript(([p, u]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', p);
    localStorage.setItem('stagewrite3:current', 'e2e');
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.55, editor: 'mixer', ...(u as object) }));
  }, [seedJournal(project), ui] as const);
  await page.goto('/');
  await expect(page.locator('.transport')).toBeVisible();
}
const names = (page: Page) => page.locator('.arr-section-name > span').allTextContents();
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).first();

async function dragTo(page: Page, from: string, to: string) {
  const a = (await page.locator(from).boundingBox())!, b = (await page.locator(to).boundingBox())!;
  await page.mouse.move(a.x + 12, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 6, b.y + b.height / 2, { steps: 6 });
}

test('undo in the middle of dragging a section ends the drag', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Add section' }).first().click();
  await expect.poll(async () => (await names(page)).length).toBe(3);
  await dragTo(page, '[data-section="0"] .arr-section-name', '.arr-section[data-section="2"]');
  await expect(page.locator('.arr-drop')).toBeVisible();
  await page.keyboard.press(`${MOD}+z`);
  await page.mouse.up();
  expect(await names(page)).toEqual(['Intro', 'Verse']);
  await expect(page.locator('.arr-drop')).toHaveCount(0);
});

test('undo in the middle of dragging a chord ends the drag', async ({ page }) => {
  await open(page, { editor: 'chords' });
  await page.getByPlaceholder('Am7 F C/E G').fill('Dm');
  await page.keyboard.press('Enter');
  await expect(page.locator('.chl-chord')).toHaveCount(5);
  await dragTo(page, '.chl-chord >> nth=0', '.chl-chord >> nth=4');
  await expect(page.locator('.chl-marker')).toBeVisible();
  await page.locator('.chl-chord').first().focus();
  await page.keyboard.press(`${MOD}+z`);
  await page.mouse.up();
  await expect(page.locator('.chl-chord')).toHaveCount(4);
  await expect(page.locator('.chl-chord .chl-name')).toHaveText(['C', 'G', 'A', 'F']);
});

test('undo in a message does not reach into another song', async ({ page }) => {
  await open(page);
  await page.locator('[data-section="1"] .arr-section-name').click();
  await page.keyboard.press('Alt+Backspace');
  await expect(page.locator('.toast')).toContainText('Deleted Verse');
  await page.keyboard.press('Alt+n');
  await expect(page.locator('.doc-name')).toHaveValue('Untitled song');
  const before = await names(page);
  await page.locator('.toast').filter({ hasText: 'Deleted Verse' }).getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.toasts')).toContainText('not open now');
  expect(await names(page)).toEqual(before);
});

test('Alt and an arrow moves the section that was just clicked', async ({ page }) => {
  await open(page);
  await page.locator('[data-section="1"] .arr-section-name').click();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect.poll(() => names(page)).toEqual(['Verse', 'Intro']);
});

test('a second click closes a menu, and Escape gives the focus back', async ({ page }) => {
  await open(page);
  const add = page.getByRole('button', { name: 'Add track' }).first();
  await add.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await add.click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  const more = page.locator('[data-section="0"] .arr-section-more');
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await page.locator('[data-section="0"] .arr-section-name').focus();
  await page.keyboard.press('F2');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-section="0"] .arr-section-name')).toBeFocused();
});

test('Alt+F follows the playhead in the arrangement with the piano roll open', async ({ page }) => {
  await open(page, { editor: 'piano' });
  await expect(page.getByRole('tab', { name: 'Piano roll' })).toHaveAttribute('aria-selected', 'true');
  const follow = page.locator('.arr button[aria-pressed]').filter({ has: page.locator('svg') }).and(page.locator('[title*="ollow"]')).first();
  const was = await follow.getAttribute('aria-pressed');
  await page.keyboard.press('Alt+f');
  await expect(follow).toHaveAttribute('aria-pressed', was === 'true' ? 'false' : 'true');
});

test('looking at a number, or pushing it past its end, is not an edit', async ({ page }) => {
  await open(page);
  await page.getByRole('spinbutton', { name: /volume/i }).first().click();
  await page.keyboard.press('Tab');
  await expect(undo(page)).toBeDisabled();
  const tempo = page.locator('.transport').getByRole('spinbutton').first();
  await tempo.focus();
  await page.keyboard.press('ArrowUp');
  await expect(undo(page)).toBeDisabled();
});

test('giving a note the length it has is not an edit', async ({ page }) => {
  await open(page, { editor: 'score' });
  const at = (await page.locator('.score-head').first().boundingBox())!;
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await expect(page.locator('#score-status')).toContainText('quarter note');
  await page.keyboard.press('3');
  await expect(undo(page)).toBeDisabled();
  expect((await storedSong<Song>(page)).sections).toHaveLength(2);
});

test('says so when a song that is no longer open could not be saved, and leads back to it', async ({ page }) => {
  await open(page);
  await expect.poll(async () => (await storedSong<Song>(page)).sections.length).toBe(2);
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('', 'QuotaExceededError'); }; });
  await page.locator('.doc-name').fill('Edited name');
  await page.keyboard.press('Enter');
  await expect(page.locator('.guard')).toContainText('out of storage');
  await page.keyboard.press('Alt+n');
  await expect(page.locator('.doc-name')).toHaveValue('Untitled song');
  await expect(page.locator('.guard')).toContainText('The changes to "Edited name" are not saved');
  await page.locator('.guard').screenshot({ path: test.info().outputPath('guard.png') });
  await page.getByRole('button', { name: 'Open "Edited name"' }).click();
  await expect(page.locator('.doc-name')).toHaveValue('Edited name');
});
