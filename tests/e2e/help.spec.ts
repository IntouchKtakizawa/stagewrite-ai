import { expect, test, type Page } from '@playwright/test';
import { TOPICS } from '../../src/features/help/topics';
import { axe, openStudio, overflow } from './studio';
import { fixture, record } from './work';

test.use({ launchOptions: { args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }, permissions: ['microphone'] });

/** What only a recording, a take or a sound brings to the screen. */
const LATER = ['.arr-clip', '.arr-clip-takes', '.take-clip', '.sm-pads', '[aria-label="Instrument menu"]'];

const panel = (page: Page) => page.getByRole('complementary', { name: 'Step by step' });
async function open(page: Page, label: string) {
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Command' }).fill(`how to ${label}`);
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { name: label })).toBeFocused();
}

for (const [level, width] of [['simple', 1440], ['advanced', 1440], ['simple', 390]] as const) test(`every step of every topic leads somewhere from ${level}, ${width} wide`, async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width, height: 860 });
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
        if (step.at && LATER.includes(step.at)) await expect(panel(page).getByRole('status').nth(i), step.text).toContainText('It may need a step before it', { timeout: 8000 });
        else if (step.at) {
          const at = page.locator('[data-shown]');
          await expect(at, step.text).toBeVisible();
          // The help is never in the way of what it is showing, unless that fills the screen.
          const over = await page.evaluate(() => { const a = document.querySelector('[data-shown]')!.getBoundingClientRect(), b = document.querySelector('.help')!.getBoundingClientRect(); const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); return w > 0 && h > 0 ? (w * h) / (a.width * a.height) : 0; });
          const fills = await at.evaluate((el) => el.getBoundingClientRect().height > innerHeight * 0.4);
          expect(over, step.text).toBeLessThan(fills ? 0.8 : 0.25);
          // Messages do not cover the steps either.
          if (await page.locator('.toast').count()) expect(await page.evaluate(() => { const a = document.querySelector('.toast')!.getBoundingClientRect(), b = document.querySelector('.help')!.getBoundingClientRect(); return Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top); }), 'message over the help').toBe(false);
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

test('steps about recordings, takes and samples find them once they are there', async ({ page }) => {
  test.setTimeout(120_000);
  await openStudio(page, { mode: 'studio', editor: 'chords', level: 'simple', inspectorOpen: false });
  const leads = async (topic: string, steps: number[]) => {
    await open(page, TOPICS.find((t) => t.id === topic)!.label);
    for (const n of steps) {
      await panel(page).getByRole('button', { name: `Show me step ${n}` }).click();
      await expect(page.locator(`:is(${TOPICS.find((t) => t.id === topic)!.steps[n - 1].at})[data-shown]`), `${topic} ${n}`).toBeVisible();
    }
    await panel(page).getByRole('button', { name: 'Close help' }).click();
  };
  await record(page, 1500);
  await leads('voice', [4]);
  await leads('remix', [2]);
  await page.keyboard.press('Home');
  await record(page, 1500);
  await leads('takes', [3]);
  await page.locator('.arr-clip-takes').click();
  await leads('takes', [4]);
  await open(page, 'Make a kit out of a recording');
  await panel(page).getByRole('button', { name: 'Show me step 1' }).click();
  await page.locator('.sm-start, [aria-label="Pads editor"]').locator('input[type=file]').first().setInputFiles(fixture('beat.mp3'));
  await page.getByRole('button', { name: 'Cut into pads', exact: true }).click();
  await leads('sampler', [2, 3, 4]);
});

test('the keyboard gets back from the place to the step', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'chords' });
  await open(page, 'Make a chord progression');
  for (let i = 0; i < 12 && !(await panel(page).getByRole('button', { name: 'Show me step 1' }).evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Add chords')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('combobox', { name: 'Command' })).toBeFocused();
  await page.keyboard.type('Step by step');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { name: 'Make a chord progression' })).toBeFocused();
});

test('a step that needs an earlier one says so', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'chords', level: 'advanced' });
  await page.keyboard.press('Alt+Shift+N');
  await expect(page.locator('.arr-head')).toHaveCount(0);
  await open(page, 'Write a melody with notes');
  await panel(page).getByRole('button', { name: 'Show me step 3' }).click();
  await expect(panel(page).getByRole('status').nth(2)).toContainText('It may need a step before it', { timeout: 8000 });
});

test('on a small window the help leaves room for the work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openStudio(page, { mode: 'studio', editor: 'chords', pane: 'editor' });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Help' }).click();
  await page.getByRole('menuitem', { name: 'Step by step' }).click();
  await panel(page).getByRole('button', { name: 'Make a drum beat' }).click();
  await panel(page).getByRole('button', { name: 'Show me step 3' }).click();
  await expect(page.locator('.arr-lanes[data-shown]')).toBeVisible();
  expect((await panel(page).boundingBox())!.height).toBeLessThan(400);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(await axe(page)).toEqual([]);
});
