// The export dialog: kinds of files, levels, sections, stems, and one step to a small file.
import { readFile } from 'node:fs/promises';
import AxeBuilder from 'axe-core';
import { expect, test, type Page } from '@playwright/test';
import { returning } from './studio';

const note = (pitch: number, start: number) => ({ pitch, start, dur: 400, vel: 100 });
const song = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 3, id: 'export-song', name: 'Harbour', bpm: 120, timeSig: { num: 4, den: 4 },
  tracks: [{ id: 'a', name: 'Keys', instrument: 'piano', volume: 0.8 }, { id: 'b', name: 'Low', instrument: 'bass', volume: 0.8 }],
  sections: ['Verse', 'Chorus'].map((name, i) => ({ id: name, name, chords: [], repeat: 1, bars: 1, notes: { a: [note(60 + i * 5, 0), note(64 + i * 5, 960)], b: [note(36 + i * 5, 0)] } })),
  playback: { drumsOn: false, humanize: false, loop: false }, ...over,
});

async function open(page: Page, over?: Record<string, unknown>) {
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await returning(page);
  await page.goto('/');
  await expect(page.locator('main')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles({ name: 'song.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(song(over))) });
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+e');
}
const choose = (page: Page, group: string, name: string) => page.getByRole('group', { name: group }).getByRole('button', { name, exact: true }).click();
async function download(page: Page, button = 'Export') {
  const waiting = page.waitForEvent('download', { timeout: 60_000 });
  await page.getByRole('button', { name: button, exact: true }).click();
  const file = await waiting;
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) };
}
/** How the browser hears a file. */
const hear = (page: Page, data: Buffer) => page.evaluate(async (b64) => {
  const a = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer);
  return { seconds: a.duration, peak: a.getChannelData(0).reduce((m, x) => Math.max(m, Math.abs(x)), 0) };
}, data.toString('base64'));

test('one press makes a small file of the whole song', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Artist' }).fill('Zoë');
  const { name, data } = await download(page, 'Share song');
  expect(name).toBe('harbour.m4a');
  expect(data.length).toBeLessThan(250_000);
  expect(data.toString('utf8')).toContain('Zoë');
  const heard = await hear(page, data);
  // Four seconds of music. Of the two in which it could ring out, only what is heard is kept.
  expect(heard.seconds).toBeGreaterThanOrEqual(4);
  expect(heard.seconds).toBeLessThan(5);
  expect(heard.peak).toBeGreaterThan(0.02);
  await expect(page.getByText('Song downloaded')).toBeVisible();
  // The name is remembered for the next song.
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.getByRole('textbox', { name: 'Artist' })).toHaveValue('Zoë');
});

