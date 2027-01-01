import { devices, expect, test, type Page } from '@playwright/test';
import type { Project } from '../../src/state/schema';
import { axe, openStudio, weakControls } from './studio';
import { storedSong as stored } from './song';

const NOTHING = { tracks: [], patterns: [], blocks: [], sections: [] } as unknown as Project;
/** A song that was never touched is not stored yet, and reading it then would wait for ever. */
const song = (page: Page) => Promise.race([stored<Project>(page).catch(() => NOTHING), new Promise<Project>((r) => { setTimeout(() => r(NOTHING), 700); })]);
const drums = (page: Page) => page.locator('.ds');
const step = (page: Page, pad: string, n: number) => drums(page).getByRole('button', { name: new RegExp(`^${pad}, step ${n}(,|$)`) });
const item = (page: Page, name: string | RegExp) => page.getByRole('menuitem', { name }).or(page.getByRole('menuitemcheckbox', { name }));
async function openKit(page: Page, theme?: 'light' | 'dark') {
  await openStudio(page, { editor: 'drums' }, theme);
  await page.keyboard.press('b');
  await page.getByRole('tab', { name: 'Instruments' }).click();
  await page.locator('.inst').getByRole('button', { name: 'Dry studio kit', exact: true }).click();
  await page.locator('.inst').getByRole('button', { name: 'New track' }).click();
  await expect(drums(page)).toBeVisible();
}

const RATE = 44100;
/** Hits at these seconds. */
function hitsWav(seconds: number, at: number[]): Buffer {
  const n = Math.round(seconds * RATE), x = new Float32Array(n), out = Buffer.alloc(44 + n * 2);
  at.forEach((s, k) => { for (let i = 0; i < RATE * 0.1; i++) { const j = Math.round(s * RATE) + i; if (j < n) x[j] += 0.8 * Math.exp(-i / 900) * Math.cos((2 * Math.PI * (120 + 70 * (k % 4)) * i) / RATE); } });
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(n * 2, 40);
  x.forEach((v, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32000), 44 + i * 2));
  return out;
}
async function chop(page: Page, name: string, buffer: Buffer) {
  await openStudio(page, { mode: 'studio', editor: 'sampler', pane: 'editor' });
  await page.getByLabel('Choose a file: audio file').setInputFiles({ name, mimeType: 'audio/wav', buffer });
  await page.getByRole('button', { name: 'Cut into pads' }).click();
  await expect(page.getByRole('region', { name: 'Pads editor' })).toBeVisible();
}

test('cutting a loop writes the pattern that replays it, and the drum editor shows it', async ({ page }) => {
  await chop(page, 'Break.wav', hitsWav(4, Array.from({ length: 16 }, (_, i) => i * 0.25)));
  await expect.poll(async () => (await song(page)).patterns.length).toBe(1);
  let s = await song(page);
  const track = s.tracks.at(-1)!, hits = () => s.patterns[0].lanes.flatMap((l) => l.steps.map((x) => x.at * 120 + (x.shift ?? 0))).sort((a, b) => a - b);
  // One hit for each pad, in the order of the pads, and evenly apart as in the loop.
  expect(track.patch?.type === 'pads' && track.patch.pads.length).toBe(16);
  expect(hits()).toHaveLength(16);
  hits().forEach((t, i) => expect(Math.abs(t - i * 240)).toBeLessThan(15));
  expect(s.blocks.map((b) => [b.trackId, b.start, b.length])).toEqual([[track.id, 0, 3840]]);
  await expect(page.locator('.arr-block')).toHaveAccessibleName('Break, pattern of 32 steps, 1 rounds');

  // Cut otherwise: the pattern follows.
  await page.getByRole('combobox', { name: 'Cut', exact: true }).selectOption('parts');
  await page.getByRole('combobox', { name: 'Parts' }).selectOption('8');
  await page.getByRole('button', { name: 'Cut into 8' }).click();
  await expect.poll(async () => (await song(page)).patterns[0].lanes.length).toBe(8);

  // The same pattern in the drum editor.
  await page.locator('.arr-block').dblclick();
  await expect(step(page, 'Slice 2', 5)).toHaveAttribute('aria-pressed', 'true');
  await expect(step(page, 'Slice 2', 6)).toHaveAttribute('aria-pressed', 'false');
  await step(page, 'Slice 2', 6).click();
  await expect.poll(async () => (await song(page)).patterns[0].lanes[1].steps.length).toBe(2);

  // Now it was changed by hand, so another cut leaves it alone. A new one is written on request.
  await page.getByRole('tab', { name: 'Sampler' }).or(page.getByRole('button', { name: 'Sampler', exact: true })).first().click();
  await page.getByRole('combobox', { name: 'Cut', exact: true }).selectOption('parts');
  await page.getByRole('combobox', { name: 'Parts' }).selectOption('4');
  await page.getByRole('button', { name: 'Cut into 4' }).click();
  await expect(page.getByText(/changed by hand, so it stays as it is/)).toBeVisible();
  s = await song(page);
  expect([s.patterns.length, s.patterns[0].lanes[1].steps.length]).toEqual([1, 2]);
  await page.getByRole('button', { name: 'Write a pattern' }).click();
  await expect.poll(async () => (await song(page)).patterns.map((x) => [x.name, x.lanes.length])).toEqual([['Break', 8], ['Break 2', 4]]);
});

