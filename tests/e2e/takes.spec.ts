// The rows of takes under a track, worked as a person would, in the built app. How a passage put together
// from takes sounds is measured in tests/audio/takes.spec.ts.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { axe, openStudio } from './studio';

test.use({ launchOptions: { args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }, permissions: ['microphone'] });

interface Clip { id: string; name: string; asset: string; start: number; length: number; mute: boolean; takes: string | null; take?: number; piece?: boolean }
const clips = async (page: Page) => (await storedSong<{ clips: Clip[] }>(page, { clips: [] })).clips;
/** Which take is heard, part by part. */
const heard = async (page: Page) => (await clips(page)).filter((c) => !c.mute).sort((a, b) => a.start - b.start).map((c) => c.take);
async function record(page: Page, ms: number, count: number) {
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect(page.locator('.arr-live')).toBeVisible();
  await page.waitForTimeout(ms);
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect.poll(async () => (await clips(page)).length).toBe(count);
}
/** Three takes of the same thing, one after the other. Nothing is moved between them. */
async function three(page: Page) {
  for (const [i, ms] of [2600, 2800, 3300].entries()) await record(page, ms, i + 1);
  await page.getByRole('button', { name: 'Show 3 takes' }).click();
  await expect(page.locator('.take-clip')).toHaveCount(3);
}
async function swipe(page: Page, take: number, from: number, to: number, drop = true) {
  const r = (await page.locator('.take-clip').nth(take - 1).boundingBox())!, y = r.y + r.height / 2;
  await page.mouse.move(r.x + r.width * from, y); await page.mouse.down();
  await page.mouse.move(r.x + r.width * ((from + to) / 2), y, { steps: 4 }); await page.mouse.move(r.x + r.width * to, y, { steps: 4 });
  if (drop) await page.mouse.up();
}

test('singing it again makes takes, and parts of them are chosen, split, joined and undone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await three(page);
  const all = await clips(page);
  // Every take stays whole, and only the last is heard.
  expect(all.map((c) => c.mute)).toEqual([true, true, false]);
  expect(new Set(all.map((c) => c.takes)).size).toBe(1);
  await expect(page.locator('.arr-clip')).toHaveCount(1);

  await swipe(page, 1, 0.3, 0.6);
  await expect(page.locator('.arr-clip')).toHaveCount(3);
  await expect.poll(async () => heard(page)).toEqual([3, 1, 3]);
  await expect(page.locator('.take-clip').nth(0)).toHaveAccessibleName(/used in 1 part/);
  await expect(page.locator('.take-clip').nth(1)).toHaveAccessibleName(/not used/);
  await swipe(page, 2, 0.1, 0.25, false);
  await expect(page.locator('.take-swipe')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect.poll(async () => heard(page)).toEqual([3, 1, 3]);

  // Dragging a joint on the track moves it for both parts.
  const joint = (await page.locator('.arr-clip').nth(1).boundingBox())!, before = (await clips(page)).filter((c) => c.piece).sort((a, b) => a.start - b.start);
  await page.mouse.move(joint.x + joint.width - 3, joint.y + joint.height - 6); await page.mouse.down();
  await page.keyboard.down('ControlOrMeta');
  await page.mouse.move(joint.x + joint.width + 25, joint.y + joint.height - 6, { steps: 5 }); await page.mouse.up();
  await page.keyboard.up('ControlOrMeta');
  await expect.poll(async () => (await clips(page)).filter((c) => c.piece).sort((a, b) => a.start - b.start)[2].start).toBeGreaterThan(before[2].start + 20);
  await expect.poll(async () => heard(page)).toEqual([3, 1, 3]);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  await expect(page.locator('.take-clip')).toHaveCount(3);

  // The same with the keyboard: split at the playhead, then go through the takes for that side.
  await page.locator('.arr-clip').click();
  const ruler = (await page.locator('.arr-ruler').boundingBox())!, clip = (await page.locator('.arr-clip').boundingBox())!;
  await page.mouse.click(clip.x + clip.width / 2, ruler.y + ruler.height - 4);
  await page.locator('.arr-clip').click({ position: { x: 20, y: 24 } });
  await page.keyboard.press('Alt+p');
  await expect(page.locator('.arr-clip')).toHaveCount(2);
  await page.keyboard.press('Alt+v');
  // Where the older take ends sooner, the later one goes on.
  await expect.poll(async () => (await heard(page)).slice(0, 2)).toEqual([3, 1]);
  await page.keyboard.press('Alt+Shift+v');
  await expect.poll(async () => (await heard(page)).slice(0, 2)).toEqual([3, 3]);
  expect(errors).toEqual([]);
});

