// Keeping the moves of faders and knobs while the song plays, through the interface of the built app.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { axe, openStudio, overflow } from './studio';

interface Lane { channel: string; target: string; on: boolean; points: { tick: number; value: number; curve: string }[] }
const lanes = async (page: Page) => (await storedSong<{ automation: Lane[] }>(page, { automation: [] })).automation;
const strip = (page: Page, name: string) => page.locator('.mix-strips').getByRole('slider', { name: `${name} volume`, exact: true });
const play = (page: Page) => page.locator('.t-btn.play').click();
async function choose(page: Page, mode: string) {
  await page.getByRole('button', { name: /^Automation of all channels/ }).click();
  await page.getByRole('menuitemcheckbox', { name: new RegExp(`^${mode}:`) }).click();
}
/** Take a control, move it, stay on it, and let go. */
async function drag(page: Page, of: ReturnType<Page['locator']>, dy: number, hold = 300) {
  const r = (await of.boundingBox())!, x = r.x + r.width / 2, y = r.y + r.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + dy, { steps: 8 }); await page.waitForTimeout(hold);
}
const value = async (of: ReturnType<Page['locator']>) => Number(await of.getAttribute('aria-valuenow'));

test.beforeEach(async ({ page }) => { await openStudio(page, { editor: 'mixer' }); });

test('a pass in Touch is kept, is one step to undo, and moves the fader when it is played again', async ({ page }, info) => {
  const bass = strip(page, 'Bass');
  await choose(page, 'Touch');
  expect(await axe(page)).toEqual([]);
  await play(page); await page.waitForTimeout(500);
  await drag(page, bass, 40);
  await expect(page.locator('.strip-db.writing')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('writing.png') });
  await page.mouse.up();
  // Longer than edits are taken together for.
  await page.waitForTimeout(1600);
  expect(await lanes(page)).toEqual([]);
  await drag(page, bass, -125); await page.mouse.up(); await page.waitForTimeout(400);
  await play(page);
  await expect.poll(async () => (await lanes(page)).map((l) => `${l.channel} ${l.target}`)).toEqual(['bass volume']);
  const [{ points }] = await lanes(page), values = points.map((q) => q.value);
  expect(points.length).toBeGreaterThan(6); expect(points.length).toBeLessThan(60);
  expect(Math.min(...values)).toBeLessThan(values[0]); expect(Math.max(...values)).toBeGreaterThan(values[0]);
  // The line is seen to move the fader.
  await page.keyboard.press('Home'); await play(page);
  const seen = new Set<number>();
  for (let n = 0; n < 40; n++) { seen.add(await value(bass)); await page.waitForTimeout(40); }
  expect(seen.size).toBeGreaterThan(4);
  await play(page);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => lanes(page)).toEqual([]);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await lanes(page))[0]?.points.length).toBe(points.length);
});

test('in Read a hand is heard and nothing is kept, and without play the fader says why it stays', async ({ page }) => {
  const bass = strip(page, 'Bass');
  await page.getByRole('button', { name: 'Show automation' }).click();
  const line = page.getByRole('slider', { name: /^Volume automation of Bass\./ });
  await line.focus(); await page.keyboard.press('Enter');
  await expect.poll(async () => (await lanes(page)).length).toBe(1);
  const was = await lanes(page), stood = await value(bass);
  await expect(bass).toHaveAttribute('aria-disabled', 'true');
  await play(page); await page.waitForTimeout(400);
  await expect(bass).not.toHaveAttribute('aria-disabled', 'true');
  await drag(page, bass, 40);
  expect(await value(bass)).toBeLessThan(stood);
  await page.mouse.up();
  await expect(page.getByText(/follows its automation again/)).toBeVisible();
  await expect.poll(() => value(bass)).toBe(stood);
  await play(page); await page.waitForTimeout(300);
  expect(await lanes(page)).toEqual(was);
});

test('Latch goes on after the hand, and pans are kept as well', async ({ page }) => {
  await choose(page, 'Latch');
  const pan = page.locator('.mix-strips').getByRole('slider', { name: 'Melody pan' });
  await play(page); await page.waitForTimeout(400);
  await drag(page, pan, -40, 100); await page.mouse.up(); await page.waitForTimeout(1200);
  await play(page);
  await expect.poll(async () => (await lanes(page))[0]?.target).toBe('pan');
  const points = (await lanes(page))[0].points, last = points[points.length - 1];
  expect(last.value).toBeGreaterThan(0.6); expect(points[points.length - 2].value).toBeCloseTo(last.value, 3);
  // More than a second at any tempo a new song has.
  expect(last.tick - points[points.length - 2].tick).toBeGreaterThan(480);
});

