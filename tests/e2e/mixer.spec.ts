import { expect, test, type Page } from '@playwright/test';
import { seedJournal, storedSong } from './song';
import { axe, weakControls } from './studio';

interface Insert { id: string; type: string; on: boolean; params: Record<string, number> }
interface Song { strips: Record<string, { inserts: Insert[]; sends: { bus: string; level: number; pre: boolean }[]; output: string }>; buses: { id: string; name: string }[]; master: { style: string; volume: number }; tracks: { id: string; name: string; mute: boolean; kind?: string }[] }

async function open(page: Page, ui: object = {}, theme = 'light') {
  const project = {
    schemaVersion: 3, id: 'e2e', name: 'Mixer song', tonic: 0, mode: 'major', genre: 'pop', mood: 'happy', complexity: 'standard', length: 4, bpm: 240, timeSig: { num: 4, den: 4 },
    tracks: ['Lead', 'Pad'].map((name, i) => ({ id: `t${i}`, name, instrument: 'piano', volume: 0.8, pan: 0, mute: false, solo: false, clef: 'treble' })),
    sections: [{ id: 's0', name: 'Verse', repeat: 1, bars: 2, chords: [{ id: 'c0', root: 0, quality: '', beats: 8 }], notes: { t0: [{ id: 'n0', pitch: 60, start: 0, dur: 1920, vel: 90 }, { id: 'n1', pitch: 64, start: 1920, dur: 1920, vel: 90 }] } }],
    activeSection: 0, notes: '', folder: '', favourite: false, createdAt: 1, updatedAt: Date.now(),
  };
  await page.addInitScript(([p, u, t]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', p);
    localStorage.setItem('stagewrite3:current', 'e2e');
    localStorage.setItem('sw2:theme', t);
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.45, editor: 'mixer', inspectorOpen: true, ...(u as object) }));
  }, [seedJournal(project), ui, theme] as const);
  await page.goto('/');
  await expect(page.locator('.mixer')).toBeVisible();
}
const strip = (page: Page, name: string) => page.getByRole('group', { name, exact: true }).and(page.locator('.strip'));
const slots = (page: Page, name: string) => strip(page, name).locator('.slot-name');
const panel = (page: Page) => page.locator('.fx-panel');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).first();
const song = (page: Page) => storedSong<Song>(page);
async function add(page: Page, channel: string, effect: string) {
  await strip(page, channel).getByRole('button', { name: `Add an effect to ${channel}` }).click();
  await page.getByRole('combobox', { name: 'Search effects' }).or(page.getByRole('searchbox', { name: 'Search effects' })).last().fill(effect);
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { name: effect })).toBeVisible();
}
const choose = async (page: Page, button: string | RegExp, item: string) => { await page.getByRole('button', { name: button }).click(); await page.getByRole('menuitem', { name: item }).or(page.getByRole('menuitemcheckbox', { name: item })).click(); };

test('adds effects, changes, bypasses and reorders them, routes through a bus, and finds it all again', async ({ page }) => {
  await open(page);
  await add(page, 'Lead', 'Compressor');
  const threshold = panel(page).getByRole('slider', { name: 'Threshold' });
  await panel(page).getByRole('button', { name: /^Threshold: .*Type a value/ }).click();
  await page.keyboard.type('-30');
  await page.keyboard.press('Enter');
  await expect(threshold).toHaveAttribute('aria-valuetext', '-30.0 dB');
  await threshold.focus();
  await page.keyboard.press('ArrowUp');
  await expect(threshold).not.toHaveAttribute('aria-valuetext', '-30.0 dB');
  await undo(page).click();
  await expect(threshold).toHaveAttribute('aria-valuetext', '-30.0 dB');

  await add(page, 'Lead', 'Reverb');
  await panel(page).getByRole('switch', { name: 'On' }).click();
  await expect(strip(page, 'Lead').getByRole('button', { name: 'Reverb on' })).toHaveAttribute('aria-pressed', 'false');
  await expect(slots(page, 'Lead')).toHaveText(['Compressor', 'Reverb']);
  await slots(page, 'Lead').filter({ hasText: 'Reverb' }).focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(slots(page, 'Lead')).toHaveText(['Reverb', 'Compressor']);
  // By mouse as well, back to where it was.
  await slots(page, 'Lead').filter({ hasText: 'Reverb' }).dragTo(slots(page, 'Lead').filter({ hasText: 'Compressor' }), { targetPosition: { x: 20, y: 20 } });
  await expect(slots(page, 'Lead')).toHaveText(['Compressor', 'Reverb']);

  await choose(page, 'Output of Lead: Master', 'New bus');
  await expect(strip(page, 'Bus 1')).toBeVisible();
  await expect(strip(page, 'Lead').getByRole('button', { name: 'Output of Lead: Bus 1' })).toBeVisible();
  await choose(page, 'Add a send to Pad', 'Bus 1');
  await strip(page, 'Pad').getByRole('button', { name: 'Send to Bus 1 before the fader' }).click();
  await undo(page).click();
  await expect(strip(page, 'Pad').getByRole('button', { name: 'Send to Bus 1 before the fader' })).toHaveAttribute('aria-pressed', 'false');

  await expect.poll(async () => (await song(page)).strips.t1?.sends.length).toBe(1);
  await page.reload();
  await expect(slots(page, 'Lead')).toHaveText(['Compressor', 'Reverb']);
  await expect(strip(page, 'Lead').getByRole('button', { name: 'Reverb on' })).toHaveAttribute('aria-pressed', 'false');
  await expect(strip(page, 'Lead').getByRole('button', { name: 'Output of Lead: Bus 1' })).toBeVisible();
  await slots(page, 'Lead').first().click();
  await expect(threshold).toHaveAttribute('aria-valuetext', '-30.0 dB');
  const kept = await song(page), [bus] = kept.buses;
  expect(kept.strips.t0).toMatchObject({ output: bus.id, inserts: [{ type: 'compressor', on: true, params: { threshold: -30 } }, { type: 'reverb', on: false }] });
  expect(kept.strips.t1.sends).toMatchObject([{ bus: bus.id, pre: false }]);
});

