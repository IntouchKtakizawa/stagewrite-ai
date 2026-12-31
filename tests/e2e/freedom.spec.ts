// Every channel can go, down to nothing, and nothing comes back until the user asks for it.
import { expect, test, type Page } from '@playwright/test';
import { openStudio, returning } from './studio';

const names = (page: Page) => page.locator('.arr-head').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
const start = async (page: Page) => { await returning(page); await page.goto('/'); await expect(page.locator('.arr')).toBeVisible(); };

test('deletes the generated chords, bass, drums and melody, saves, and stays empty after a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  const all = await names(page);
  expect(all).toEqual(expect.arrayContaining(['Chords', 'Bass', 'Drums']));
  for (const name of all) {
    await page.locator(`.arr-head[aria-label="${name}"] .arr-head-name`).click();
    await page.keyboard.press('Alt+Shift+Backspace');
    await expect(page.locator(`.arr-head[aria-label="${name}"]`)).toHaveCount(0);
  }
  expect(await names(page)).toEqual([]);
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator('.arr')).toBeVisible();
  expect(await names(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('brings a deleted band channel back with undo, and only when asked', async ({ page }) => {
  await start(page);
  const before = await names(page);
  await page.locator('.arr-head[aria-label="Drums"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete track' }).click();
  expect(await names(page)).toEqual(before.filter((n) => n !== 'Drums'));
  await page.locator('.toast button').first().click();
  expect(await names(page)).toEqual(before);
  await page.locator('.arr-head[aria-label="Drums"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete track' }).click();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await names(page)).toEqual(before);
});

test('an empty project has nothing in it, plays without errors, and takes a first track', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await page.keyboard.press('Alt+Shift+N');
  expect(await names(page)).toEqual([]);
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: /^Add/ }).first().click();
  await page.getByRole('menuitem', { name: 'Drums, played for you', exact: true }).click();
  expect(await names(page)).toEqual(['Drums']);
  expect(errors).toEqual([]);
});

test('renames and moves a channel of the band', async ({ page }) => {
  await start(page);
  await page.locator('.arr-head[aria-label="Bass"] .arr-head-name').dblclick();
  await page.keyboard.type('Low end');
  await page.keyboard.press('Enter');
  expect(await names(page)).toContain('Low end');
  const at = (await names(page)).indexOf('Low end');
  await page.locator('.arr-head[aria-label="Low end"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  expect((await names(page)).indexOf('Low end')).toBe(at - 1);
});

test('a part the band plays becomes a track with notes to edit, and comes back with one undo', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const names = () => page.locator('.arr-head').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const before = await names();
  await page.getByRole('button', { name: 'Bass menu' }).click();
  await page.getByRole('menuitem', { name: /^Turn into a track/ }).click();
  await expect(page.locator('.pr-scroll')).toBeVisible();
  expect(await names()).toEqual(before);
  await page.getByRole('button', { name: 'Bass menu' }).click();
  await expect(page.getByRole('menuitem', { name: /^Duplicate with notes/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Turn into a track/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  await page.getByRole('button', { name: 'Bass menu' }).click();
  await expect(page.getByRole('menuitem', { name: /^Turn into a track/ })).toBeVisible();
});
