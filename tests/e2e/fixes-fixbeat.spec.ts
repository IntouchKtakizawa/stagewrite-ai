// Making a beat, chopping, the sidechain, the filter sweep and what an import of several files becomes.
import { expect, test, type Page } from '@playwright/test';
import type { Project } from '../../src/state/schema';
import { storedSong } from './song';
import { openStudio } from './studio';
import { bring, effect, file, sine, studio, wav } from './work';

const song = (page: Page) => storedSong<Project>(page);
/** Hits every quarter second at 120 BPM. */
const hits = (seconds: number, every = 0.25) => wav(seconds, (t) => 0.8 * Math.exp(-(t % every) * 40) * sine(110 + 60 * (Math.floor(t / every) % 4), t));
const importing = async (page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) => {
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles(files);
};

test('Chop mutes what it is cut from, names the new track after it, and an old Undo says why it does nothing', async ({ browser }) => {
  const { page, errors } = await studio(browser);
  await bring(page, [file('Break.wav', hits(4))]);
  await page.locator('.arr-clip').first().click();
  await page.getByRole('tab', { name: 'Audio', exact: true }).click();
  await page.getByRole('button', { name: 'Chop', exact: true }).click();
  await expect(page.getByText(/The recording it is cut from is muted/)).toBeVisible();
  await expect.poll(async () => (await song(page)).blocks.length).toBe(1);
  const s = await song(page);
  expect(s.tracks.at(-1)!.name).toBe('Break chops');
  expect(s.clips.map((c) => c.mute)).toEqual([true]);
  // Something else is changed, and then the message is used.
  await page.getByRole('button', { name: 'Mute Break chops' }).click();
  await page.locator('.toast', { hasText: 'Break chops' }).getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('The song has been changed since. Use Undo to step back.')).toBeVisible();
  expect((await song(page)).tracks.at(-1)!.name).toBe('Break chops');
  expect(errors).toEqual([]);
});

test('the beat of the band opens in the step editor with its steps, from its menu and from the drum editor', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'drums', pane: 'editor', level: 'studio' });
  const lit = page.locator('.ds').getByRole('button', { name: /, step \d+/, pressed: true });
  await page.getByRole('button', { name: 'Drums menu' }).click();
  await page.getByRole('menuitem', { name: /^Turn into a track/ }).click();
  await expect(page.locator('.ds')).toBeVisible();
  expect(await lit.count()).toBeGreaterThan(4);
  await expect(page.getByText(/the song does not play this beat/)).toHaveCount(0);
  await expect.poll(async () => (await song(page)).blocks.length).toBeGreaterThan(0);
  await page.keyboard.press('ControlOrMeta+z');
  await page.locator('.arr-head[aria-label="Drums"] .arr-head-name').click();
  await page.getByRole('button', { name: 'Open in the step editor' }).click();
  await expect(page.locator('.ds')).toBeVisible();
  expect(await lit.count()).toBeGreaterThan(4);
});

for (const word of ['sidechain', 'ducking', 'pump']) test(`"${word}" finds the compressor, which ducks under the kick at Studio`, async ({ browser }) => {
  const { page, errors } = await studio(browser);
  await page.getByRole('button', { name: 'Add an effect to Bass', exact: true }).click();
  await page.getByRole('combobox', { name: 'Search effects' }).or(page.getByRole('searchbox', { name: 'Search effects' })).last().fill(word);
  await page.keyboard.press('Enter');
  const panel = page.locator('.fx-panel');
  await expect(panel.getByRole('heading', { name: 'Compressor' })).toBeVisible();
  const source = panel.getByRole('combobox', { name: 'Sidechain: moved by' });
  await expect(source).toBeVisible();
  await expect(panel.getByText('Ignore above')).toHaveCount(0);
  await panel.getByRole('button', { name: /presets/i }).first().click();
  await page.getByRole('menuitem', { name: /^Duck under the kick/ }).click();
  await expect(source).toHaveValue('drums');
  await expect(panel.getByText('Ignore above').first()).toBeVisible();
  await expect.poll(async () => (await song(page)).strips.bass?.inserts[0]?.side).toBe('drums');
  expect((await song(page)).strips.bass.inserts[0].params).toMatchObject({ highcut: 90, ratio: 4 });
  // One step back takes all of it away.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(source).toHaveValue('');
  expect(errors).toEqual([]);
});

test('a filter sweep is one choice in the automation of a channel', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'arrange', level: 'studio' });
  await page.getByRole('button', { name: 'Show automation' }).click();
  const choice = page.getByLabel('Control to automate on Chords');
  await choice.selectOption({ label: 'Filter sweep (adds a Filter)' });
  await expect(choice.locator('option:checked')).toHaveText(/^Cutoff/);
  await expect(choice.locator('option', { hasText: 'Filter sweep' })).toHaveCount(0);
  await expect.poll(async () => (await song(page)).strips.chords?.inserts.map((i) => [i.type, i.params.cutoff])).toEqual([['filter', 20000]]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(choice.locator('option', { hasText: 'Filter sweep' })).toHaveCount(1);
});

test('several files become a song without a borrowed name, as long as they are', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'arrange' });
  await importing(page, [file('01 Kick 120bpm.wav', hits(8, 0.5)), file('02 Snare 120bpm.wav', hits(5, 1))]);
  await page.getByRole('button', { name: 'Import 2 files' }).click();
  await expect(page.getByText('Imported 2 files')).toBeVisible();
  await expect.poll(async () => (await song(page)).tracks.length).toBe(2);
  const s = await song(page);
  expect([s.name, s.bpm, s.sections.map((x) => x.bars)]).toEqual(['Untitled song', 120, [4]]);
});

