import { expect, test, type Page } from '@playwright/test';
import type { Zone } from '../../src/state/daw';
import { makeSf2, sine, type FontSpec } from '../soundfont';
import { storedSong } from './song';
import { axe, openStudio, weakControls } from './studio';

const RATE = 44100;
const tone = (name: string, hz: number, pitch: number) => ({ name, rate: RATE, data: sine(hz, RATE, 8820, 0.8), loop: [4410, 8310] as [number, number], pitch });
const FONT: FontSpec = {
  name: 'Two tones', rights: 'Made for a test',
  samples: [tone('Low', 220.5, 57), tone('High', 882, 81)],
  instruments: [[{ gens: [[43, [0, 65]], [54, 1]], use: 0 }, { gens: [[43, [66, 127]], [54, 1]], use: 1 }], [{ use: 1 }]],
  presets: [{ name: 'Split keys', program: 0, parts: [{ use: 0 }] }, { name: 'High only', program: 4, parts: [{ use: 1 }] }],
};
const fontFile = (spec: FontSpec = FONT) => ({ name: 'two.sf2', mimeType: 'application/octet-stream', buffer: Buffer.from(makeSf2(spec)) });
/** A recording of one note. */
function wav(name: string, hz: number) {
  const data = sine(hz, RATE, RATE, 0.6), b = Buffer.alloc(44 + data.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + data.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(data.length * 2, 40);
  data.forEach((v, i) => b.writeInt16LE(Math.round(v * 32000), 44 + i * 2));
  return { name, mimeType: 'audio/wav', buffer: b };
}
interface Song { tracks: { name: string; patch: { type: string; name: string; zones: Zone[]; params: Record<string, number> } | null }[] }
const patches = async (page: Page) => (await Promise.race([storedSong<Song>(page).catch(() => null), page.waitForTimeout(1000).then(() => null)]))?.tracks.flatMap((t) => (t.patch?.type === 'zones' ? [t.patch] : [])) ?? [];
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const editor = (page: Page) => page.getByRole('region', { name: 'Instrument editor' });

async function openInstruments(page: Page, theme?: 'light' | 'dark') {
  await openStudio(page, { editor: 'sampler' }, theme);
  await page.keyboard.press('b');
  await page.getByRole('tab', { name: 'Instruments' }).click();
  await expect(page.getByRole('button', { name: 'SoundFont…' })).toBeVisible();
}

test('a preset of a SoundFont is chosen, imported, and still there after a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openInstruments(page);
  await page.getByLabel('SoundFont file').setInputFiles(fontFile());
  const dialog = page.getByRole('dialog', { name: 'Import from a SoundFont' });
  await expect(dialog.getByText('Made for a test')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add to song' })).toBeDisabled();
  await dialog.getByRole('button', { name: /Split keys/ }).click();
  await expect(dialog.getByText(/^2 parts, C-1 to G9\. Keeps under 0\.1 MB on this device/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Hear it' }).click();
  await expect(dialog.getByRole('button', { name: 'Hear it' })).toBeEnabled();
  await shot(page, 'font-dialog');
  await dialog.getByRole('button', { name: 'Add to song' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(editor(page)).toBeVisible();
  await expect.poll(async () => (await patches(page)).map((p) => [p.name, p.zones.map((z) => [z.low, z.high, z.root])])).toEqual([['Split keys', [[0, 65, 57], [66, 127, 81]]]]);
  await page.reload();
  await page.getByRole('region', { name: 'Arrangement' }).getByRole('button', { name: /^Split keys/ }).first().click();
  await expect(editor(page).getByRole('button', { name: 'Low, C-1 to F4' })).toBeVisible();
  await expect(editor(page).getByRole('alert')).toHaveCount(0);
  await expect(editor(page).getByRole('slider', { name: 'Loop start' })).toBeVisible();
  // It can be chosen again for another song, and its sounds have a folder. The list is still open, as it was left.
  await page.getByRole('tab', { name: 'Instruments' }).click();
  await page.getByLabel('Show', { exact: true }).selectOption({ label: 'Your presets (1)' });
  await expect(page.locator('.inst-name', { hasText: 'Split keys' })).toBeVisible();
  await page.getByRole('tab', { name: 'Sounds' }).click();
  await expect(page.locator('option', { hasText: 'Two tones' }).first()).toBeAttached();
  expect(errors).toEqual([]);
});

test('a file that is no SoundFont, or a damaged one, is refused in words', async ({ page }) => {
  await openInstruments(page);
  const input = page.getByLabel('SoundFont file'), dialog = page.getByRole('dialog', { name: 'Import from a SoundFont' });
  await input.setInputFiles({ name: 'song.sf2', mimeType: 'application/octet-stream', buffer: Buffer.from('not a font at all, only words') });
  await expect(dialog.getByRole('alert')).toHaveText(/This is not a SoundFont/);
  await dialog.getByRole('button', { name: 'Close' }).click();
  const cut = fontFile();
  await input.setInputFiles({ ...cut, buffer: cut.buffer.subarray(0, 9000) });
  await expect(dialog.getByRole('alert')).toHaveText(/damaged or incomplete/);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await input.setInputFiles(fontFile({ ...FONT, version: 3 }));
  await expect(dialog.getByRole('alert')).toHaveText(/compressed \(SF3\)/);
});

test('several files become one instrument, and its parts are edited by mouse, by keys and undone', async ({ page }) => {
  await openInstruments(page);
  await page.getByLabel('Sounds for an instrument').setInputFiles([wav('Old Horn C3.wav', 130.81), wav('Old Horn C4.wav', 261.63), wav('Old Horn C5.wav', 523.25)]);
  await expect(editor(page).getByRole('button', { name: 'Old Horn C4, G3 to F♯4' })).toBeVisible();
  const zones = async () => (await patches(page)).at(-1)?.zones.map((z) => [z.root, z.low, z.high]);
  const made = [[48, 0, 54], [60, 55, 66], [72, 67, 127]];
  await expect.poll(zones).toEqual(made);
  await editor(page).getByRole('button', { name: /^Old Horn C4,/ }).click();
  await expect(editor(page).getByRole('region', { name: 'Selected part' }).getByRole('heading')).toHaveText('Old Horn C4');

  // A drag over many keys is one step.
  const edge = editor(page).getByRole('slider', { name: 'Highest key' }), box = (await edge.boundingBox())!, map = (await editor(page).getByRole('group', { name: 'Parts' }).boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(map.x + (map.width * 80) / 128, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await zones())?.[1][2]).toBe(79);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(zones).toEqual(made);
  await editor(page).getByRole('slider', { name: 'Lowest key' }).press('ArrowRight');
  await expect.poll(async () => (await zones())?.[1][1]).toBe(56);

  await editor(page).getByRole('button', { name: 'Loop', exact: true }).click();
  await expect.poll(async () => { const z = (await patches(page)).at(-1)!.zones[1]; return z.loopEnd - z.loopStart; }).toBeGreaterThan(0.4);
  await editor(page).getByRole('button', { name: 'Remove part' }).click();
  await expect.poll(async () => (await zones())?.length).toBe(2);
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  await expect.poll(async () => (await zones())?.length).toBe(3);
  await editor(page).getByRole('button', { name: 'Instrument menu' }).click();
  await page.getByRole('menuitem', { name: /Spread parts/ }).click();
  await expect.poll(zones).toEqual(made);
});

test('a sound added to keys that were set by hand gets one key, and a missing sound is brought back from its file', async ({ page }) => {
  await openInstruments(page);
  await page.getByLabel('SoundFont file').setInputFiles(fontFile({ ...FONT, instruments: [[{ gens: [[43, [0, 90]], [44, [0, 80]]], use: 0 }, { gens: [[43, [0, 90]], [44, [81, 127]]], use: 1 }], [{ use: 1 }]] }));
  await page.getByRole('button', { name: /Split keys/ }).click();
  await page.getByRole('button', { name: 'Add to song' }).click();
  await expect(editor(page).getByText('Part 1 of 2')).toBeVisible();
  const zones = async () => (await patches(page)).at(-1)?.zones.map((z) => [z.root, z.low, z.high, z.soft, z.loud]);
  const file = wav('Bell C5.wav', 523.25);
  await editor(page).getByLabel('Add sounds: audio file').setInputFiles(file);
  await expect.poll(zones).toEqual([[57, 0, 90, 0, 80], [81, 0, 90, 81, 127], [72, 72, 72, 0, 127]]);
  await expect(editor(page).getByText('Part 3 of 3')).toBeVisible();
  await editor(page).getByRole('button', { name: 'Previous part' }).click();
  await expect(editor(page).getByRole('region', { name: 'Selected part' }).getByRole('heading')).toHaveText('High');

  // The file goes from this device, as when a song is opened on another one.
  const id = (await patches(page)).at(-1)!.zones[2].sound.slice(6);
  await page.evaluate((key) => new Promise<void>((done, fail) => {
    const open = indexedDB.open('stagewrite-audio');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => { const tx = open.result.transaction(['info', 'data', 'peaks'], 'readwrite'); for (const s of ['info', 'data', 'peaks']) tx.objectStore(s).delete(key); tx.oncomplete = () => { open.result.close(); done(); }; };
  }), id);
  await page.reload();
  await page.getByRole('region', { name: 'Arrangement' }).getByRole('button', { name: /^Split keys/ }).first().click();
  await expect(editor(page).getByText('1 sound of this instrument is not on this device', { exact: false })).toBeVisible();
  await editor(page).getByRole('button', { name: 'Next part' }).click();
  await editor(page).getByRole('button', { name: 'Next part' }).click();
  await editor(page).getByLabel('Choose a file: audio file').setInputFiles(file);
  await expect(editor(page).getByRole('alert')).toHaveCount(0);
  await expect(editor(page).getByRole('region', { name: 'Selected part' }).getByRole('heading')).toHaveText('Bell C5');
  await expect.poll(async () => (await zones())?.length).toBe(3);
});

test('a preset of 300 sounds is imported and played without a long wait', async ({ page }) => {
  test.setTimeout(120_000);
  const samples = Array.from({ length: 300 }, (_, i) => ({ ...tone(`S${i}`, 100 + i * 7, 60), data: sine(100 + i * 7, RATE, 3000, 0.5), loop: undefined }));
  const font = fontFile({ ...FONT, samples, instruments: [samples.map((_, i) => ({ gens: [[43, [i % 100, i % 100]], [44, [Math.floor(i / 100) * 42, Math.floor(i / 100) * 42 + 41]]], use: i }))], presets: [{ name: 'Many', parts: [{ use: 0 }] }] });
  await openInstruments(page);
  await page.getByLabel('SoundFont file').setInputFiles(font);
  await page.getByRole('button', { name: /^Many/ }).click();
  const from = Date.now();
  await page.getByRole('button', { name: 'Add to song' }).click();
  await expect(editor(page).getByText('Part 1 of 300')).toBeVisible({ timeout: 60_000 });
  const took = Date.now() - from;
  // Time from a key press to the next picture on screen, with every part drawn.
  const press = await page.evaluate(async () => {
    const key = document.querySelector<HTMLElement>('.sm-keys [data-pitch="60"]')!, times: number[] = [];
    for (let i = 0; i < 8; i++) { const t = performance.now(); key.click(); await new Promise((f) => requestAnimationFrame(() => setTimeout(f))); times.push(performance.now() - t); await new Promise((f) => setTimeout(f, 350)); }
    return Math.max(...times);
  });
  console.log(`300 sounds imported in ${took} ms, slowest key press ${press.toFixed(0)} ms`);
  expect(took).toBeLessThan(30_000); expect(press).toBeLessThan(200);
});

for (const theme of ['light', 'dark'] as const) test(`the import and the parts are accessible, ${theme}`, async ({ page }) => {
  await openInstruments(page, theme);
  await page.getByLabel('SoundFont file').setInputFiles(fontFile());
  await page.getByRole('button', { name: /Split keys/ }).click();
  await expect(page.getByText(/^2 parts/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Add to song' }).click();
  await expect(editor(page).getByRole('slider', { name: 'Loop start' })).toBeVisible();
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
  await shot(page, `zones-${theme}`);
  expect(await axe(page)).toEqual([]);
  expect(await weakControls(page)).toEqual([]);
});