test('one undo takes back a cut with its track and pattern', async ({ page }) => {
  await chop(page, 'Break.wav', hitsWav(2, [0, 0.5, 1, 1.5]));
  await expect.poll(async () => (await song(page)).blocks.length).toBe(1);
  const tracks = (await song(page)).tracks.length;
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => { const s = await song(page); return [s.tracks.length, s.patterns.length, s.blocks.length]; }).toEqual([tracks - 1, 0, 0]);
});

test('a single short hit stays whole', async ({ page }) => {
  await chop(page, 'Clap.wav', hitsWav(0.3, [0]));
  await expect.poll(async () => { const x = (await song(page)).tracks.at(-1)?.patch; return x?.type === 'pads' ? x.pads.length : 0; }).toBe(1);
  expect((await song(page)).patterns).toEqual([]);
});

test('a built-in kit in the sampler says that there is nothing to cut', async ({ page }) => {
  await openKit(page);
  await page.getByRole('tab', { name: 'Sampler' }).or(page.getByRole('button', { name: 'Sampler', exact: true })).first().click();
  await expect(page.getByText('plays a sound that is built in, so there is no recording to cut')).toBeVisible();
  await expect(page.getByText('Loading the sound…')).toHaveCount(0);
});

test('a block is copied, duplicated, made unique and opened', async ({ page }) => {
  await openKit(page);
  await step(page, 'Kick', 1).click();
  await drums(page).getByRole('button', { name: 'Place at playhead' }).click();
  const blocks = async () => { const s = await song(page); return s.blocks.map((b) => [b.start, s.patterns.find((x) => x.id === b.patternId)!.name]); }, block = page.locator('.arr-block');
  await expect(block).toHaveCount(1);
  await block.first().click();
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(blocks).toEqual([[0, 'Beat'], [1920, 'Beat']]);
  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('Delete');
  await expect.poll(blocks).toEqual([[0, 'Beat']]);
  // The playhead is in the first bar, so what was there gives way.
  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(async () => (await song(page)).blocks.length).toBe(1);
  await block.first().click({ button: 'right' });
  await expect(item(page, /Make unique/)).toHaveAttribute('aria-disabled', 'true');
  await item(page, 'Duplicate').click();
  await expect.poll(blocks).toEqual([[0, 'Beat'], [1920, 'Beat']]);
  await block.nth(1).click({ button: 'right' });
  await item(page, /Make unique/).click();
  await expect.poll(blocks).toEqual([[0, 'Beat'], [1920, 'Beat 2']]);
  // The editor has gone on to the new pattern, and only that one changes.
  await step(page, 'Snare', 5).click();
  await expect.poll(async () => (await song(page)).patterns.map((x) => x.lanes.length)).toEqual([1, 2]);
  await block.first().dblclick();
  await expect(drums(page).getByLabel('Pattern', { exact: true }).locator('option:checked')).toHaveText('Beat');
  await expect(step(page, 'Snare', 5)).toHaveAttribute('aria-pressed', 'false');
});

