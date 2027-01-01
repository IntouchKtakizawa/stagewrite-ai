import { expect, test } from '@playwright/test';
import { axe, openStudio, overflow } from './studio';

test('the meters stand in place of the strips on a phone', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  if (!(await page.locator('.mixer').isVisible())) await page.getByRole('navigation').getByRole('button', { name: 'Band' }).last().tap();
  const button = page.locator('.mix-bar').getByRole('button', { name: 'Meters' }), panel = page.getByRole('complementary', { name: 'Meters' });
  await button.scrollIntoViewIfNeeded(); await button.tap();
  await expect(panel).toBeVisible();
  await expect(page.locator('.mix-strips')).toBeHidden();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  for (const b of await panel.getByRole('button').all()) { const box = (await b.boundingBox())!; expect(box.height, await b.innerText()).toBeGreaterThanOrEqual(43.5); }
  expect(await axe(page)).toEqual([]);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await button.tap();
  await expect(page.locator('.mix-strips')).toBeVisible();
});

test('a phone says that mono is on, and turns it off from any editor', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const mono = page.locator('.mix-bar').getByRole('button', { name: 'Mono' });
  await mono.scrollIntoViewIfNeeded(); await mono.tap();
  await page.getByRole('navigation').getByRole('button', { name: 'Write' }).tap();
  await page.getByRole('button', { name: 'Playback options, Mono is on' }).tap();
  await page.getByRole('button', { name: 'Mono is on. Turn it off' }).tap();
  await expect(page.getByRole('button', { name: 'Mono is on. Turn it off' })).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
