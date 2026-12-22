import { expect, test } from '@playwright/test';
import { axe, openStudio, overflow, weakControls } from './studio';

const OLD = ['.pane-editor .view', '.project-list'];

for (const width of [390, 360]) test(`every place fits a phone ${width} wide`, async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width, height: 780 });
  await openStudio(page, { mode: 'studio', pane: 'editor', editor: 'chords' });
  const nav = page.getByRole('navigation', { name: 'Main' });
  const fits = async (where: string) => {
    await expect(page.locator('.pane-loading')).toHaveCount(0);
    expect.soft(await overflow(page), where).toBe(0);
    // Everything in the bars is big enough for a finger, counting the space around it that also responds.
    const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.topbar button, .transport button, .tabbar button, .editor-tabs button, .learn button, .tune button, .playback-sheet button')]
      .filter((e) => e.checkVisibility()).flatMap((e) => { const r = e.getBoundingClientRect(), a = getComputedStyle(e, '::after'); const h = Math.max(r.height, a.position === 'absolute' ? parseFloat(a.height) || 0 : 0); return h < 43.5 || r.width < 43.5 ? [`${e.getAttribute('aria-label') ?? e.textContent} ${Math.round(r.width)}x${Math.round(h)}`] : []; }));
    expect.soft(small, where).toEqual([]);
  };
  for (const name of ['Projects', 'Arrange', 'Band', 'Inspect', 'Write']) { await nav.getByRole('button', { name }).click(); await expect(nav.getByRole('button', { name })).toHaveAttribute('aria-current', 'page'); await fits(name); }
  for (const name of ['Learn', 'Tuner']) {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('menu').getByRole('menuitem', { name }).or(page.getByRole('menuitemcheckbox', { name })).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await fits(name);
  }
  expect(await axe(page, OLD)).toEqual([]);
});

test('the tab strip shows that it scrolls and keeps the open tab in view', async ({ page }) => {
  await openStudio(page, { mode: 'studio', pane: 'editor', editor: 'chords' });
  const strip = page.getByRole('tablist', { name: 'Editor' });
  await expect(strip).toHaveAttribute('data-more-right', '');
  await expect(strip).not.toHaveAttribute('data-more-left', '');
  await strip.getByRole('tab', { name: 'Chords' }).focus();
  await page.keyboard.press('End');
  const last = strip.getByRole('tab', { name: 'Lyrics' });
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(strip).toHaveAttribute('data-more-left', '');
  await expect(strip).not.toHaveAttribute('data-more-right', '');
});

test('playback options have a place on the phone', async ({ page }) => {
  await openStudio(page, { mode: 'studio', pane: 'arrange' });
  await page.getByRole('button', { name: 'Playback options' }).click();
  const sheet = page.getByRole('dialog', { name: 'Playback' });
  for (const name of ['Metronome', 'Count-in']) {
    const s = sheet.getByRole('switch', { name });
    const was = await s.getAttribute('aria-checked');
    await s.click();
    await expect(s).toHaveAttribute('aria-checked', was === 'true' ? 'false' : 'true');
  }
  await sheet.getByRole('combobox', { name: 'Time' }).selectOption('3/4');
  const key = sheet.getByRole('combobox', { name: 'Key' });
  await key.selectOption('7');
  await expect(key).toHaveValue('7');
  await sheet.getByRole('button', { name: 'This section' }).click();
  await expect(sheet.getByRole('button', { name: 'This section' })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('button', { name: 'Faster' }).click();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Playback options' })).toBeFocused();
  await page.reload();
  await page.getByRole('button', { name: 'Playback options' }).click();
  await expect(sheet.getByRole('combobox', { name: 'Time' })).toHaveValue('3/4');
});

for (const theme of ['light', 'dark'] as const) test(`the playback sheet is legible in the ${theme} theme`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStudio(page, { mode: 'studio', pane: 'arrange' }, theme);
  await page.getByRole('button', { name: 'Playback options' }).click();
  await expect(page.getByRole('dialog', { name: 'Playback' })).toBeVisible();
  // Shows focus as a keyboard would, so that the rings are measured too.
  await page.keyboard.press('Tab');
  expect(await weakControls(page, '.topbar, .transport > :not(.transport-end), .tabbar, main')).toEqual([]);
  expect(await axe(page, OLD)).toEqual([]);
});

test('menus on a phone open one inside the other', async ({ page }) => {
  await openStudio(page, { mode: 'studio', pane: 'arrange' });
  const button = page.getByRole('button', { name: 'Menu', exact: true });
  await button.click();
  await page.getByRole('menuitem', { name: 'Song' }).click();
  await expect(page.getByRole('menuitem', { name: /Add section/ })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Back' }).click();
  await expect(page.getByRole('menuitem', { name: 'File' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(button).toBeFocused();
});

test('the on-screen keyboard does not cover the field', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await openStudio(page, { mode: 'studio', pane: 'editor', editor: 'lyrics' });
  const field = page.locator('.editor-body textarea').first();
  await field.focus();
  // Emulation has no keyboard, so shrink the visual viewport in the way a real one does.
  await page.evaluate(() => { Object.defineProperty(visualViewport, 'height', { value: innerHeight - 320, configurable: true }); visualViewport!.dispatchEvent(new Event('resize')); });
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  expect(await page.locator('.app').evaluate((e) => e.getBoundingClientRect().height)).toBe(460);
  expect((await field.boundingBox())!.y).toBeLessThan(400);
  expect(await field.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
});

test.describe('on its side', () => {
  test.use({ viewport: { width: 844, height: 390 } });
  test('there is room for the transport and one editor', async ({ page }) => {
    await openStudio(page, { mode: 'studio', pane: 'editor', editor: 'mixer' });
    expect(await overflow(page)).toBe(0);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.pane-arrange')).toHaveCount(0);
    for (const tab of ['Mixer', 'Drums', 'Piano roll']) {
      await page.getByRole('tab', { name: tab }).click();
      expect((await page.getByRole('tab', { name: tab }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      const body = page.locator('.editor-body');
      await expect(page.locator('.pane-loading')).toHaveCount(0);
      expect((await body.boundingBox())!.height, tab).toBeGreaterThan(270);
      // Not one scrolling box inside another in the same direction.
      const nested = await body.evaluate((e) => [e, ...e.querySelectorAll('*')].filter((x) => x.scrollHeight > x.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(x).overflowY)).map((x) => x.className));
      expect(nested.length, `${tab}: ${nested.join(', ')}`).toBeLessThan(2);
    }
  });
});