const steps = async (page: Page) => (await song(page)).patterns[0]?.lanes.map((l) => [l.note, ...l.steps]);
test('a step gets a roll, timing, pitch and pan, and goes back to the pad', async ({ page }) => {
  await openKit(page);
  await step(page, 'Snare', 5).click();
  await step(page, 'Snare', 5).click({ button: 'right' });
  await item(page, /^Roll/).click();
  await item(page, '4 strikes').click();
  await expect(step(page, 'Snare', 5)).toHaveAccessibleName('Snare, step 5, velocity 96, roll of 4');
  await step(page, 'Snare', 5).click({ button: 'right' });
  await item(page, /^Roll/).click();
  await item(page, 'Getting louder').click();
  const values = drums(page).getByLabel('Values shown');
  const press = async (kind: string, name: string, ...keys: string[]) => { await values.selectOption(kind); const s = drums(page).getByRole('slider', { name: `${name} of Snare, step 5` }); await s.focus(); for (const k of keys) await page.keyboard.press(k); };
  await press('shift', 'Timing', 'PageDown', 'PageDown', 'ArrowUp');
  await press('pitch', 'Pitch', 'PageUp', 'ArrowDown');
  await press('pan', 'Pan', 'PageDown');
  await expect.poll(() => steps(page)).toEqual([[38, { at: 4, vel: 96, prob: 1, roll: 4, ramp: 1, shift: -7, pitch: 3, pan: -0.2 }]]);
  await expect(step(page, 'Snare', 5)).toHaveAccessibleName(/roll of 4, getting louder, \d+ ms early, 3 st up, 20% left$/);

  // By pointer: from the middle up is later. The whole stroke is one step of undo.
  await values.selectOption('shift');
  const bar = (await drums(page).getByRole('slider', { name: 'Timing of Snare, step 5' }).boundingBox())!;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2); await page.mouse.down(); await page.mouse.move(bar.x + bar.width / 2, bar.y + 3, { steps: 5 }); await page.mouse.up();
  await expect.poll(async () => ((await steps(page))[0][1] as { shift: number }).shift).toBeGreaterThan(50);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => ((await steps(page))[0][1] as { shift: number }).shift).toBe(-7);

  await step(page, 'Snare', 5).click({ button: 'right' });
  await item(page, 'Same as the pad').click();
  await expect.poll(() => steps(page)).toEqual([[38, { at: 4, vel: 96, prob: 1 }]]);
});

test('steps become triplets, and a lane keeps out of the swing', async ({ page }) => {
  await openKit(page);
  await step(page, 'Kick', 5).click();
  await drums(page).getByRole('button', { name: 'Closed hat menu' }).click();
  await item(page, 'Every other step').click();
  await drums(page).getByRole('button', { name: 'Closed hat menu' }).click();
  await item(page, /^Swing/).click();
  await item(page, 'Straight').click();
  await expect.poll(async () => (await song(page)).patterns[0].lanes.map((l) => l.swing)).toEqual([undefined, 0]);
  await drums(page).getByLabel('Length of a step').selectOption('1/8 triplets');
  await expect(step(page, 'Kick', 4)).toHaveAttribute('aria-pressed', 'true');
  await expect(step(page, 'Kick', 13)).toHaveCount(0);
  await expect.poll(async () => { const x = (await song(page)).patterns[0]; return [x.steps, x.grid]; }).toEqual([12, 160]);
  await expect(drums(page).getByLabel('Pattern swing')).toHaveCount(0);
  await drums(page).getByRole('button', { name: 'Place at playhead' }).click();
  await expect.poll(async () => (await song(page)).blocks[0]?.length).toBe(1920);
});

test('listening to a pattern leaves the loop as it was', async ({ page }) => {
  await openKit(page);
  await step(page, 'Kick', 1).click();
  const loop = async () => (await song(page)).playback.loop, region = page.locator('.arr-loop');
  await page.getByRole('button', { name: 'Loop', exact: true }).click();
  await expect.poll(loop).toBe(false);
  await drums(page).getByRole('button', { name: 'Loop it' }).click();
  await expect(drums(page).locator('.ds-now')).toBeVisible({ timeout: 15_000 });
  await expect(region).toHaveCount(1);
  // The button shows the song as it is. The saved copy follows a moment later.
  expect(await page.getByRole('button', { name: 'Loop', exact: true }).getAttribute('aria-pressed')).toBe('true');
  await expect.poll(loop).toBe(true);
  await expect(region).toHaveCount(1);
  await page.keyboard.press('Space');
  await expect.poll(loop).toBe(false);
  await expect(region).toHaveCount(0);
  // Undo takes back the placing, not the loop.
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await song(page)).blocks.length).toBe(0);
});