test('removing a bus sends its channels to the master, and undo brings all of it back', async ({ page }) => {
  await open(page);
  await choose(page, 'Output of Lead: Master', 'New bus');
  await choose(page, 'Add a send to Pad', 'Bus 1');
  await strip(page, 'Bus 1').locator('.strip-name').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Remove bus' }).click();
  await expect(strip(page, 'Bus 1')).toHaveCount(0);
  await expect(strip(page, 'Lead').getByRole('button', { name: 'Output of Lead: Master' })).toBeVisible();
  await undo(page).click();
  await expect(strip(page, 'Lead').getByRole('button', { name: 'Output of Lead: Bus 1' })).toBeVisible();
  await expect(strip(page, 'Pad').getByRole('list', { name: 'Sends of Pad' }).getByRole('listitem')).toHaveCount(1);
});

test('two buses cannot feed each other', async ({ page }) => {
  await open(page);
  for (let i = 0; i < 2; i++) await page.locator('.mix-bar').getByRole('button', { name: 'Bus' }).click();
  await choose(page, 'Output of Bus 1: Master', 'Bus 2');
  await page.getByRole('button', { name: 'Output of Bus 2: Master' }).click();
  await expect(page.getByRole('menu').getByRole('menuitem', { name: /Bus 1/ }).or(page.getByRole('menu').getByRole('menuitemcheckbox', { name: /Bus 1/ }))).toHaveAttribute('aria-disabled', 'true');
});

test('the equaliser is drawn by dragging its curve, and two settings can be compared', async ({ page }) => {
  await open(page);
  await add(page, 'Lead', 'Three-band EQ');
  const high = panel(page).getByRole('slider', { name: 'High', exact: true }), box = (await panel(page).locator('[data-handle="2"]').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 24, { steps: 4 });
  await page.mouse.up();
  const lifted = Number(await high.getAttribute('aria-valuenow'));
  expect(lifted).toBeGreaterThan(3);
  const compare = panel(page).getByRole('radiogroup', { name: 'Compare two settings' }).or(panel(page).getByRole('group', { name: 'Compare two settings' }));
  await compare.getByText('B', { exact: true }).click();
  await high.dblclick();
  await expect(high).toHaveAttribute('aria-valuenow', '0');
  await compare.getByText('A', { exact: true }).click();
  await expect(high).toHaveAttribute('aria-valuenow', String(lifted));
});

test('the spectrum goes on when the effect moves to another channel during playback', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await add(page, 'Lead', 'Three-band EQ');
  await page.locator('.t-btn.play').click();
  const painted = () => panel(page).locator('canvas').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v) => v > 0));
  await expect.poll(painted).toBe(true);
  await panel(page).getByRole('button', { name: 'More about this effect' }).click();
  await page.getByRole('menuitem', { name: 'Move to channel' }).click();
  await page.getByRole('menuitem', { name: 'Master', exact: true }).click();
  await expect(slots(page, 'Master')).toHaveText(['Three-band EQ']);
  await expect(panel(page)).toContainText('Master');
  await expect.poll(painted).toBe(true);
  expect(errors).toEqual([]);
});

