// A song made in another program: a ZIP of its stems, with its MIDI file, becomes one song.
import { expect, test, type Page } from '@playwright/test';
import { ArchiveWriter } from '../../src/features/io/archive';
import { openStudio } from './studio';
import { storedSong } from './song';

const RATE = 44100;
/** Mono 16-bit. */
function wav(x: Float32Array) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(v * 20000), 44 + i * 2));
  return b;
}
/** Kick, hat, snare, hat, after `lead` seconds of silence. */
function beat(bpm: number, bars: number, lead = 0) {
  const step = (60 / bpm / 2) * RATE, x = new Float32Array(Math.round(lead * RATE + bars * 8 * step));
  for (let i = 0; i < bars * 8; i++) {
    const kind = i % 4 === 0 ? 'kick' : i % 4 === 2 ? 'snare' : 'hat', at = Math.round(lead * RATE + i * step);
    let seed = 7 + i;
    for (let n = 0; n < RATE * 0.12 && at + n < x.length; n++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const noise = seed / 0x3fffffff - 1, t = n / RATE;
      x[at + n] = kind === 'kick' ? Math.sin(2 * Math.PI * (50 * t + 4 * (1 - Math.exp(-t * 40)))) * Math.exp(-t * 25) : noise * Math.exp(-t * (kind === 'snare' ? 30 : 120)) * (kind === 'snare' ? 0.7 : 0.25);
    }
  }
  return x;
}
const tone = (hz: number, seconds: number) => Float32Array.from({ length: RATE * seconds }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / RATE));
async function zip(files: Record<string, Buffer | string>) {
  const w = new ArchiveWriter();
  for (const [k, v] of Object.entries(files)) await w.add(k, typeof v === 'string' ? v : new Uint8Array(v));
  return Buffer.from(await w.finish().arrayBuffer());
}
const pick = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/octet-stream', buffer });
const midi = (bpm: number) => {
  const us = Math.round(60e6 / bpm), body = [0, 0xff, 3, 4, ...Buffer.from('Lead'), 0, 0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255, 0, 0x90, 72, 100, 0x83, 0x60, 0x80, 72, 0, 0, 0xff, 0x2f, 0];
  return Buffer.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length, ...body]);
};
interface Song { name: string; bpm: number; tracks: { id: string; name: string; kind: string }[]; clips: { trackId: string; start: number; length: number }[] }
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Import' });
const tempo = (page: Page) => dialog(page).getByLabel('Tempo of the new song');
async function choose(page: Page, ...files: ReturnType<typeof pick>[]) {
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles(files);
}
const done = (page: Page) => expect(page.locator('dialog[open]')).toHaveCount(0);

test.beforeEach(async ({ page }) => { await openStudio(page, { mode: 'studio', editor: 'chords', inspectorOpen: true }); });

test('a ZIP of stems becomes a track each at bar 1, with the tempo heard in the drums', async ({ page }) => {
  await choose(page, pick('Night drive.zip', await zip({ 'Night drive/Drums.wav': wav(beat(92, 8, 1)), 'Night drive/Pad.wav': wav(tone(220, 6)), '__MACOSX/Night drive/._Pad.wav': 'x', 'Night drive/info.txt': 'x' })));
  await expect(dialog(page).getByText('Heard in the sound')).toBeVisible({ timeout: 20_000 });
  await expect(tempo(page)).toHaveValue('92 BPM');
  await expect(dialog(page).getByText('left out: info.txt')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Import 2 files' }).click();
  await done(page);
  const song = await storedSong<Song>(page);
  expect(song.name).toBe('Night drive');
  expect(song.bpm).toBe(92);
  expect(song.tracks.map((t) => [t.name, t.kind])).toEqual([['Drums', 'audio'], ['Pad', 'audio']]);
  expect(song.clips.map((c) => c.start)).toEqual([0, 0]);
  expect(song.clips[1].length).toBeCloseTo(6, 2);
});

test('sound files and the MIDI file of the same song come together', async ({ page }) => {
  await choose(page, pick('Voice.wav', wav(tone(330, 2))), pick('Song.mid', midi(75)));
  await expect(tempo(page)).toHaveValue('75 BPM');
  await expect(dialog(page).getByText('From the MIDI file')).toBeVisible();
  await expect(dialog(page).getByText('With 1 track of notes')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Import', exact: true }).click();
  await done(page);
  const song = await storedSong<Song>(page);
  expect([song.name, song.bpm, song.tracks.map((t) => t.name)]).toEqual(['Song', 75, ['Lead', 'Voice']]);
});

test('the tempo in the names is used, and can be changed before importing', async ({ page }) => {
  await choose(page, pick('Bass 140bpm.wav', wav(tone(80, 1))), pick('Keys 140bpm.wav', wav(tone(440, 1))));
  await expect(tempo(page)).toHaveValue('140 BPM');
  await expect(dialog(page).getByText('From the names of the files')).toBeVisible();
  await tempo(page).click();
  await page.keyboard.type('70');
  await page.keyboard.press('Enter');
  await expect(tempo(page)).toHaveValue('70 BPM');
  await dialog(page).getByRole('button', { name: 'Import 2 files' }).click();
  await done(page);
  expect((await storedSong<Song>(page)).bpm).toBe(70);
});

test('stems added to the open song leave its tempo alone, are one step back, and keep the song before as a version', async ({ page }) => {
  await page.getByRole('button', { name: 'Add section' }).first().click();
  const before = await storedSong<Song>(page);
  await choose(page, pick('Bass 140bpm.wav', wav(tone(80, 1))), pick('Keys 140bpm.wav', wav(tone(440, 1))));
  await dialog(page).getByRole('button', { name: 'This song', exact: true }).click();
  await expect(tempo(page)).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Import 2 files' }).click();
  await done(page);
  await expect.poll(async () => (await storedSong<Song>(page)).clips.length).toBe(2);
  expect((await storedSong<Song>(page)).bpm).toBe(before.bpm);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await storedSong<Song>(page)).tracks.length).toBe(before.tracks.length);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Version history');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Version history' }).getByText('Before importing')).toBeVisible();
});

test('a damaged ZIP is refused with a reason, and a damaged sound in a good one is named', async ({ page }) => {
  const good = await zip({ 'A.wav': wav(tone(220, 1)), 'B.wav': wav(tone(330, 1)) });
  await choose(page, pick('cut.zip', good.subarray(0, good.length - 200)));
  await expect(dialog(page).getByRole('alert')).toContainText('damaged or was cut short');
  good[good.indexOf('B.wav') + 3000] ^= 0xff;
  await page.getByLabel('File to import').setInputFiles([pick('Good.zip', good)]);
  await dialog(page).getByRole('button', { name: 'Import 2 files' }).click();
  await done(page);
  await expect(page.getByText(/B\.wav: It is damaged in the ZIP file/)).toBeVisible();
  expect((await storedSong<Song>(page)).tracks.map((t) => t.name)).toEqual(['A']);
});

test('a click on a number selects it, so that typing replaces it', async ({ page }) => {
  const field = page.getByRole('spinbutton', { name: 'Tempo', exact: true }).last();
  await field.scrollIntoViewIfNeeded();
  await field.click();
  await page.keyboard.type('70');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('70 BPM');
});
