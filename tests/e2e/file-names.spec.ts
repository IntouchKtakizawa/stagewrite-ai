// Every file the app hands out has a name that says what is in it, and is what its name says.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { returning } from './studio';

const note = (pitch: number, start: number) => ({ pitch, start, dur: 400, vel: 100 });
const song = (name: string) => ({
  schemaVersion: 3, id: 'names-song', name, bpm: 120, timeSig: { num: 4, den: 4 },
  tracks: [{ id: 'a', name: 'Keys', instrument: 'piano', volume: 0.8 }, { id: 'b', name: 'Low', instrument: 'bass', volume: 0.8 }],
  sections: [{ id: 'v', name: 'Verse', chords: [{ id: 'c', root: 0, quality: '', beats: 4 }], repeat: 1, bars: 1, notes: { a: [note(60, 0), note(64, 960)], b: [note(36, 0)] } }],
  playback: { drumsOn: false, humanize: false, loop: false },
});
async function open(page: Page, name = 'My Song') {
  await returning(page);
  await page.goto('/');
  await expect(page.locator('main')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles({ name: 'song.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(song(name))) });
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}
const noDialog = (page: Page) => page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
const pick = async (page: Page, format: RegExp, type?: string) => {
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('radio', { name: format }).check();
  if (type) await page.getByRole('group', { name: 'File type' }).getByRole('button', { name: type, exact: true }).click();
};
async function save(page: Page) {
  const waiting = page.waitForEvent('download', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const file = await waiting;
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) };
}
const seconds = (page: Page, data: Buffer) => page.evaluate(async (b64) => (await new OfflineAudioContext(2, 1, 48000).decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer)).duration, data.toString('base64'));
const text = (b: Buffer, from: number, to: number) => b.toString('latin1', from, to);

test('every kind of sound is named after the song and is what its name says', async ({ page }) => {
  test.setTimeout(120_000);
  await noDialog(page);
  await open(page);
  const starts: Record<string, (b: Buffer) => void> = {
    WAV: (b) => expect(text(b, 0, 4) + text(b, 8, 12)).toBe('RIFFWAVE'),
    FLAC: (b) => expect(text(b, 0, 4)).toBe('fLaC'),
    // After the tags, whose length is written in seven bits a byte, comes the first frame.
    MP3: (b) => { expect(text(b, 0, 3)).toBe('ID3'); const at = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]); expect([b[at], b[at + 1] & 0xe6]).toEqual([0xff, 0xe2]); },
    M4A: (b) => expect(text(b, 4, 8)).toBe('ftyp'),
  };
  for (const [type, check] of Object.entries(starts)) {
    await pick(page, /Audio/, type);
    const { name, data } = await save(page);
    expect(name).toBe(`My Song.${type.toLowerCase()}`);
    check(data);
    expect(await seconds(page, data)).toBeGreaterThan(1.9);
  }
});

test('Opus is called Opus', async ({ page }) => {
  await noDialog(page);
  // A browser that makes Opus and no AAC, as Firefox does.
  await page.addInitScript(() => { const real = AudioEncoder.isConfigSupported.bind(AudioEncoder); AudioEncoder.isConfigSupported = (c) => (c.codec === 'opus' ? real(c) : Promise.resolve({ supported: false, config: c })); });
  await open(page);
  await pick(page, /Audio/, 'Opus');
  const { name, data } = await save(page);
  expect([name, text(data, 0, 4), text(data, 28, 36)]).toEqual(['My Song.opus', 'OggS', 'OpusHead']);
  expect(await seconds(page, data)).toBeGreaterThan(1.9);
});

test('every other file is named after the song and is what its name says', async ({ page }) => {
  test.setTimeout(120_000);
  await noDialog(page);
  await open(page);
  const files: [RegExp, string | undefined, string | RegExp, (b: Buffer) => unknown][] = [
    [/MIDI/, undefined, 'My Song.mid', (b) => expect(text(b, 0, 4)).toBe('MThd')],
    [/Score/, 'MusicXML', 'My Song.musicxml', (b) => expect(b.toString()).toMatch(/^<\?xml[^>]*>\s*(<!DOCTYPE[^>]*>\s*)?<score-partwise/)],
    [/Score/, 'Compressed (.mxl)', 'My Song.mxl', (b) => expect(text(b, 0, 2) + text(b, 30, 72)).toBe('PKmimetypeapplication/vnd.recordare.musicxml')],
    [/Chord chart/, undefined, 'My Song - Chords.txt', (b) => expect(b.toString()).toContain('My Song')],
    [/Package/, undefined, 'My Song.stagewrite', (b) => expect(text(b, 0, 2) + text(b, 30, 42)).toBe('PKproject.json')],
    [/Song file/, undefined, 'My Song.json', (b) => expect(JSON.parse(b.toString())).toMatchObject({ app: 'stagewrite', projects: [{ name: 'My Song' }] })],
    [/All songs/, undefined, /^stagewrite-backup-\d{4}-\d\d-\d\d\.json$/, (b) => expect(JSON.parse(b.toString())).toMatchObject({ app: 'stagewrite' })],
    [/Stems/, undefined, 'My Song - Stems.zip', (b) => { expect(text(b, 0, 2)).toBe('PK'); expect(text(b, 0, b.length)).toMatch(/\d\d My Song - Keys\.wav[^]*\d\d My Song - Low\.wav[^]*Read me\.txt/); }],
  ];
  for (const [format, type, expected, check] of files) {
    await pick(page, format, type);
    const { name, data } = await save(page);
    if (typeof expected === 'string') expect(name).toBe(expected); else expect(name).toMatch(expected);
    check(data);
    if (name.endsWith('.mxl')) {
      await page.keyboard.press('ControlOrMeta+i');
      await page.getByLabel('File to import').setInputFiles({ name: 'other.mxl', mimeType: 'application/octet-stream', buffer: data });
      await expect(page.locator('dialog[open]').getByRole('heading', { name: 'My Song' })).toBeVisible();
      await expect(page.locator('dialog[open]').getByRole('button', { name: 'Import', exact: true })).toBeEnabled();
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog[open]')).toHaveCount(0);
    }
  }
});

