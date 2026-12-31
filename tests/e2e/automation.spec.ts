// Drawing automation over the tracks, through the interface of the built app.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { axe, openStudio, overflow } from './studio';

interface Lane { channel: string; target: string; on: boolean; points: { tick: number; value: number; curve: string }[] }
const lanes = async (page: Page) => (await storedSong<{ automation: Lane[] }>(page, { automation: [] })).automation;
const line = (page: Page, of: string, control = 'Volume') => page.getByRole('slider', { name: new RegExp(`^${control} automation of ${of}\\.`) });

test.beforeEach(async ({ page }) => {
  await openStudio(page, { editor: 'mixer' });
  await page.getByRole('button', { name: 'Show automation' }).click();
  await expect(line(page, 'Bass')).toBeVisible();
});

test('a line is drawn, moved, bent, undone and taken away with the pointer', async ({ page }) => {
  // Looking at a control changes nothing.
  expect(await lanes(page)).toEqual([]);
  const bass = line(page, 'Bass'), r = (await bass.boundingBox())!;
  await page.mouse.click(r.x + 200, r.y + r.height * 0.7);
  await expect.poll(async () => (await lanes(page))[0]?.points.length).toBe(2);
  const [was] = await lanes(page);
  expect(was).toMatchObject({ channel: 'bass', target: 'volume', on: true }); expect(was.points[0].tick).toBe(0); expect(was.points[1].value).toBeLessThan(was.points[0].value);
  const dot = page.locator('.arr-auto .point').nth(1), at = (await dot.locator('circle').last().boundingBox())!, x = at.x + at.width / 2, y = at.y + at.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 110, y - 15, { steps: 6 });
  await expect(page.locator('.arr-auto-value')).toHaveText(/dB$/);
  await page.mouse.up();
  await expect.poll(async () => { const q = (await lanes(page))[0].points[1]; return q.tick > was.points[1].tick && q.value > was.points[1].value; }).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await lanes(page))[0].points[1]).toEqual(was.points[1]);
  // The first point stands on the edge of the lane, so only its right half can be reached.
  const edge = (await page.locator('.arr-auto .point').first().locator('.reach').boundingBox())!;
  await page.mouse.click(edge.x + edge.width / 2 + 5, edge.y + edge.height / 2, { button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: 'Smooth to the next point' }).or(page.getByRole('menuitemradio', { name: 'Smooth to the next point' })).or(page.getByRole('menuitem', { name: 'Smooth to the next point' })).first().click();
  await expect.poll(async () => (await lanes(page))[0].points[0].curve).toBe('smooth');
  await page.getByRole('button', { name: 'Use this automation of Bass' }).click();
  await expect.poll(async () => (await lanes(page))[0].on).toBe(false);
  await page.getByRole('button', { name: 'Clear this automation of Bass' }).click();
  await expect.poll(() => lanes(page)).toEqual([]);
});

test('the keyboard does it all, for any control, and the master has a row', async ({ page }) => {
  await page.getByLabel('Control to automate on Chords').selectOption({ label: 'Pan' });
  const pan = line(page, 'Chords', 'Pan');
  await pan.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await lanes(page))[0]).toMatchObject({ channel: 'chords', target: 'pan', points: [{ tick: 0, value: 0.5 }] });
  await page.keyboard.press('Shift+ArrowUp');
  await expect(pan).toHaveAttribute('aria-valuetext', '20 right, point 1 of 1');
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await lanes(page))[0].points[0].tick).toBeGreaterThan(0);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await lanes(page))[0].points).toEqual([]);
  const master = line(page, 'Master');
  await master.scrollIntoViewIfNeeded();
  await master.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await lanes(page)).some((l) => l.channel === 'master')).toBe(true);
});

test('regions come back, tracks can be taller, and it is readable', async ({ page }, info) => {
  const bass = line(page, 'Bass'), r = (await bass.boundingBox())!;
  for (const [x, h] of [[120, 0.2], [260, 0.75], [420, 0.4]]) await page.mouse.click(r.x + x, r.y + r.height * h);
  expect(await axe(page)).toEqual([]); expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath('automation.png') });
  await page.keyboard.press('Alt+a');
  await expect(bass).toHaveCount(0);
  const row = page.locator('.arr-lane').first(), low = (await row.boundingBox())!.height;
  await page.keyboard.press('Alt+h');
  await expect.poll(async () => (await row.boundingBox())!.height).toBeGreaterThan(low + 30);
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: info.outputPath('tall.png') });
});

test('markers and changes of tempo stand on the timeline', async ({ page }, info) => {
  const kept = () => storedSong<{ markers: { name: string; tick: number }[]; tempo: { tick: number; bpm: number }[] }>(page, { markers: [], tempo: [] });
  await page.keyboard.press('Alt+a');
  await page.keyboard.press('Alt+j');
  const flag = page.getByRole('button', { name: 'Marker Marker 1, bar 1' });
  await flag.dblclick();
  await page.getByLabel('Name', { exact: true }).last().fill('Intro');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(async () => (await kept()).markers).toMatchObject([{ name: 'Intro', tick: 0 }]);
  const r = (await page.locator('.arr-ruler').boundingBox())!, bar = await page.locator('.arr-bar.numbered').nth(1).evaluate((el) => (el as HTMLElement).offsetLeft);
  await page.mouse.click(r.x + 2 * bar, r.y + r.height - 5);
  await page.keyboard.press('Alt+b');
  const tempo = page.getByRole('spinbutton', { name: 'Tempo from here' });
  await tempo.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(async () => (await kept()).tempo).toMatchObject([{ tick: 3840, bpm: 100 }]);
  const change = page.getByRole('button', { name: 'Tempo 100 BPM, bar 3' });
  await change.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await kept()).tempo[0].tick).toBeGreaterThan(3840);
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: info.outputPath('marks.png') });
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await kept()).tempo).toEqual([]);
});