test('a loop that turns writes the round, and the song plays on', async ({ page }) => {
  await choose(page, 'Latch'); await play(page); await page.waitForTimeout(400);
  await drag(page, strip(page, 'Bass'), 30, 50); await page.mouse.up();
  // Four bars at the tempo of a new song are nine seconds or so.
  await expect.poll(async () => (await lanes(page)).length, { timeout: 16_000 }).toBe(1);
  await expect(page.locator('.t-btn.play')).toHaveAttribute('aria-label', /Stop|Pause/);
  const { points } = (await lanes(page))[0];
  expect(points[points.length - 1].tick).toBe(4 * 4 * 480);
  await play(page);
  expect((await lanes(page))[0].points).toEqual(points);
});

test('knobs of an effect are kept', async ({ page }) => {
  await page.keyboard.press('b'); await page.getByRole('tab', { name: 'Effects' }).click();
  const tab = page.locator('.effects-tab');
  await tab.getByRole('searchbox', { name: 'Search effects' }).fill('gain');
  await tab.getByRole('button', { name: /^Add Gain to/ }).click();
  const knob = page.locator('.fx-panel').getByRole('slider', { name: 'Gain', exact: true });
  await expect(knob).toBeVisible();
  await choose(page, 'Touch');
  await play(page); await page.waitForTimeout(400);
  await drag(page, knob, -30); await page.mouse.up(); await page.waitForTimeout(400);
  await play(page);
  await expect.poll(async () => (await lanes(page))[0]?.target).toMatch(/^fx:.*:gain$/);
});

test('a stretch is chosen, scaled, copied, cleared and pasted', async ({ page }, info) => {
  await page.getByRole('button', { name: 'Show automation' }).click();
  const bass = page.getByRole('slider', { name: /^Volume automation of Bass\./ }), r = (await bass.boundingBox())!;
  for (const [x, h] of [[120, 0.3], [200, 0.7], [280, 0.4], [600, 0.5]]) await page.mouse.click(r.x + x, r.y + r.height * h);
  await expect.poll(async () => (await lanes(page))[0]?.points.length).toBe(5);
  const before = (await lanes(page))[0].points;
  await page.keyboard.down('Shift');
  await page.keyboard.press('Escape');
  await page.mouse.move(r.x + 100, r.y + 4); await page.mouse.down(); await page.mouse.move(r.x + 300, r.y + 20, { steps: 5 });
  await expect(page.locator('.arr-auto-sweep')).toBeVisible();
  await page.mouse.up(); await page.keyboard.up('Shift');
  await page.keyboard.press('Alt+ArrowDown');
  const span = (q: { value: number }[]) => Math.max(...q.slice(1, 4).map((x) => x.value)) - Math.min(...q.slice(1, 4).map((x) => x.value));
  await expect.poll(async () => span((await lanes(page))[0].points)).toBeLessThan(span(before));
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => span((await lanes(page))[0].points)).toBeCloseTo(span(before), 6);
  await page.keyboard.press('ControlOrMeta+x');
  await expect.poll(async () => (await lanes(page))[0].points.some((q) => Math.abs(q.value - before[2].value) < 1e-4)).toBe(false);
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(async () => (await lanes(page))[0].points.some((q) => Math.abs(q.value - before[2].value) < 1e-4)).toBe(true);
  await bass.click({ button: 'right', position: { x: 450, y: 10 } });
  await expect(page.getByRole('menuitem', { name: 'Paste at the playhead' })).toBeEnabled();
  expect(await axe(page)).toEqual([]); expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath('menu.png') });
});

test('the inspector says that a line moves the volume, and shows it', async ({ page }) => {
  const fader = strip(page, 'Melody');
  await choose(page, 'Touch'); await play(page); await page.waitForTimeout(400);
  await drag(page, fader, 40, 100); await page.mouse.up(); await page.waitForTimeout(300); await play(page);
  const shown = page.getByRole('button', { name: /dB, automated$/ });
  await shown.click();
  await expect(page.getByRole('slider', { name: /^Volume automation of Melody\./ })).toBeVisible();
});

test('while Touch is on, M reaches every chosen channel', async ({ page }) => {
  await choose(page, 'Touch');
  await page.locator('.mix-strips .strip-name').filter({ hasText: 'Bass' }).click();
  await page.locator('.mix-strips .strip-name').filter({ hasText: 'Drums' }).click({ modifiers: ['ControlOrMeta'] });
  await play(page); await page.waitForTimeout(500);
  await page.locator('.mix-strips').getByRole('button', { name: 'Mute Bass' }).click();
  await page.waitForTimeout(900);
  await play(page);
  await expect.poll(async () => (await lanes(page)).filter((l) => l.target === 'mute').map((l) => l.channel).sort()).toEqual(['bass', 'drums']);
});