test('keeps presets of an effect and of a channel, and adds from the browser', async ({ page }) => {
  await open(page, { browser: 'effects' });
  await strip(page, 'Lead').locator('.strip-name').click();
  if (!(await page.locator('.effects-tab').isVisible())) { await page.keyboard.press('b'); await page.getByRole('tab', { name: 'Effects' }).click(); }
  const tab = page.locator('.effects-tab');
  await tab.getByRole('searchbox', { name: 'Search effects' }).fill('gain');
  await tab.getByRole('button', { name: 'Add Gain to Lead' }).click();
  await panel(page).getByRole('button', { name: /^Gain: .*Type a value/ }).click();
  await page.keyboard.type('-6');
  await page.keyboard.press('Enter');
  await choose(page, /^Presets/, 'Save these settings');
  await page.getByRole('textbox', { name: 'Name of the preset' }).fill('Quieter');
  await page.keyboard.press('Enter');
  await tab.getByRole('searchbox', { name: 'Search effects' }).fill('');
  await tab.getByRole('button', { name: 'Save the effects of Lead' }).click();
  await page.getByRole('textbox', { name: 'Name of the channel preset' }).fill('My channel');
  await page.keyboard.press('Enter');
  await strip(page, 'Pad').locator('.strip-name').click();
  await tab.getByRole('button', { name: /^My channel/ }).click();
  await expect(slots(page, 'Pad')).toHaveText(['Gain']);
  await expect.poll(async () => (await song(page)).strips.t1?.inserts[0]?.params.gain).toBe(-6);
  await tab.getByRole('button', { name: /^Limiter/ }).or(tab.getByRole('button', { name: 'Add Limiter to Pad' })).first().dragTo(strip(page, 'Lead').locator('.rack'));
  await expect(slots(page, 'Lead')).toContainText(['Limiter']);
});

test('bounces a channel to a new audio track, and undo takes it away', async ({ page }) => {
  await open(page);
  await strip(page, 'Lead').locator('.strip-name').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Bounce to a new audio track' }).click();
  await expect.poll(async () => (await song(page)).tracks.some((t) => t.kind === 'audio'), { timeout: 25000 }).toBe(true);
  expect((await song(page)).tracks.find((t) => t.id === 't0')!.mute).toBe(true);
  await undo(page).click();
  await expect.poll(async () => (await song(page)).tracks.map((t) => [t.id, t.mute])).toEqual([['t0', false], ['t1', false]]);
});

test('masters the song, measures it, and compares without changing it', async ({ page }) => {
  test.setTimeout(90000);
  await open(page);
  await page.locator('.mix-bar').getByText('Mastering').click();
  const view = page.locator('.mastering');
  await view.getByRole('combobox', { name: 'Starting point' }).selectOption({ label: 'Pop Master' });
  await view.getByRole('button', { name: 'Use this chain' }).click();
  await expect.poll(async () => (await song(page)).master.style).toBe('clean');
  expect((await song(page)).strips.master.inserts.at(-1)!.type).toBe('limiter');
  await view.getByRole('button', { name: 'Measure the song' }).click();
  await expect(view.getByRole('button', { name: 'Measure again' })).toBeVisible({ timeout: 60000 });
  const [without, chain] = (await view.getByRole('row', { name: /^Loudness/ }).getByRole('cell').allTextContents()).map((t) => Number(t.replace('−', '-')));
  expect(without).toBeLessThan(0);
  expect(chain).toBeGreaterThan(without);
  await expect(view.getByText(/louder one is turned down by/)).toBeVisible();
  const before = await song(page);
  await view.getByText('Without chain').click();
  await expect(view.getByRole('radio', { name: 'Without chain' }).or(view.getByRole('button', { name: 'Without chain' }))).toBeVisible();
  expect(await song(page)).toEqual(before);
});

for (const theme of ['light', 'dark']) test(`the effect panel, mastering and the effects tab are accessible in ${theme}`, async ({ page }) => {
  await open(page, {}, theme);
  await add(page, 'Lead', 'Three-band EQ');
  await page.keyboard.press('Escape');
  expect(await axe(page)).toEqual([]);
  expect(await weakControls(page)).toEqual([]);
  await add(page, 'Lead', 'Compressor');
  await page.locator('.mix-bar').getByText('Mastering').click();
  await expect(page.locator('.mastering')).toBeVisible();
  await page.locator('.mastering h2').first().click();
  await page.keyboard.press('b');
  await page.getByRole('tab', { name: 'Effects' }).click();
  await expect(page.locator('.effects-tab')).toBeVisible();
  // The tabs of the browser itself belong to another part of the app and have faults of their own.
  expect(await axe(page, ['.browser-tabs'])).toEqual([]);
  expect(await weakControls(page)).toEqual([]);
});
