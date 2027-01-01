// A recorded instrument that was saved for offline comes from this device, also what was never played.
import { expect, test } from '@playwright/test';
import { openStudio } from './studio';

test('an instrument that was saved plays without a connection', async ({ page, context }) => {
  test.setTimeout(180_000);
  await openStudio(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.getByRole('button', { name: /^Settings/ }).first().click();
  await page.locator('.packs summary').click();
  const row = page.locator('.packs li').filter({ hasText: 'Concert grand' });
  await row.getByRole('button', { name: 'Save Concert grand for offline' }).click();
  await expect(row).toContainText('. On this device', { timeout: 120_000 });
  const urls = await page.evaluate(async () => (await (await caches.open('stagewrite-samples-v1')).keys()).map((r) => r.url).filter((u) => u.includes('/lib/')));
  expect(urls.length).toBe(199);
  await context.setOffline(true);
  const got = await page.evaluate(async (list) => Promise.all(list.map(async (u) => { const r = await fetch(u); return r.ok && (await r.arrayBuffer()).byteLength > 0; })), [urls.find((u) => u.endsWith('zones.json'))!, ...urls.filter((u) => u.endsWith('.flac')).slice(0, 5)]);
  expect(got).toEqual(Array(6).fill(true));
  await context.setOffline(false);
});