test('a recording with a tempo of its own can be fitted while it is imported into this song', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'arrange' });
  await importing(page, [file('Loop 93.5bpm.wav', hits(4))]);
  await page.getByRole('button', { name: 'This song', exact: true }).click();
  await expect(page.getByText(/The names say 93\.5 BPM/)).toBeVisible();
  await page.getByRole('switch', { name: /^Fit to/ }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);
  const s = await song(page);
  expect(s.clips[0].stretch).toBeCloseTo(93.5 / s.bpm, 4);
});

test('a reverb on a bus that others send to returns only the reverb', async ({ browser }) => {
  const { page } = await studio(browser);
  await effect(page, 'Chords', 'Reverb');
  await expect.poll(async () => (await song(page)).strips.chords?.inserts[0]?.params.mix).toBe(22);
  await page.getByRole('button', { name: 'Add a send to Chords' }).or(page.getByRole('button', { name: /Chords.*send|send.*Chords/i })).first().click();
  await page.getByRole('menuitem', { name: 'Empty bus' }).click();
  await expect.poll(async () => (await song(page)).buses.length).toBe(1);
  const bus = (await song(page)).buses[0];
  await effect(page, bus.name, 'Reverb');
  await expect.poll(async () => (await song(page)).strips[bus.id]?.inserts[0]?.params.mix).toBe(100);
  await page.getByRole('button', { name: 'Add a send to Bass' }).click();
  await page.getByRole('menuitem', { name: 'New reverb' }).click();
  await expect.poll(async () => { const now = await song(page); return now.strips[now.buses[1]?.id]?.inserts[0]?.params.mix; }).toBe(100);
});

test('mastering says how far a mix is over, and still leads to the target when the limiter can do no more', async ({ page }) => {
  test.setTimeout(150_000);
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const loud = wav(8, (t) => 0.95 * sine(440, t));
  await importing(page, ['a', 'b', 'c', 'd'].map((n) => file(`${n} 120bpm.wav`, loud)));
  await page.getByRole('button', { name: 'Import 4 files' }).click();
  await expect(page.getByText('Imported 4 files')).toBeVisible();
  await page.locator('.mix-bar').getByText('Mastering').click();
  const view = page.locator('.mastering'), again = view.getByRole('button', { name: 'Measure again' });
  const measure = async () => { await view.getByRole('button', { name: /^Measure (again|the song)$/ }).click(); await expect(again).toBeVisible({ timeout: 60_000 }); await expect(view.getByText(/has changed since/)).toHaveCount(0); };
  await measure();
  await expect(view.getByText(/dB above full level\. A 16- or 24-bit file cannot hold that/)).toBeVisible();
  await expect(view.getByText(/is close to full level/)).toHaveCount(0);
  await view.getByRole('button', { name: 'Use this chain' }).click();
  await measure();
  const limiter = view.getByRole('button', { name: /^Lower the limiter by/ }), fader = view.getByRole('button', { name: /^Turn the master fader down by .* towards −14 LUFS$/ });
  if (await limiter.isVisible()) { await limiter.click(); await measure(); }
  await fader.click();
  await measure();
  const now = (await view.getByRole('row', { name: /^Loudness/ }).getByRole('cell').allTextContents()).at(-1)!;
  expect(Math.abs(Number(now.replace('−', '-')) + 14)).toBeLessThan(0.3);
  await expect(fader).toHaveCount(0);
});

test('ducking follows a drum track when the beat of the band is off', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'drums', pane: 'editor', level: 'studio' });
  await page.getByRole('switch', { name: 'Drums', exact: true }).click();
  await page.keyboard.press('b');
  await page.getByRole('tab', { name: 'Instruments' }).click();
  await page.locator('.inst').getByRole('button', { name: 'Dry studio kit', exact: true }).click();
  await page.locator('.inst').getByRole('button', { name: 'New track' }).click();
  await expect.poll(async () => (await song(page)).tracks.some((t) => t.patch?.type === 'pads')).toBe(true);
  const kit = (await song(page)).tracks.find((t) => t.patch?.type === 'pads')!.id;
  await page.getByRole('tab', { name: 'Mixer', exact: true }).click();
  await effect(page, 'Bass', 'Compressor');
  await page.locator('.fx-panel').getByRole('button', { name: /presets/i }).first().click();
  await page.getByRole('menuitem', { name: /^Duck under the kick/ }).click();
  await expect.poll(async () => (await song(page)).strips.bass?.inserts[0]?.side).toBe(kit);
});

test('a recording without a key says so once it has been listened to', async ({ browser }) => {
  const { page } = await studio(browser);
  let seed = 7;
  await bring(page, [file('Noise.wav', wav(6, (t) => { seed = (seed * 16807) % 2147483647; return 0.7 * Math.exp(-(t % 0.5) * 30) * (seed / 1073741823.5 - 1); }))]);
  await page.locator('.arr-clip').first().click();
  await page.getByRole('tab', { name: 'Audio', exact: true }).click();
  await expect(page.locator('.sm-facts')).not.toContainText('key');
  await page.getByRole('button', { name: 'Detect tempo and key' }).click();
  await expect(page.locator('.sm-facts')).toContainText('No clear key', { timeout: 20_000 });
});
