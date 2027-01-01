// Copies of songs in a folder of the user's, and the reminder where that is not possible.
// The folder is a real one inside the browser's own storage, handed over in place of the system's folder chooser.
import { expect, test, type Page } from '@playwright/test';
import { openStudio } from './studio';
import { storedSong } from './song';

const DAY = 86_400_000;
const command = async (page: Page, name: string) => {
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByLabel('Command', { exact: true })).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Command', { exact: true })).toHaveCount(0);
};
/** Paths and sizes of everything in the folder. */
const inFolder = (page: Page) => page.evaluate(async () => {
  const out: [string, number][] = [];
  const walk = async (d: FileSystemDirectoryHandle, at: string) => { for await (const [n, h] of (d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}${n}/`); else await (h as FileSystemFileHandle).getFile().then((f) => { out.push([at + n, f.size]); }, () => { /* A file that is being written is swapped for the finished one, and was gone again. */ }); };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('My backups', { create: true }), '');
  return out;
});
const box = (page: Page) => page.getByRole('group', { name: 'Automatic backup' });

test('songs are copied into the chosen folder, which is found again and asked for again', async ({ page, context }) => {
  await page.addInitScript(() => {
    (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('My backups', { create: true });
  });
  await openStudio(page, { mode: 'studio', editor: 'chords' });
  await command(page, 'Add section');
  await expect.poll(async () => (await storedSong<{ sections: unknown[] }>(page)).sections.length).toBe(2);
  await command(page, 'Settings');
  await box(page).getByRole('button', { name: 'Choose a backup folder' }).click();
  await expect(box(page).getByText(/^Songs are copied to "My backups". Last copy: Today/)).toBeVisible();
  const first = await inFolder(page);
  expect(first).toHaveLength(1);
  expect(first[0][0]).toMatch(/^Untitled song-[^/]+\/\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.stagewrite$/);
  expect(first[0][1]).toBeGreaterThan(500);
  await page.keyboard.press('Escape');

  // The next day the browser has forgotten that it was allowed.
  await command(page, 'Add section');
  await expect.poll(async () => (await storedSong<{ sections: unknown[] }>(page)).sections.length).toBe(3);
  const next = await context.newPage();
  await page.close();
  await next.addInitScript(() => {
    const p = FileSystemHandle.prototype as unknown as Record<string, unknown>;
    let yes = false;
    p.queryPermission = async () => (yes ? 'granted' : 'prompt');
    p.requestPermission = async () => { yes = true; return 'granted'; };
  });
  await next.goto('./');
  await next.getByRole('button', { name: 'Projects', exact: true }).first().click();
  const strip = next.getByRole('status').filter({ hasText: 'Copies to "My backups" are paused' });
  await expect(strip).toBeVisible();
  await strip.getByRole('button', { name: 'Allow the folder' }).click();
  await expect(strip).toHaveCount(0);
  await expect.poll(async () => (await inFolder(next)).length).toBe(2);
  await command(next, 'Settings');
  await box(next).getByRole('button', { name: 'Stop copying' }).click();
  await expect(box(next).getByRole('button', { name: 'Choose a backup folder' })).toBeVisible();
  expect(await inFolder(next)).toHaveLength(2);
});

test('a later change is copied by itself, an hour after the last copy and not before', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => { (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('My backups', { create: true }); });
  await openStudio(page, { mode: 'studio', editor: 'chords' });
  const sections = async () => (await storedSong<{ sections: unknown[] }>(page)).sections.length;
  await command(page, 'Add section');
  await page.clock.runFor(3000);
  await expect.poll(sections).toBe(2);
  await command(page, 'Settings');
  await box(page).getByRole('button', { name: 'Choose a backup folder' }).click();
  await expect(box(page).getByText(/Last copy: Today/)).toBeVisible();
  await page.keyboard.press('Escape');
  await command(page, 'Add section');
  await page.clock.runFor(60_000);
  await expect.poll(sections).toBe(3);
  await page.clock.runFor(10 * 60_000);
  expect(await inFolder(page)).toHaveLength(1);
  await page.clock.runFor(60 * 60_000);
  await expect.poll(async () => (await inFolder(page)).length).toBe(2);
});

test('without folders there is a reminder after two weeks, which a backup or a press puts off', async ({ page }) => {
  await page.addInitScript(() => { const w = window as unknown as Record<string, unknown>; delete w.showDirectoryPicker; delete w.showSaveFilePicker; });
  await openStudio(page, { mode: 'studio', editor: 'chords' });
  await command(page, 'Add section');
  await expect.poll(async () => (await storedSong<{ sections: unknown[] }>(page)).sections.length).toBe(2);
  const reminder = page.getByText('Your songs are kept only in this browser. Save a backup now and then');
  const age = async (days: number) => {
    await page.evaluate((at) => localStorage.setItem('sw3:backed-up', String(at)), Date.now() - days * DAY);
    await page.reload();
    await expect(page.locator('.topbar')).toBeVisible();
    await page.getByRole('button', { name: 'Projects', exact: true }).first().click();
    await expect(page.locator('[data-song]')).toHaveCount(1);
  };
  await age(13);
  await expect(reminder).toHaveCount(0);
  await age(15);
  await expect(reminder).toBeVisible();
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Back up now' }).click();
  await file;
  await expect(reminder).toHaveCount(0);
  await age(15);
  await page.getByRole('button', { name: 'Remind me in two weeks' }).click();
  await expect(reminder).toHaveCount(0);
  await page.reload();
  await expect(page.locator('[data-song]')).toHaveCount(1);
  await expect(reminder).toHaveCount(0);
  await command(page, 'Settings');
  await expect(page.getByText('This browser cannot copy songs into a folder by itself')).toBeVisible();
});

test('a first visit to Projects says where songs are kept', async ({ page }) => {
  await openStudio(page, { mode: 'projects' });
  await expect(page.getByText('Songs are kept only in this browser, on this device.')).toBeVisible();
  await expect(page.getByText('Save a backup now and then')).toHaveCount(0);
});
