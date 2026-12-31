import { expect, test, type Page } from '@playwright/test';
import { TOPICS } from '../../src/features/help/topics';
import { axe, openStudio, overflow } from './studio';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Step by step' });
async function open(page: Page, label: string) {
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Command' }).fill(`how to ${label}`);
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { name: label })).toBeFocused();
}

for (const level of ['simple', 'advanced'] as const) test(`every step of every topic leads somewhere from ${level}`, async ({ page }) => {
  test.setTimeout(180_000);
  for (const topic of TOPICS) {
    await test.step(topic.label, async () => {
      // From another page, with nothing open: a person may ask from anywhere.
      if (new URL(page.url()).protocol === 'about:') await openStudio(page, { mode: 'learn', level, inspectorOpen: false });
      else { await page.evaluate((l) => localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'learn', level: l, inspectorOpen: false })), level); await page.reload(); }
      await expect(page.locator('.topbar')).toBeVisible();
      await open(page, topic.label);
      for (const [i, step] of topic.steps.entries()) {
        const show = panel(page).getByRole('button', { name: `Show me step ${i + 1}` });
        if (!step.go && !step.at) { await expect(show).toHaveCount(0); continue; }
        await show.click();
        if (step.at) {
          const at = page.locator('[data-shown]');
          await expect(at, step.text).toBeVisible();
          // The help is never in the way of what it is showing, unless that fills the screen.
          const over = await page.evaluate(() => { const a = document.querySelector('[data-shown]')!.getBoundingClientRect(), b = document.querySelector('.help')!.getBoundingClientRect(); const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); return w > 0 && h > 0 ? (w * h) / (a.width * a.height) : 0; });
          expect(over, step.text).toBeLessThan(0.5);
        } else { await expect(page.getByRole('dialog'), step.text).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); }
        await expect(panel(page)).toBeVisible();
      }
    });
  }
});

test('help stays beside the work, names the keys as they are, and lets go of the focus', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sw3:keys', JSON.stringify({ 'notes.quantise': ['Alt+Y'], 'notes.add': [] })));
  await openStudio(page, { mode: 'studio', editor: 'piano' });
  await page.getByRole('menuitem', { name: 'Help' }).click();
  await page.getByRole('menuitem', { name: 'Step by step' }).click();
  // What fits the open editor comes first.
  await expect(panel(page).getByRole('button', { name: /^Write|^Record|^Make/ }).first()).toHaveText('Write a melody with notes');
  await panel(page).getByRole('button', { name: 'Write a melody with notes' }).click();
  await expect(panel(page).locator('li').nth(3).locator('kbd')).toHaveText(/Y$/);
  await expect(panel(page).locator('li').nth(2)).toContainText('Add note at playhead');
  expect(await axe(page)).toEqual([]);
  // The page behind is still in use.
  await page.getByRole('button', { name: 'Draw tool' }).click();
  await expect(page.getByRole('button', { name: 'Draw tool' })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('button', { name: 'All topics' }).click();
  await expect(panel(page).getByRole('heading', { name: 'Step by step' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
});

test('a step that needs an earlier one says so', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'chords', level: 'advanced' });
  await page.keyboard.press('Alt+Shift+N');
  await expect(page.locator('.arr-head')).toHaveCount(0);
  await open(page, 'Write a melody with notes');
  await panel(page).getByRole('button', { name: 'Show me step 3' }).click();
  await expect(panel(page).getByRole('status').nth(2)).toContainText('Do the steps before it first', { timeout: 8000 });
});

test('on a small window the help leaves room for the work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openStudio(page, { mode: 'studio', editor: 'chords', pane: 'editor' });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Help' }).click();
  await page.getByRole('menuitem', { name: 'Step by step' }).click();
  await panel(page).getByRole('button', { name: 'Record a voice' }).click();
  await panel(page).getByRole('button', { name: 'Show me step 2' }).click();
  await expect(page.locator('.arr-lanes[data-shown]')).toBeVisible();
  expect((await panel(page).boundingBox())!.height).toBeLessThan(400);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(await axe(page)).toEqual([]);
});