test('the file name can be typed, and its ending stays', async ({ page }) => {
  await noDialog(page);
  await open(page);
  await pick(page, /MIDI/);
  const field = page.getByRole('textbox', { name: 'File name' });
  await expect(field).toHaveValue('My Song');
  await expect(field).toHaveAccessibleDescription('.mid');
  await field.fill('Demo: take 2.wav');
  await expect(page.getByText('The file will be called "Demo - take 2.mid".')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('name-desktop.png') });
  await field.fill('เพลงที่ 1');
  expect((await save(page)).name).toBe('เพลงที่ 1.mid');
  await pick(page, /Stems/);
  await expect(field).toHaveValue('My Song');
  await expect(field).toHaveAccessibleDescription(' - Stems.zip'.trim());
  await field.fill('');
  await page.getByRole('radio', { name: /Share link/ }).check();
  await expect(field).toHaveCount(0);
  await page.getByRole('radio', { name: /Song file/ }).check();
  expect((await save(page)).name).toBe('My Song.json');
});

test('a name typed without its ending in the save dialog still arrives with it, and no empty file stays', async ({ page }) => {
  // The dialog cannot be driven. Its stand-in hands out real files of the browser's private folder, called what the user typed.
  await page.addInitScript(() => {
    Object.assign(window, { typed: 'My Song', showSaveFilePicker: async () => (await navigator.storage.getDirectory()).getFileHandle((window as unknown as { typed: string }).typed, { create: true }) });
  });
  const files = () => page.evaluate(async () => { const out: [string, number][] = []; for await (const [n, h] of (await navigator.storage.getDirectory() as unknown as { entries(): AsyncIterable<[string, FileSystemFileHandle]> }).entries()) out.push([n, (await h.getFile()).size]); return out.sort(); });
  await open(page);
  // Another file has the right name already. It must survive.
  await page.evaluate(async () => { const w = await (await (await navigator.storage.getDirectory()).getFileHandle('My Song.wav', { create: true })).createWritable(); await w.write('mine'); await w.close(); });
  await pick(page, /Audio/);
  const { name, data } = await save(page);
  expect([name, text(data, 0, 4)]).toEqual(['My Song.wav', 'RIFF']);
  await expect(page.getByText('Audio downloaded as "My Song.wav" to your downloads, because the name in the save dialog did not end in .wav')).toBeVisible();
  expect(await files()).toEqual([['My Song.wav', 4]]);
  await page.evaluate(() => { (window as unknown as { typed: string }).typed = 'Kept.midi'; });
  await pick(page, /MIDI/);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByText('MIDI file saved')).toBeVisible();
  const all = await files();
  expect(all.map(([n]) => n)).toEqual(['Kept.midi', 'My Song.wav']);
  expect(all[0][1]).toBeGreaterThan(50);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 800 } });
  test('the name fits, and the shared file has it', async ({ page }) => {
    await page.addInitScript(() => { Object.assign(navigator, { canShare: () => true, share: ({ files: [f] }: { files: File[] }) => { Object.assign(window, { shared: [f.name, f.type] }); return Promise.resolve(); } }); });
    await open(page);
    await pick(page, /Audio/);
    const field = page.getByRole('textbox', { name: 'File name' });
    await field.fill('Night bus');
    await field.scrollIntoViewIfNeeded();
    expect((await field.boundingBox())!.width).toBeGreaterThan(110);
    expect(await page.locator('dialog[open]').evaluate((d) => [...d.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > 376).map((e) => e.className || e.tagName))).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('name-phone.png') });
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.getByText(/Your audio is ready/)).toBeVisible({ timeout: 30_000 });
    // A change of mind after the work does not cost the work.
    await field.fill('Day bus');
    await page.getByRole('button', { name: 'Save or share' }).click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { shared: unknown }).shared)).toEqual(['Day bus.wav', 'audio/wav']);
  });
});
