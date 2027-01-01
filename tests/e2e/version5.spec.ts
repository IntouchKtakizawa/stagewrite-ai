// A song that version 4 cannot open: saying so, a copy for version 4, and the older version that is kept.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { axe, openStudio } from './studio';
import { storedSong } from './song';

interface Song { name: string; memo: string; schemaVersion: number }
/** Shortcuts rest while someone types. */
const leave = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
const command = async (page: Page, name: string) => {
  await leave(page);
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByLabel('Command', { exact: true })).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Command', { exact: true })).toHaveCount(0);
};
const onDisk = (page: Page) => expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('stagewrite3:journal:')).length)).toBe(0);
const notes = (page: Page) => page.getByRole('textbox', { name: 'Project notes' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await openStudio(page, { mode: 'studio', editor: 'chords', inspectorOpen: true });
});

test('project notes are kept with the song, and a burst of typing is one step back', async ({ page }) => {
  await notes(page).pressSequentially('Ask Anna for the second verse');
  await expect.poll(async () => (await storedSong<Song>(page)).memo).toBe('Ask Anna for the second verse');
  await page.reload();
  await expect(notes(page)).toHaveValue('Ask Anna for the second verse');
  await notes(page).pressSequentially(' today');
  await command(page, 'Undo');
  await expect(notes(page)).toHaveValue('Ask Anna for the second verse');
  await page.getByRole('button', { name: 'Projects', exact: true }).first().click();
  await page.getByLabel('Search songs').fill('anna');
  await expect(page.locator('[data-song]')).toHaveCount(1);
  await expect(page.locator('[data-song]')).toContainText('in notes');
});

test('a song that needs version 5 says why, and gives a copy that version 4 opens', async ({ page }) => {
  // A new song has players, which version 4 knew nothing of.
  await page.getByRole('button', { name: 'Sound as before version 6' }).click();
  await command(page, 'Add section');
  await expect.poll(async () => (await storedSong<Song>(page)).schemaVersion).toBe(4);
  // Written to the disk, not only to the journal: that is the version that is kept.
  await onDisk(page);
  await command(page, 'Version history');
  const dialog = page.getByRole('dialog', { name: 'Version history' });
  await expect(dialog.getByPlaceholder(/Before the new bridge/)).toBeVisible();
  await expect(dialog.getByText('This song needs StageWrite 5')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await notes(page).fill('Louder chorus');
  await expect.poll(async () => (await storedSong<Song>(page)).schemaVersion).toBe(5);
  await onDisk(page);
  await command(page, 'Version history');
  await expect(dialog.getByText('This song needs StageWrite 5')).toBeVisible();
  const kept = dialog.getByRole('listitem').filter({ hasText: 'The last version that StageWrite 4 can open' });
  await expect(kept).toContainText('Kept by itself, just before the song first needed a newer StageWrite');
  await expect(kept).toContainText('Project notes changed'.toLowerCase().slice(1));
  expect(await axe(page)).toEqual([]);

  const waiting = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save a copy for version 4' }).click();
  const file = await waiting, data = await readFile(await file.path());
  expect(file.suggestedFilename()).toMatch(/ \(version 4\)\.stagewrite$/);
  // Songs are stored in a package as they are, so the number can be read in the file itself.
  const text = data.toString('latin1');
  expect(text).toMatch(/"schemaVersion":\s*4/);
  expect(text).not.toContain('Louder chorus');
  // The song itself keeps its notes.
  expect((await storedSong<Song>(page)).memo).toBe('Louder chorus');
});

test('the copy is offered in Export and in the menu of a song too', async ({ page }) => {
  // A new song has players, which version 4 knew nothing of.
  await page.getByRole('button', { name: 'Sound as before version 6' }).click();
  await notes(page).fill('Louder chorus');
  await leave(page);
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('radio', { name: /Package/ }).check();
  await expect(page.getByRole('button', { name: 'Save a copy for version 4' })).toBeVisible();
  await page.getByRole('radio', { name: /MIDI/ }).check();
  await expect(page.getByRole('button', { name: 'Save a copy for version 4' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Projects', exact: true }).first().click();
  await page.locator('[data-song]').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Export…' }).click();
  await page.getByRole('menuitem', { name: 'Copy for version 4…' }).click();
  await expect(page.getByRole('dialog', { name: /for version 4$/ }).getByRole('listitem')).toHaveText(['Project notes']);
});