test('FLAC holds whole numbers only, and is named and tagged', async ({ page }) => {
  await open(page);
  await choose(page, 'Bit depth', '32-bit float');
  await choose(page, 'File type', 'FLAC');
  await expect(page.getByRole('button', { name: '32-bit float' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Bit depth' }).getByRole('button', { name: '24-bit' })).toHaveAttribute('aria-pressed', 'true');
  const { name, data } = await download(page);
  expect(name).toBe('harbour.flac');
  expect(data.toString('latin1', 0, 4)).toBe('fLaC');
  expect(data.toString('utf8', 0, 400)).toContain('TITLE=Harbour');
  expect((await hear(page, data)).seconds).toBeCloseTo(6, 3);
});

test('MP3 comes in four rates, is named and tagged, and lasts as long as the song', async ({ page }) => {
  await open(page);
  await choose(page, 'File type', 'MP3');
  await expect(page.getByRole('button', { name: '24-bit' })).toHaveCount(0);
  const sizes: number[] = [];
  for (const rate of ['128', '320']) {
    await page.getByRole('button', { name: new RegExp(`^${rate}`) }).click();
    const { name, data } = await download(page);
    expect(name).toBe('harbour.mp3');
    expect(data.toString('latin1', 0, 3)).toBe('ID3');
    expect(data.toString('latin1', 0, 400)).toContain('Harbour');
    expect((await hear(page, data)).seconds).toBeCloseTo(6, 2);
    sizes.push(data.length);
  }
  expect(sizes[1] / sizes[0]).toBeGreaterThan(2.3);
});

test('the loudness is measured, and says when the target is out of reach', async ({ page }) => {
  await open(page, { sections: ['Verse', 'Chorus'].map((name) => ({ id: name, name, chords: [], repeat: 1, bars: 1, notes: { a: [], b: [{ ...note(60, 0), dur: 60 }] } })), master: { volume: 1, style: 'clean' } });
  await page.getByRole('button', { name: 'Measure it' }).click();
  const fact = page.locator('.io-fact', { hasText: 'Loudness' });
  await expect(fact).toContainText(/−\d+\.\d LUFS, true peak −\d+\.\d dB/, { timeout: 30_000 });
  await choose(page, 'Level', 'Loudness');
  await page.getByRole('combobox', { name: 'Target' }).selectOption({ label: '−23 LUFS, European broadcast' });
  await expect(fact).toContainText('The file: −23.0 LUFS');
  // A few plucked notes have peaks far above their loudness.
  await page.getByRole('combobox', { name: 'Target' }).selectOption({ label: '−14 LUFS, most streaming services' });
  const short = page.getByText(/LU short of the target/);
  await expect(short).toContainText('Mastering');
  await page.getByRole('combobox', { name: 'Target' }).selectOption({ label: '−23 LUFS, European broadcast' });
  await expect(short).toHaveCount(0);
  await download(page);
  await expect(page.getByText(/Audio downloaded\. Loudness −23\.0 LUFS/)).toBeVisible();
});

test('a file for each section, or only for the ones that are ticked', async ({ page }) => {
  await open(page);
  await choose(page, 'Part', 'Each section');
  await expect(page.getByRole('group', { name: 'Sections' }).getByRole('checkbox')).toHaveCount(2);
  const all = await download(page);
  expect(all.name).toBe('harbour-sections.zip');
  expect(all.data.toString('latin1')).toMatch(/01 Harbour - Verse\.wav[^]*02 Harbour - Chorus\.wav/);
  await page.keyboard.press('ControlOrMeta+e');
  await choose(page, 'Part', 'Each section');
  await page.getByRole('checkbox', { name: /Chorus/ }).uncheck();
  await page.getByRole('checkbox', { name: /Verse/ }).uncheck();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: /Verse/ }).check();
  const one = await download(page);
  expect(one.name).toBe('harbour.wav');
  expect((await hear(page, one.data)).seconds).toBeCloseTo(2, 3);
});

test('stems as FLAC, without one part, with the mix and the notes', async ({ page }) => {
  await open(page);
  await page.getByRole('radio', { name: /Stems/ }).check();
  await choose(page, 'File type', 'FLAC');
  await page.getByText('All 2 parts').click();
  await page.getByRole('group', { name: 'Parts' }).getByRole('checkbox', { name: /Low/ }).uncheck();
  await expect(page.getByText('Some parts are left out')).toBeVisible();
  await page.getByRole('switch', { name: 'Add the mix and a MIDI file' }).click();
  const text = (await download(page)).data.toString('latin1');
  expect(text).toMatch(/01 Harbour - Keys\.flac[^]*Harbour - Mix\.flac[^]*Harbour - Notes\.mid/);
  expect(text).not.toContain('Low.flac');
});

test('without an encoder in the browser it says so and shares a FLAC', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { AudioEncoder?: unknown }).AudioEncoder; });
  await open(page);
  await expect(page.getByText('This browser cannot make small files')).toBeVisible();
  await expect(page.getByRole('group', { name: 'File type' }).getByRole('button')).toHaveText(['WAV', 'FLAC', 'MP3']);
  expect((await download(page, 'Share song')).name).toBe('harbour.flac');
});

