// What the reviewers of the finished app found on the timeline, in recording and in takes, checked in the built app.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { openStudio } from './studio';

test.use({ launchOptions: { args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }, permissions: ['microphone'] });

interface Clip { id: string; name: string; asset: string; trackId: string; start: number; length: number; mute: boolean; takes: string | null; piece?: boolean }
interface Song { clips: Clip[]; sections: { name: string; repeat: number; bars: number }[]; tracks: { id: string; name: string }[] }
const song = (page: Page) => storedSong<Song>(page, { clips: [], sections: [], tracks: [] });
const clips = async (page: Page) => (await song(page)).clips;
const heard = async (page: Page) => (await clips(page)).filter((c) => !c.mute).sort((a, b) => a.start - b.start);
async function record(page: Page, ms: number) {
  const files = async () => new Set((await clips(page)).map((c) => c.asset)).size, before = await files(), button = page.getByRole('button', { name: 'Record audio' });
  await button.click();
  await expect(page.locator('.arr-live')).toBeVisible();
  await page.waitForTimeout(ms);
  await button.click();
  await expect.poll(files).toBe(before + 1);
}

test('singing only the opening again keeps the rest of the first take, and deleting takes them all', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await record(page, 4000);
  const [first] = await clips(page);
  await record(page, 1200);
  const now = await heard(page);
  expect(now).toHaveLength(2);
  expect(now[1].asset).toBe(first.asset);
  expect(now[0].asset).not.toBe(first.asset);
  // The new recording is the one that is chosen.
  await expect(page.locator('.arr-clip.selected')).toHaveCount(1);
  await expect(page.locator('.arr-clip.selected')).toHaveAttribute('data-clip', now[0].id);

  // With a take in focus, the keys of the timeline leave the recording where it is.
  await page.getByRole('button', { name: 'Show 2 takes' }).click();
  await page.locator('.take-clip').first().focus();
  await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Delete');
  expect((await heard(page)).map((c) => c.start)).toEqual(now.map((c) => c.start));

  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace');
  await expect.poll(async () => (await clips(page)).length).toBe(0);
  await page.getByRole('status').filter({ hasText: 'with all of its takes' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await heard(page)).length).toBe(2);
});

test('the recordings of later sections move when an earlier one is repeated or made longer', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await record(page, 900);
  const bar = 1920, starts = async () => (await clips(page)).map((c) => c.start).sort((a, b) => a - b), length = async () => (await song(page)).sections[0].bars * bar;
  await page.locator('.arr-section-name').first().click();
  await page.keyboard.press('Alt+d');
  await expect.poll(async () => (await clips(page)).length).toBe(2);
  const was = await starts(), pass = await length();
  expect(was[1] - was[0]).toBe(pass);
  await page.locator('.arr-section-name').first().click();
  await page.keyboard.press('Alt+r');
  await expect.poll(starts).toEqual([was[0], was[1] + pass]);
  await page.keyboard.press('Alt+Shift+r');
  await expect.poll(starts).toEqual(was);
  // Pulling the edge does the same.
  const pull = (await page.locator('.arr-section-pull').first().boundingBox())!, width = (await page.locator('.arr-section').first().boundingBox())!.width;
  await page.mouse.move(pull.x + pull.width / 2, pull.y + pull.height / 2); await page.mouse.down();
  await page.mouse.move(pull.x + width, pull.y + 8, { steps: 6 }); await page.mouse.up();
  await expect.poll(starts).toEqual([was[0], was[1] + pass]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(starts).toEqual(was);
  // And so does the length in bars.
  await page.locator('.arr-section').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Length, metre and key…' }).click();
  const field = page.getByRole('spinbutton', { name: 'Shortest length in bars' });
  await field.click(); await field.fill(String(pass / bar + 4)); await field.press('Enter');
  await expect.poll(starts).toEqual([was[0], was[1] + 4 * bar]);
});
