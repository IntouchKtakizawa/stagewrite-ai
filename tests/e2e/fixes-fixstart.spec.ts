// First steps: what is written is heard, what is shown is there, and every screen says what to do next.
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { Project } from '../../src/state/project';
import { storedSong } from './song';
import { axe } from './studio';
import { exportAs } from './work';

test.setTimeout(90_000);
const visit = async (browser: Browser, way: string, size = { width: 1440, height: 900 }) => {
  const page = await (await browser.newContext({ viewport: size, permissions: ['microphone'], baseURL: test.info().project.use.baseURL })).newPage();
  // Without the save dialog of the system, a file arrives as a download.
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await page.goto('./');
  await page.getByRole('button', { name: way }).click();
  await expect(page.getByRole('heading', { name: 'How much do you want to see?' })).toHaveCount(0);
  return page;
};
const heads = (page: Page) => page.locator('.arr-head').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')));
const tab = (page: Page, name: string) => page.locator('.editor-tabs').getByRole('tab', { name, exact: true }).click();
const card = (page: Page, name: string) => page.getByRole('group', { name: 'In the key' }).getByRole('button', { name: new RegExp(` ${name},`) });
const song = (page: Page) => storedSong<Project>(page);
const roots = async (page: Page) => (await song(page)).sections[0].chords.map((c) => c.root);
const menu = (page: Page, channel: string) => page.locator(`.arr-head[aria-label="${channel}"]`).click({ button: 'right' });
const remove = async (page: Page, channel: string) => { await menu(page, channel); await page.getByRole('menuitem', { name: 'Delete track' }).click(); await expect.poll(() => heads(page)).not.toContain(channel); };
const peak = async (page: Page) => { const { data } = await exportAs(page, /Audio/); let top = 0; for (let i = 44; i + 3 < data.length; i += 3) top = Math.max(top, Math.abs(data.readIntLE(i, 3))); return top / 2 ** 23; };

test('chords tapped one after another in an empty project stay, are heard and are exported', async ({ browser }) => {
  const page = await visit(browser, 'Empty project');
  await tab(page, 'Chords');
  const c = card(page, 'C'), before = (await c.boundingBox())!;
  for (const name of ['C', 'F', 'G']) await card(page, name).click();
  await expect.poll(() => roots(page)).toEqual([0, 5, 7]);
  expect((await c.boundingBox())!, 'the cards stay where they were').toEqual(before);
  expect(await heads(page)).toEqual(['Chords']);
  expect(await peak(page)).toBeGreaterThan(0.02);
  // One that is chosen is still replaced.
  await page.locator('.chl-chord').nth(1).click();
  await page.getByRole('button', { name: /^Replace with Am,/ }).first().click();
  await expect.poll(() => roots(page)).toEqual([0, 9, 7]);
  await page.context().close();
});