test('a mix above full level is a question that fits the kind of file, and cancelling spoils nothing', async ({ page }) => {
  // All of them play the same, so that their waves add up.
  const loud = Array.from({ length: 12 }, (_, i) => ({ id: `l${i}`, name: `L${i}`, instrument: 'organ', volume: 1 }));
  await open(page, { schemaVersion: 4, tracks: loud, master: { style: 'clean', volume: 1 }, sections: [{ id: 's', name: 'A', chords: [], repeat: 1, bars: 1, notes: Object.fromEntries(loud.map((t) => [t.id, [{ ...note(48, 0), vel: 127 }, { ...note(60, 0), vel: 127 }]])) }] });
  await choose(page, 'File type', 'FLAC');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('A 24-bit file cannot hold that', { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Use 32-bit float' })).toHaveCount(0);
  await page.locator('.dialog-foot').getByRole('button', { name: 'Cancel' }).click();
  // Sharing never asks: it turns down by itself.
  const { data } = await download(page, 'Share song');
  await expect(page.getByText(/Song downloaded, turned down \d+\.\d dB/)).toBeVisible();
  const { peak } = await hear(page, data);
  expect(peak).toBeGreaterThan(0.7);
  expect(peak).toBeLessThan(1);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 800 } });
  test('the song goes to the share sheet, and a loop fits beside the other parts', async ({ page }) => {
    await page.addInitScript(() => {
      Object.assign(navigator, { canShare: () => true, share: ({ files: [f] }: { files: File[] }) => { Object.assign(window, { shared: { name: f.name, type: f.type, size: f.size } }); return Promise.resolve(); } });
    });
    await open(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Alt+l');
    await page.keyboard.press('ControlOrMeta+e');
    await expect(page.getByRole('group', { name: 'Part', exact: true }).getByRole('button')).toHaveText(['Whole song', 'Loop region', 'Bars', 'Each section']);
    expect(await page.locator('dialog[open]').evaluate((d) => [...d.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > 376).map((e) => e.className || e.tagName))).toEqual([]);
    for (const b of await page.locator('dialog[open]').getByRole('button').all()) expect((await b.boundingBox())!.height, await b.innerText()).toBeGreaterThan(39.9);
    await page.getByRole('button', { name: 'Share song' }).click();
    await expect(page.getByText(/Your audio is ready/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Save or share' }).click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { shared: unknown }).shared)).toMatchObject({ name: 'harbour.m4a', type: 'audio/mp4' });
  });
});

test('the dialog has names for everything and fits a phone', async ({ page }) => {
  await open(page);
  await choose(page, 'Part', 'Each section');
  await choose(page, 'Level', 'Loudness');
  const problems = async () => { await page.evaluate(AxeBuilder.source); return page.evaluate(async () => (await (window as unknown as { axe: typeof AxeBuilder }).axe.run('dialog[open]')).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`)); };
  expect(await problems()).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('desktop.png') });
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.locator('dialog[open]').evaluate((d) => [...d.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > 376).map((e) => e.className || e.tagName))).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('phone.png') });
});

/** Levels of some pitches in a WAV file, in decibels. */
const pitches = (page: Page, data: Buffer, list: number[]) => page.evaluate(async ([b64, hz]) => {
  const a = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer), x = a.getChannelData(0), n = Math.round(0.8 * 48000);
  return hz.map((f) => {
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n); re += x[i] * w * Math.cos((2 * Math.PI * f * i) / 48000); im += x[i] * w * Math.sin((2 * Math.PI * f * i) / 48000); }
    return 20 * Math.log10(Math.max(1e-9, (4 * Math.hypot(re, im)) / n));
  });
}, [data.toString('base64'), list] as const);
const mixes = (page: Page) => page.getByRole('group', { name: 'Mix', exact: true });
const again = async (page: Page) => { await page.keyboard.press('ControlOrMeta+e'); await expect(page.locator('dialog[open]')).toHaveCount(1); };

test('instrumental and vocals follow what the user ticks, which is remembered', async ({ page }) => {
  await open(page, { schemaVersion: 4, master: { style: 'clean', volume: 1 }, sections: [{ id: 'x', name: 'Verse', chords: [], repeat: 1, bars: 1, notes: { a: [note(66, 0)], b: [note(36, 0)] } }] });
  // Nothing in this song is a voice, and it says so.
  await expect(mixes(page).getByRole('button', { name: 'Instrumental' })).toBeDisabled();
  await expect(mixes(page).getByRole('button', { name: 'Vocals only' })).toBeDisabled();
  await expect(page.getByText('No track of this song counts as a voice.')).toBeVisible();
  // Measured first, so that a mix that was made already cannot be mistaken for a half of it.
  await page.getByRole('button', { name: 'Measure it' }).click();
  await expect(page.getByText(/LUFS, true peak/)).toBeVisible();
  // By keyboard: open the list, tick the keys.
  await page.locator('summary', { hasText: 'Voices: none' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('checkbox', { name: /Keys/ })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('summary', { hasText: 'Voices: Keys' })).toBeVisible();
  await mixes(page).getByRole('button', { name: 'Instrumental' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('The instrumental and the vocals together are the full mix.')).toBeVisible();
  const band = await download(page);
  expect(band.name).toBe('harbour-instrumental.wav');
  expect(band.data.toString('utf8')).toContain('Harbour (Instrumental)');
  await again(page);
  await expect(page.getByRole('group', { name: 'Mix', exact: true }).getByRole('button', { name: 'Full mix' })).toHaveAttribute('aria-pressed', 'true');
  await mixes(page).getByRole('button', { name: 'Vocals only' }).click();
  const voice = await download(page);
  expect(voice.name).toBe('harbour-vocals.wav');
  // F sharp 4 is played by the keys, C2 by the bass, and no overtone of it lies there.
  const [b, v] = [await pitches(page, band.data, [369.99, 65.41]), await pitches(page, voice.data, [369.99, 65.41])];
  expect(v[0] - b[0]).toBeGreaterThan(20);
  expect(b[1] - v[1]).toBeGreaterThan(20);
  await page.reload();
  await expect(page.locator('main')).toBeVisible();
  await again(page);
  await expect(page.locator('summary', { hasText: 'Voices: Keys' })).toBeVisible();
  await page.locator('summary', { hasText: 'Voices: Keys' }).click();
  await page.getByRole('button', { name: 'Guess again' }).click();
  await expect(mixes(page).getByRole('button', { name: 'Instrumental' })).toBeDisabled();
});

test('before the export it names missing files, and where the sounds are from', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const base = song();
  await open(page, { schemaVersion: 4, tracks: [...base.tracks, { id: 'v', name: 'Lead Vox', kind: 'audio', instrument: 'piano', volume: 0.8 }], clips: [{ id: 'c', trackId: 'v', name: 'Take one', asset: 'a'.repeat(32), start: 0, length: 1, offset: 0, gain: 0, fadeIn: 0, fadeOut: 0 }] });
  await expect(page.locator('summary', { hasText: 'Voices: Lead Vox' })).toBeVisible();
  await expect(page.getByText('A sound file is not on this device: "Take one".')).toBeVisible();
  // The instrumental does without it.
  await mixes(page).getByRole('button', { name: 'Instrumental' }).click();
  await expect(page.locator('dialog[open]').getByText('not on this device')).toHaveCount(0);
  await page.locator('summary', { hasText: 'Where the sounds are from: 1 credit suggested' }).click();
  await expect(page.getByLabel('Credits')).toContainText('Contains sounds from FluidR3 GM by Frank Wen, CC BY 3.0 US');
  await page.getByRole('button', { name: 'Copy credits' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Frank Wen');
  await mixes(page).getByRole('button', { name: 'Full mix' }).click();
  await expect(page.getByText('The app cannot check the licence of these.')).toBeVisible();
  await expect(page.getByText('not legal advice')).toBeVisible();
  const panel = page.locator('.io-licences');
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('licences.png') });
  await page.setViewportSize({ width: 375, height: 800 });
  await panel.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  expect(await page.locator('dialog[open]').evaluate((d) => [...d.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > 376).map((e) => e.className || e.tagName))).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('licences-phone.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  // The export itself says the same and makes nothing.
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.locator('dialog[open]').getByRole('alert')).toContainText('not on this device');
});

test('a song of the app\'s own sounds says so', async ({ page }) => {
  await open(page, { tracks: [{ id: 'a', name: 'Keys', instrument: 'pad', volume: 0.8 }], sections: [{ id: 'x', name: 'Verse', chords: [], repeat: 1, bars: 1, notes: { a: [note(60, 0)] } }] });
  await expect(page.getByText('Every sound in this is made by the app itself.')).toBeVisible();
});
