// The levels on a phone, where the layout is another question than how much is shown.
import { expect, test, type Page } from '@playwright/test';
import { axe, overflow } from './studio';

const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/phone-${name}.png` }); };
const small = (page: Page, where: string) => page.locator(where).evaluateAll((l) => l.filter((e) => e.getClientRects().length).map((e) => ({ name: e.getAttribute('aria-label') ?? e.textContent, r: e.getBoundingClientRect() })).filter(({ r }) => r.height < 43.5 || r.width < 43.5).map(({ name, r }) => `${name} ${Math.round(r.width)}x${Math.round(r.height)}`));

test('a first visit on a phone: ways to begin, five places, and the levels in the menu', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'What do you want to begin with?' })).toBeVisible();
  await shot(page, 'first');
  expect(await overflow(page)).toBe(0);
  expect(await axe(page)).toEqual([]);
  expect(await small(page, '.start button')).toEqual([]);
  await page.getByRole('button', { name: 'Make a beat' }).click();
  const bar = page.locator('.tabbar');
  await expect(bar.getByRole('button')).toHaveCount(5);
  await expect(page.getByRole('tab', { name: 'Drums' })).toHaveAttribute('aria-selected', 'true');
  await shot(page, 'beat');
  expect(await overflow(page)).toBe(0);
  expect(await small(page, '.transport button')).toEqual([]);
  await expect(page.getByRole('button', { name: /^Record audio on/ })).toBeVisible();
  // The band is the beat in Simple, and the mixer above it.
  await bar.getByRole('button').first().click();
  await bar.getByRole('button', { name: 'Band' }).click();
  await expect(page.getByRole('tab', { name: 'Drums' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Mixer' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'How much is shown' }).click();
  await shot(page, 'menu');
  await page.getByRole('menuitemcheckbox', { name: 'Advanced' }).or(page.getByRole('menuitemradio', { name: 'Advanced' })).click();
  await expect(page.getByRole('tab', { name: 'Mixer' })).toHaveCount(1);
  await expect(bar.getByRole('button')).toHaveCount(5);
  expect(await overflow(page)).toBe(0);
});
