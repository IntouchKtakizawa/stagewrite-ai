// Keeping moves on a phone, with a finger.
import { expect, test } from '@playwright/test';
import { axe, openStudio, overflow } from './studio';

test('the mode is chosen with a finger, and nothing is cut off', async ({ page }, info) => {
  await openStudio(page, { pane: 'mixer', editor: 'mixer' });
  const mode = page.getByRole('button', { name: /^Automation of all channels/ });
  if (!(await mode.isVisible())) await page.getByRole('button', { name: 'Mixer' }).or(page.getByRole('tab', { name: 'Mixer' })).first().tap();
  await mode.tap();
  const touch = page.getByRole('menuitemcheckbox', { name: /^Touch:/ });
  expect((await touch.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await touch.tap();
  const own = page.getByRole('button', { name: 'Automation of Bass' });
  await own.scrollIntoViewIfNeeded(); await own.tap();
  await page.screenshot({ path: info.outputPath('phone.png') });
  await expect(page.getByRole('menuitemcheckbox', { name: /^Touch:/ })).toHaveAttribute('aria-checked', 'true');
  expect(await overflow(page)).toBeLessThanOrEqual(0); expect(await axe(page)).toEqual([]);
  await page.getByRole('menuitem', { name: 'Show the line' }).tap();
  const head = page.getByRole('button', { name: /^Automation of Bass: touch/ });
  await expect(head).toBeVisible();
  await page.screenshot({ path: info.outputPath('phone-line.png') });
  expect(await overflow(page)).toBeLessThanOrEqual(0); expect(await axe(page)).toEqual([]);
});
