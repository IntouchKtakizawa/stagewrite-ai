// Keeping moves on a phone, with a finger.
import { expect, test, type Locator } from '@playwright/test';
import { axe, openStudio, overflow } from './studio';

/** How high the part is that a finger can hit, through the middle of a control. */
const reach = (of: Locator) => of.evaluate((el) => {
  const r = el.getBoundingClientRect(), x = r.x + r.width / 2;
  let n = 0;
  for (let y = r.y - 30; y < r.bottom + 30; y++) { const at = document.elementFromPoint(x, y); if (at && (at === el || el.contains(at))) n++; }
  return n;
});

test('the mode is chosen with a finger, and nothing is cut off', async ({ page }, info) => {
  await openStudio(page, { pane: 'mixer', editor: 'mixer' });
  const mode = page.getByRole('button', { name: /^Automation of all channels/ });
  if (!(await mode.isVisible())) await page.getByRole('button', { name: 'Mixer' }).or(page.getByRole('tab', { name: 'Mixer' })).first().tap();
  await mode.tap();
  const touch = page.getByRole('menuitemcheckbox', { name: /^Touch:/ });
  await touch.tap();
  const own = page.getByRole('button', { name: 'Automation of Bass' });
  await own.scrollIntoViewIfNeeded(); await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await reach(own)).toBeGreaterThanOrEqual(43);
  await own.tap();
  await page.screenshot({ path: info.outputPath('phone.png') });
  await expect(page.getByRole('menuitemcheckbox', { name: /^Touch:/ })).toHaveAttribute('aria-checked', 'true');
  expect(await overflow(page)).toBeLessThanOrEqual(0); expect(await axe(page)).toEqual([]);
  await page.getByRole('menuitem', { name: 'Show the line' }).tap();
  const head = page.getByRole('button', { name: /^Automation of Bass: touch/ });
  await expect(head).toBeVisible();
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await reach(head)).toBeGreaterThanOrEqual(43);
  await page.screenshot({ path: info.outputPath('phone-line.png') });
  expect(await overflow(page)).toBeLessThanOrEqual(0); expect(await axe(page)).toEqual([]);
});

test.describe('on a tablet', () => {
  test.use({ viewport: { width: 1024, height: 900 } });
  test('the buttons over the tracks are large enough', async ({ page }, info) => {
    await openStudio(page);
    await page.getByRole('button', { name: 'Show automation' }).tap();
    const head = page.getByRole('button', { name: /^Automation of Bass: read/ });
    await expect(head).toBeVisible();
    await page.screenshot({ path: info.outputPath('tablet.png') });
    expect(await reach(head)).toBeGreaterThanOrEqual(43); expect(await reach(page.getByRole('button', { name: 'Use this automation of Bass' }))).toBeGreaterThanOrEqual(43);
    expect(await overflow(page)).toBeLessThanOrEqual(0); expect(await axe(page)).toEqual([]);
  });
});