test('a pad on the screen that is held repeats into the pattern', async ({ page }) => {
  await openKit(page);
  await drums(page).getByLabel('Note repeat').selectOption('Twice a step');
  await drums(page).getByRole('button', { name: 'Record' }).click();
  await expect(drums(page).locator('.ds-now')).toBeVisible({ timeout: 15_000 });
  const pad = drums(page).getByRole('button', { name: 'Snare, play and choose', exact: true }), r = (await pad.boundingBox())!;
  await page.mouse.move(r.x + 20, r.y + 10); await page.mouse.down();
  await page.waitForTimeout(1100);
  await page.mouse.up();
  await page.waitForTimeout(400);
  const got = async () => (await song(page)).patterns[0]?.lanes[0];
  await expect.poll(async () => (await got())?.note).toBe(38);
  const all = (await got()).steps;
  expect(all.length).toBeGreaterThan(5);
  expect(all.length).toBeLessThan(13);
  expect(all.every((s) => s.roll === 2 && s.vel === 96)).toBe(true);
  // Let go, nothing more is written.
  await page.waitForTimeout(700);
  expect((await got()).steps.length).toBe(all.length);
  // A single press writes a single hit.
  await drums(page).getByLabel('Note repeat').selectOption('Off');
  await drums(page).getByRole('button', { name: 'Kick, play and choose', exact: true }).click();
  await expect.poll(async () => (await song(page)).patterns[0].lanes.map((l) => [l.note, l.steps.length > 1])).toEqual([[36, false], [38, true]]);
  await page.keyboard.press('Space');
});

for (const theme of ['light', 'dark'] as const) test(`the step values are accessible in the ${theme} theme`, async ({ page }, info) => {
  await openKit(page, theme);
  await step(page, 'Snare', 5).click();
  await step(page, 'Snare', 5).click({ button: 'right' });
  await item(page, /^Roll/).click(); await item(page, '3 strikes').click();
  await drums(page).getByLabel('Values shown').selectOption('pitch');
  await drums(page).getByRole('slider', { name: 'Pitch of Snare, step 5' }).focus(); await page.keyboard.press('PageUp');
  await page.screenshot({ path: info.outputPath(`steps-${theme}.png`) });
  expect(await axe(page, ['.browser-tabs'])).toEqual([]);
  expect(await weakControls(page, '.ds-grid')).toEqual([]);
});

test('a section has a beat of its own, in its own metre', async ({ page }) => {
  await openStudio(page, { editor: 'drums', inspectorOpen: true });
  const cells = page.locator('.steps-grid'), cell = (voice: string, n: number) => cells.getByRole('button', { name: `${voice}, step ${n}`, exact: true });
  await page.getByLabel('Metre of this section', { exact: true }).selectOption('6/8');
  await expect(page.getByText(/There, the first 12 steps are played/)).toBeVisible();
  await page.getByRole('button', { name: 'Only Verse' }).click();
  await expect(cell('Kick', 12)).toHaveCount(1);
  await expect(cell('Kick', 13)).toHaveCount(0);
  const rock = (await song(page)).playback.drums;
  await page.getByLabel('Beat', { exact: true }).selectOption({ label: 'Plain 6/8' });
  await expect(cell('Kick', 1)).toHaveAttribute('aria-pressed', 'true');
  await expect(cell('Snare', 7)).toHaveAttribute('aria-pressed', 'true');
  await cell('Snare', 12).click();
  await expect.poll(async () => (await song(page)).sections[0].drums?.snare.flatMap((x, i) => (x ? [i] : []))).toEqual([6, 11]);
  await expect(page.getByLabel('Beat', { exact: true })).toHaveValue('custom');
  // The beat of the song is as it was.
  expect((await song(page)).playback.drums).toEqual(rock);
  await page.getByRole('button', { name: 'Song beat' }).click();
  await expect.poll(async () => (await song(page)).sections[0].drums).toBeUndefined();
  await expect(cell('Kick', 13)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await song(page)).sections[0].drums?.snare.length).toBe(12);
  expect(await axe(page)).toEqual([]);
});

test('patterns are as long as a bar of the open section', async ({ page }) => {
  await openKit(page);
  await page.getByLabel('Metre of this section', { exact: true }).selectOption('7/8');
  await expect(step(page, 'Kick', 14)).toHaveCount(1);
  await expect(step(page, 'Kick', 15)).toHaveCount(0);
  await drums(page).getByRole('button', { name: 'Kick menu', exact: true }).click();
  await item(page, 'Every beat').click();
  await expect.poll(async () => { const x = (await song(page)).patterns[0]; return x && [x.steps, x.lanes[0].steps.map((s) => s.at)]; }).toEqual([14, [0, 4, 8]]);
  await drums(page).getByRole('button', { name: '2 bars', exact: true }).click();
  await expect.poll(async () => (await song(page)).patterns[0].steps).toBe(28);
});