test('the first chord and its track are one step, and a deleted Chords track is offered but never comes back by itself', async ({ browser }) => {
  const page = await visit(browser, 'Empty project');
  await tab(page, 'Chords');
  await card(page, 'C').click();
  await expect.poll(() => heads(page)).toEqual(['Chords']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => heads(page)).toEqual([]);
  await expect(page.locator('.chl-chord')).toHaveCount(0);
  await card(page, 'C').click();
  await remove(page, 'Chords');
  await page.locator('.chl-chord').click();
  await page.keyboard.press('Delete');
  await expect(page.locator('.chl-chord')).toHaveCount(0);
  await card(page, 'F').click();
  await expect(page.locator('.chl-chord')).toHaveCount(1);
  expect(await heads(page)).toEqual([]);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('No track plays the chords of this song.')).toBeVisible();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.keyboard.press('ControlOrMeta+e');
  const dialog = page.locator('dialog[open]');
  await expect(dialog.getByText('No track plays the chords of this song.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Play them' }).click();
  await expect(dialog.getByRole('button', { name: 'Export', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect.poll(() => heads(page)).toEqual(['Chords']);
  await page.context().close();
});

test('an idea put into a beat brings the track that plays it', async ({ browser }) => {
  const page = await visit(browser, 'Make a beat');
  // Nothing plays chords or bass yet, so there is nothing to choose for them.
  await expect(page.getByLabel('Bass line')).toHaveCount(0);
  await expect(page.getByLabel('Chord instrument')).toHaveCount(0);
  await tab(page, 'Chords');
  await page.getByRole('button', { name: 'Chord ideas…' }).click();
  await page.getByRole('button', { name: 'Write ideas', exact: true }).click();
  await page.getByRole('button', { name: /^Apply/ }).first().click();
  await expect.poll(() => heads(page)).toEqual(['Chords', 'Drums']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => heads(page)).toEqual(['Drums']);
  await page.context().close();
});

test('the drum grid shows no beat as playing without drums, and a step brings them, unless they were deleted', async ({ browser }) => {
  const page = await visit(browser, 'Empty project');
  await tab(page, 'Drums');
  const on = page.getByRole('switch', { name: 'Drums' }), step = page.getByRole('button', { name: 'Tom, step 3', exact: true });
  await expect(on).toHaveAttribute('aria-checked', 'false');
  await step.click();
  await expect(on).toHaveAttribute('aria-checked', 'true');
  expect(await heads(page)).toEqual(['Drums']);
  expect(await peak(page)).toBeGreaterThan(0.05);
  await remove(page, 'Drums');
  await tab(page, 'Drums');
  await expect(on).toHaveAttribute('aria-checked', 'false');
  await step.click();
  await expect(step).toHaveAttribute('aria-pressed', 'false');
  expect(await heads(page)).toEqual([]);
  await page.getByRole('button', { name: 'Add drums' }).click();
  await expect(on).toHaveAttribute('aria-checked', 'true');
  expect(await heads(page)).toEqual(['Drums']);
  await page.context().close();
});

test('the panels know the tracks that are played for the user', async ({ browser }) => {
  const page = await visit(browser, 'Chords played for me'), track = page.getByRole('region', { name: /^Track/ });
  await expect(track.getByLabel('Name of this track')).toHaveValue('Chords');
  await expect(track.getByLabel('Instrument')).toBeVisible();
  await page.locator('.arr-head[aria-label="Bass"] .arr-head-name').click();
  await expect(track.getByLabel('Name of this track')).toHaveValue('Bass');
  await expect(track).toContainText('2 of 3');
  await track.getByLabel('Line').selectOption('walk');
  const volume = track.getByLabel('Volume');
  await volume.fill('-12'); await volume.press('Enter');
  await expect.poll(async () => { const { playback: b } = await song(page); return [b.bass, b.mix.bass.toFixed(2)]; }).toEqual(['walk', '0.25']);
  await track.getByLabel('Name of this track').fill('Low end');
  await expect.poll(() => heads(page)).toContain('Low end');
  await expect(page.getByText('no tracks')).toHaveCount(0);
  await tab(page, 'Play');
  await expect(page.locator('.pl-none')).toContainText('Chords, Low end and Drums are played for you.');
  await tab(page, 'Piano roll');
  await expect(page.locator('.pr-none')).toContainText('Chords, Low end and Drums are played for you.');
  expect(await axe(page)).toEqual([]);
  // Drums that are there cannot be added again, and the menu says so.
  await page.getByRole('button', { name: /^Add/ }).first().click();
  await expect(page.getByRole('menuitem', { name: /^Drums/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menuitem', { name: /^Drums/ })).toContainText('This song has drums');
  await page.context().close();
});

test('an instrument in an empty project opens the keyboard, and recording on it never calls the song empty', async ({ browser }) => {
  const page = await visit(browser, 'Empty project');
  await expect(page.getByRole('heading', { name: 'Add your first track' })).toBeVisible();
  await page.getByRole('button', { name: /^Instrument/ }).click();
  await page.getByRole('menuitem', { name: 'Grand piano' }).click();
  await expect(page.locator('.pl-record')).toBeVisible();
  await page.locator('.pl-record').click();
  await page.waitForTimeout(800);
  await expect(page.getByText('This song is empty')).toHaveCount(0);
  await page.context().close();
});

test('a double-click on a ready-made beat puts it into the song', async ({ browser }) => {
  const page = await visit(browser, 'Empty project');
  await page.getByRole('button', { name: /browser/i }).first().click();
  await page.locator('[data-loop]').filter({ hasText: 'Dusty boom bap' }).locator('.snd-name').dblclick();
  await expect.poll(async () => (await song(page)).blocks.length).toBe(1);
  await page.context().close();
});

for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`Record something shows how to record, and the take while it is made, at ${size.width}`, async ({ browser }) => {
    const own = await browser.browserType().launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-audio-output'] });
    try {
      const page = await visit(own, 'Record something', size), here = page.locator('.rec-here');
      await expect(here.getByRole('heading', { name: 'Ready to record on Audio' })).toBeVisible();
      // The timeline has its own findings with an empty audio track.
      expect((await axe(page)).filter((x) => !x.includes('.arr-lane'))).toEqual([]);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/record-${size.width}.png` });
      await here.getByRole('button', { name: 'Record', exact: true }).click();
      await expect(here.getByRole('heading', { name: 'Recording on Audio' })).toBeVisible();
      await expect(page.getByText('No recording is selected')).toHaveCount(0);
      await expect(here.locator('.rec-time')).toHaveText('0:02', { timeout: 15_000 });
      await expect(here.locator('.rec-wave path')).toHaveAttribute('d', /M\d/);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/take-${size.width}.png` });
      await here.getByRole('button', { name: 'Stop' }).click();
      await expect.poll(async () => (await song(page)).clips.length).toBe(1);
      await expect(here).toHaveCount(0);
    } finally { await own.close(); }
  });
}