test('a tap plays one take and changes nothing, and the menus put the takes together or tidy them', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await three(page);
  const before = JSON.stringify(await clips(page));
  await page.locator('.take-clip').nth(1).click();
  const listen = page.getByRole('button', { name: /^(Stop|Listen to) Take 2 of/ });
  await expect(listen).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.take-clip').nth(1).click();
  await expect(listen).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.take-clip').nth(0).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Stop Take 1 of/ })).toBeVisible();
  // It ends by itself at the end of the take.
  await expect(page.getByRole('button', { name: /^Listen to Take 1 of/ })).toBeVisible({ timeout: 9000 });
  expect(JSON.stringify(await clips(page))).toBe(before);
  expect(await axe(page)).toEqual([]);

  await page.getByRole('button', { name: /^Take 2 of .* menu$/ }).click();
  await page.getByRole('menuitem', { name: /Use the whole take/ }).or(page.getByRole('menuitemcheckbox', { name: /Use the whole take/ })).click();
  await expect.poll(async () => (await clips(page)).map((c) => c.mute)).toEqual([true, false, true]);

  await swipe(page, 1, 0.1, 0.3);
  await expect.poll(async () => heard(page)).toEqual([2, 1, 2]);
  const takesMenu = async (item: string) => {
    await page.locator('.arr-clip').first().click({ button: 'right', position: { x: 15, y: 25 } });
    await page.getByRole('menuitem', { name: /^Takes/ }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  await takesMenu('Flatten to one recording');
  await expect(page.locator('.take-clip')).toHaveCount(4);
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  await expect.poll(async () => (await clips(page)).map((c) => c.mute)).toEqual([true, true, true, false]);
  let now = await clips(page);
  expect(new Set(now.map((c) => c.asset)).size).toBe(4);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.arr-clip')).toHaveCount(3);
  await takesMenu('Keep only what is heard');
  await expect(page.locator('.take-clip')).toHaveCount(0);
  await expect.poll(async () => (await clips(page)).length).toBe(3);
  now = await clips(page);
  expect(now.map((c) => [c.takes, c.mute, c.piece])).toEqual([[null, false, undefined], [null, false, undefined], [null, false, undefined]]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.take-clip')).toHaveCount(3);
});

test('deleting what is heard takes its takes along, and a moved phrase keeps its takes', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await three(page);
  await page.locator('.arr-clip').click();
  const r = (await page.locator('.arr-clip').boundingBox())!;
  await page.mouse.move(r.x + 40, r.y + 25); await page.mouse.down(); await page.mouse.move(r.x + 160, r.y + 25, { steps: 6 }); await page.mouse.up();
  // All three at the same new place.
  await expect.poll(async () => { const at = (await clips(page)).map((c) => c.start); return at[0] > 300 && new Set(at).size; }).toBe(1);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await clips(page)).length).toBe(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await clips(page)).map((c) => c.mute)).toEqual([true, true, false]);
  // Cut and pasted, the phrase has all of its takes, and one of them is heard.
  await page.locator('.arr-clip').click();
  await page.keyboard.press('ControlOrMeta+x');
  await expect.poll(async () => (await clips(page)).length).toBe(0);
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(async () => { const now = await clips(page); return [now.map((c) => c.mute), new Set(now.map((c) => c.takes)).size, now.every((c) => c.takes)]; }).toEqual([[true, true, false], 1, true]);
  // A copy is what is heard, and nothing else.
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(async () => (await clips(page)).map((c) => [c.mute, !!c.takes])).toEqual([[true, true], [true, true], [false, true], [false, false]]);
});

test('the head of a take stands for the passage at the playhead', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const seek = async (x: number) => { const r = (await page.locator('.arr-ruler').boundingBox())!; await page.mouse.click(r.x + x, r.y + r.height - 4); };
  await record(page, 1400, 1); await record(page, 1400, 2);
  await seek(500);
  await record(page, 1400, 3); await record(page, 1400, 4);
  await page.getByRole('button', { name: 'Show 2 takes' }).first().click();
  await expect(page.locator('.take-clip')).toHaveCount(4);
  await page.locator('.arr-lanes [data-section]').first().click();
  const use = async (x: number) => {
    await seek(x);
    await page.getByRole('button', { name: /^Take 1 of .* menu$/ }).click();
    await page.getByRole('menuitem', { name: /Use the whole take/ }).or(page.getByRole('menuitemcheckbox', { name: /Use the whole take/ })).click();
    // Nothing stays selected, so that only the playhead can say which passage is meant.
    await page.locator('.arr-lanes [data-section]').first().click();
  };
  await use(540);
  await expect.poll(async () => (await clips(page)).map((c) => c.mute)).toEqual([true, false, false, true]);
  await use(40);
  await expect.poll(async () => (await clips(page)).map((c) => c.mute)).toEqual([false, true, false, true]);
});

test('Record pressed in a playing song begins there, and pressed again it leaves the song playing', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await record(page, 5000, 1);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const stop = page.getByRole('button', { name: 'Stop', exact: true });
  await expect(stop).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect(page.locator('.arr-live')).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect.poll(async () => heard(page)).toEqual([1, 2, 1]);
  await expect(stop).toBeVisible();
  await stop.click();
});

test('takes are chosen with a finger, and the rows still scroll up and down', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, permissions: ['microphone'] }), page = await context.newPage();
  await openStudio(page, { mode: 'studio', pane: 'arrange' });
  await expect(page.locator('.arr-lanes')).toBeVisible();
  for (const [i, ms] of [2600, 3000].entries()) await record(page, ms, i + 1);
  await page.getByRole('button', { name: 'Show 2 takes' }).tap();
  await expect(page.locator('.take-clip')).toHaveCount(2);
  expect(await page.locator('.take-clip').first().evaluate((el) => getComputedStyle(el).touchAction)).toBe('pan-y');
  // Warnings about the loud test tone lie over the rows on a phone.
  for (const close = page.getByRole('button', { name: 'Dismiss' }); await close.count();) await close.first().tap();
  const r = (await page.locator('.take-clip').first().boundingBox())!, y = r.y + r.height / 2, cdp = await context.newCDPSession(page);
  const at = (f: number) => [{ x: r.x + Math.min(r.width, 280) * f, y }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.3) });
  for (const f of [0.35, 0.45, 0.55, 0.65]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(f) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => heard(page)).toEqual([2, 1, 2]);
  await page.getByRole('button', { name: /^Take 1 of .* menu$/ }).tap();
  const item = page.getByRole('menuitem', { name: 'Listen' });
  await expect(item).toBeVisible();
  // Every menu of the app has items of this height.
  await expect.poll(async () => (await item.boundingBox())!.height).toBeGreaterThanOrEqual(42);
  await context.close();
});