test('what repeats is heard once, evenly, while it is written', async ({ page }) => {
  // Every start of a sound is noted with the buffer that it plays.
  await page.addInitScript(() => {
    const w = window as unknown as { heard: { when: number; buffer: AudioBuffer | null }[] }, start = AudioBufferSourceNode.prototype.start;
    w.heard = [];
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, when = 0, ...rest: number[]) { w.heard.push({ when, buffer: this.buffer }); return start.call(this, when, ...rest); };
  });
  await openKit(page);
  const pad = drums(page).getByRole('button', { name: 'Snare, play and choose', exact: true });
  // Struck on its own first, to know the buffers of the snare from those of the band.
  await page.evaluate(() => { (window as unknown as { heard: unknown[] }).heard.length = 0; });
  await pad.click();
  await page.waitForTimeout(600);
  const own = await page.evaluate(() => { const w = window as unknown as { heard: { buffer: AudioBuffer | null }[]; own: Set<unknown> }; w.own = new Set(w.heard.map((x) => x.buffer)); return w.own.size; });
  expect(own).toBeGreaterThan(0);
  await drums(page).getByLabel('Note repeat').selectOption('Twice a step');
  await drums(page).getByRole('button', { name: 'Record' }).click();
  await expect(drums(page).locator('.ds-now')).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => { (window as unknown as { heard: unknown[] }).heard.length = 0; });
  const r = (await pad.boundingBox())!;
  await page.mouse.move(r.x + 20, r.y + 10); await page.mouse.down(); await page.waitForTimeout(1200); await page.mouse.up();
  await page.waitForTimeout(250);
  const { times, most } = await page.evaluate(() => {
    const w = window as unknown as { heard: { when: number; buffer: AudioBuffer | null }[]; own: Set<unknown> }, count = new Map<number, number>();
    for (const x of w.heard) if (w.own.has(x.buffer)) { const t = Math.round(x.when * 1000) / 1000; count.set(t, (count.get(t) ?? 0) + 1); }
    return { times: [...count.keys()].sort((a, b) => a - b), most: Math.max(...count.values()) };
  });
  // At 104 BPM, half a sixteenth is 72.1 ms. The song's own swing is off.
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  expect(times.length).toBeGreaterThan(12);
  expect(most).toBeLessThanOrEqual(own);
  for (const g of gaps.slice(1)) expect(Math.abs(g - 60 / 104 / 8)).toBeLessThan(0.003);
  await page.keyboard.press('Space');
});

test('two fingers hold two pads on a phone, and nothing scrolls or opens', async ({ browser, baseURL }) => {
  const { defaultBrowserType: _type, ...pixel } = devices['Pixel 7'], context = await browser.newContext({ ...pixel, baseURL }), page = await context.newPage();
  await openStudio(page, { editor: 'sampler', pane: 'editor' });
  await page.getByLabel('Choose a file: audio file').setInputFiles({ name: 'Break.wav', mimeType: 'audio/wav', buffer: hitsWav(2, [0, 0.5, 1, 1.5]) });
  await page.getByRole('button', { name: 'Cut into pads' }).click();
  await page.getByRole('tab', { name: 'Drums' }).or(page.getByRole('button', { name: 'Drums', exact: true })).first().click();
  await drums(page).getByRole('button', { name: 'New pattern' }).click();
  await drums(page).getByLabel('Note repeat').selectOption('Every step');
  await drums(page).getByRole('button', { name: 'Record' }).click();
  await expect(drums(page).locator('.ds-now')).toBeVisible({ timeout: 15_000 });
  const names = drums(page).locator('.ds-lane-name');
  await names.nth(1).scrollIntoViewIfNeeded();
  const [a, b] = [(await names.nth(0).boundingBox())!, (await names.nth(1).boundingBox())!], at = (q: typeof a, id: number, dy = 0) => ({ x: q.x + 30, y: q.y + 12 + dy, id });
  const cdp = await context.newCDPSession(page), touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: ReturnType<typeof at>[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', [at(a, 1)]);
  await touch('touchStart', [at(a, 1), at(b, 2)]);
  await page.waitForTimeout(500);
  await touch('touchMove', [at(a, 1, 8), at(b, 2, 8)]);
  await page.waitForTimeout(900);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await touch('touchEnd', []);
  await page.waitForTimeout(500);
  const lanes = async () => (await song(page)).patterns.at(-1)!.lanes.map((l) => l.steps.length);
  await expect.poll(async () => (await lanes()).length).toBe(2);
  const n = await lanes();
  expect(Math.min(...n)).toBeGreaterThan(5);
  await page.waitForTimeout(700);
  expect(await lanes()).toEqual(n);
  await context.close();
});
