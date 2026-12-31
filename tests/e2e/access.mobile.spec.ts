// The same rules on a phone: every page, every editor and every dialog fits, and breaks no rule of axe.
import { expect, test, type Page } from '@playwright/test';
import { axe, openStudio, overflow } from './studio';

const EDITORS = ['chords', 'piano', 'score', 'drums', 'mixer', 'lyrics', 'audio', 'sampler'];
async function check(page: Page, where: string) {
  await expect(page.locator('.pane-loading')).toHaveCount(0);
  expect.soft(await axe(page), where).toEqual([]);
  expect.soft(await overflow(page), where).toBeLessThanOrEqual(0);
}

for (const theme of ['light', 'dark'] as const) test(`every page, editor and dialog of a phone, ${theme}`, async ({ page }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStudio(page, { mode: 'start' }, theme);
  const go = async (ui: object) => {
    await page.evaluate((u) => localStorage.setItem('sw3:workspace', JSON.stringify({ level: 'advanced', ...u })), ui);
    await page.reload();
    await expect(page.locator('.topbar')).toBeVisible();
  };
  for (const mode of ['start', 'projects', 'learn', 'tune']) { await go({ mode }); await check(page, mode); }
  for (const editor of EDITORS) { await go({ mode: 'studio', pane: 'editor', editor }); await expect(page.locator('.editor-body')).toBeVisible(); await check(page, editor); }
  for (const pane of ['arrange', 'inspector']) { await go({ mode: 'studio', pane, editor: 'chords' }); await check(page, pane); }
  for (const key of ['?', 'ControlOrMeta+,', 'ControlOrMeta+e', 'ControlOrMeta+i', 'ControlOrMeta+k']) {
    await page.keyboard.press(key);
    await expect(page.getByRole('dialog')).toBeVisible();
    await check(page, key);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

test('the list of keys and the help are made for a finger', async ({ page }) => {
  await openStudio(page, { mode: 'studio', pane: 'editor', editor: 'chords', level: 'simple' });
  const small = (root: string) => page.locator(root).evaluate((el) => [...el.querySelectorAll('button, input')].filter((b) => (b as HTMLElement).checkVisibility()).map((b) => ({ r: b.getBoundingClientRect(), n: b.getAttribute('aria-label') ?? b.textContent })).filter(({ r }) => r.height < 43.5 || r.width < 43.5).map(({ r, n }) => `${n} ${Math.round(r.width)} x ${Math.round(r.height)}`));
  await page.keyboard.press('?');
  await page.locator('li[data-id="play.loop"] .keys-key').tap();
  expect(await small('.keys')).toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Close', exact: true }).tap();
  await page.getByRole('button', { name: 'Menu', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'Help' }).tap();
  await page.getByRole('menuitem', { name: 'Step by step' }).tap();
  const help = page.getByRole('complementary', { name: 'Step by step' });
  await expect(help).toBeVisible();
  expect(await small('.help')).toEqual([]);
  await help.getByRole('button', { name: 'Record a voice or an instrument' }).tap();
  expect(await small('.help')).toEqual([]);
  expect(await axe(page)).toEqual([]);
});
