// A hosted plugin in the built app, under the security policy that it is served with.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { axe, openStudio } from './studio';

interface Insert { type: string; params: Record<string, number>; state?: unknown }
const insert = async (page: Page) => (await storedSong<{ strips: Record<string, { inserts: Insert[] }> }>(page, { strips: {} })).strips.chords?.inserts[0];

test('a plugin is found in the list, draws its own window, and what is set there is kept and undone', async ({ page }, info) => {
  const trouble: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') trouble.push(m.text()); });
  page.on('pageerror', (e) => trouble.push(e.message));
  await openStudio(page, { editor: 'mixer' });
  await page.getByRole('button', { name: 'Add an effect to Chords' }).click();
  await page.keyboard.type('vowel');
  await expect(page.getByText('Plugin', { exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('region', { name: 'Vowel filter on Chords' });
  await expect(panel).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  const pad = panel.getByRole('slider', { name: /^Vowel\. Up and down/ });
  await expect(pad).toBeVisible({ timeout: 10_000 });
  const r = (await pad.boundingBox())!;
  await page.mouse.move(r.x + 40, r.y + 60); await page.mouse.down(); await page.mouse.move(r.x + r.width / 2, r.y + r.height * 0.3, { steps: 5 }); await page.mouse.up();
  await expect.poll(async () => Math.abs(((await insert(page))?.params.vowel ?? 9) - 2)).toBeLessThan(0.1);
  expect((await insert(page))!.params.size).toBeGreaterThan(110);
  expect((await insert(page))!.state).toBeTruthy();
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: info.outputPath('plugin.png') });
  // The window follows what happens outside of it.
  await page.getByRole('button', { name: /^Undo/ }).first().click();
  await expect.poll(async () => (await insert(page))!.params.vowel).toBe(0);
  await expect(pad).toHaveAttribute('aria-valuenow', '0.00');
  await expect(panel.getByRole('alert')).toHaveCount(0);
  expect(trouble).toEqual([]);
});

test('a song with a plugin opens with it again', async ({ page }) => {
  await openStudio(page, { editor: 'mixer' });
  await page.getByRole('button', { name: 'Add an effect to Chords' }).click();
  await page.keyboard.type('vowel');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Presets/ }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Giant' }).or(page.getByRole('menuitem', { name: 'Giant' })).first().click();
  await expect.poll(async () => (await insert(page))?.params.size).toBe(145);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  await page.getByRole('button', { name: /^Vowel filter/ }).filter({ hasText: 'Vowel filter' }).click();
  await expect(page.getByRole('slider', { name: /^Vowel\. Up and down/ })).toHaveAttribute('aria-valuetext', 'O, throat 145%', { timeout: 10_000 });
});
