import { expect, test, type Page } from '@playwright/test';
import { axe } from './studio';

/** Contrast is judged once everything has faded in. */
const seen = async (page: Page) => { await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished))); return axe(page); };

test('a phone says that playback skips without pushing anything off the screen', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { drops: number };
    w.drops = 0;
    Object.defineProperty(AudioContext.prototype, 'playbackStats', { configurable: true, get: () => ({ underrunEvents: w.drops, underrunDuration: w.drops * 0.05 }) });
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', pane: 'arrange' }));
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  const chip = page.getByRole('button', { name: 'Playback is skipping. See what helps' });
  await page.waitForTimeout(2500);
  await expect(async () => { await page.evaluate(() => { (window as unknown as { drops: number }).drops += 2; }); await expect(chip).toBeVisible({ timeout: 900 }); }).toPass({ timeout: 10_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const box = (await chip.boundingBox())!, options = (await page.getByRole('button', { name: /^Playback options/ }).boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
  expect(options.x + options.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.setViewportSize({ width: 360, height: 700 });
  expect(await page.evaluate(() => { const r = document.querySelector('.transport-end')!.getBoundingClientRect(); return r.right <= innerWidth; })).toBe(true);
  await page.screenshot({ path: 'test-results/health-phone.png' });
  await chip.click();
  await expect(page.getByRole('button', { name: 'Make playback lighter' })).toBeVisible();
  await page.screenshot({ path: 'test-results/health-phone-panel.png' });
  expect(await seen(page)).toEqual([]);
});
