// The audio editor and the menu of a recording, through the interface of the built app.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { axe, openStudio, overflow } from './studio';

interface Clip { id: string; start: number; offset: number; length: number; gain: number; fadeIn: number; reverse: boolean; stretch: number; loopLength: number; warp: { src: number; dst: number }[] }
interface Song { clips: Clip[]; tracks: { name: string; patch: { type: string } | null }[] }

const RATE = 44100;
/** The tempo of a new song. */
const BPM = 104, PER_SECOND = (BPM / 60) * 480, SIXTEENTH = 15 / BPM;
/** Hits that are late or early against that, with silence between them. */
const HITS = [0.1, 0.56, 1.05, 1.44];
function hits(seconds = 2): Buffer {
  const n = Math.round(seconds * RATE), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  HITS.forEach((at) => { for (let i = 0; i < 0.15 * RATE; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 700 * i) / RATE) * 14000 * Math.exp(-i / (0.03 * RATE))), 44 + (Math.round(at * RATE) + i) * 2); });
  return b;
}
const clips = async (page: Page) => (await storedSong<Song>(page)).clips;
const ed = (page: Page) => page.getByRole('region', { name: 'Audio editor' });

async function open(page: Page) {
  await openStudio(page, { editor: 'audio' });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import audio…' }).click();
  await (await chooser).setFiles([{ name: 'hits.wav', mimeType: 'audio/wav', buffer: hits() }]);
  await expect(ed(page).getByRole('slider', { name: 'Start', exact: true })).toBeVisible();
  await expect(ed(page).getByRole('button', { name: 'Fit to the beat' })).toBeEnabled();
}

test('trims, fades, turns round and changes the level without touching the file', async ({ page }) => {
  await open(page);
  const start = ed(page).getByRole('slider', { name: 'Start', exact: true });
  await start.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => { const [c] = await clips(page); return [c.offset.toFixed(2), c.length.toFixed(2), (c.start / PER_SECOND - c.offset).toFixed(4)]; }).toEqual(['0.05', '1.95', '0.0000']);
  const fade = ed(page).getByRole('slider', { name: 'Fade in' }), box = (await fade.boundingBox())!, wave = (await ed(page).getByRole('group', { name: /^Waveform/ }).boundingBox())!;
  // The two handles lie on each other until there is a fade, so it is made from the keyboard first.
  await fade.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await clips(page))[0].fadeIn).toBeCloseTo(0.01, 2);
  expect(box.y).toBeGreaterThanOrEqual(wave.y - 1);
  await ed(page).getByRole('button', { name: 'Reverse' }).click();
  await expect.poll(async () => { const [c] = await clips(page); return [c.reverse, c.offset.toFixed(2)]; }).toEqual([true, '0.00']);
  const level = ed(page).getByRole('slider', { name: 'Level' });
  await level.focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await clips(page))[0].gain).toBeLessThan(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await clips(page))[0].gain).toBe(1);
});

test('fits hits to the beat, and lets the timing be moved by hand', async ({ page }) => {
  await open(page);
  await ed(page).getByRole('button', { name: 'Find hits' }).click();
  await expect(ed(page).getByRole('button', { name: '4 hits' })).toBeVisible();
  await ed(page).getByRole('button', { name: 'Fit to the beat' }).click();
  // Each hit is now on a sixteenth note.
  await expect.poll(async () => (await clips(page))[0].warp.length).toBeGreaterThanOrEqual(4);
  const { warp } = (await clips(page))[0];
  HITS.forEach((h) => { const w = warp.find((x) => Math.abs(x.src - h) < 0.015); expect(w, `hit at ${h}`).toBeTruthy(); expect(Math.abs(w!.dst / SIXTEENTH - Math.round(w!.dst / SIXTEENTH))).toBeLessThan(0.01); });
  const marker = ed(page).getByRole('slider', { name: 'Timing marker 2' });
  await marker.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await clips(page))[0].warp[1].dst - warp[1].dst).toBeCloseTo(0.01, 3);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await clips(page))[0].warp.length).toBe(warp.length - 1);
  await ed(page).getByRole('button', { name: 'Clear markers' }).click();
  await expect.poll(async () => (await clips(page))[0].warp).toEqual([]);
});

test('cuts out silence, and matches the tempo of the song', async ({ page }) => {
  await open(page);
  await ed(page).getByRole('button', { name: 'Type it' }).click();
  await ed(page).getByRole('button', { name: String(BPM / 2), exact: true }).click();
  await ed(page).getByRole('button', { name: /^Match the song/ }).click();
  // At half the tempo of the song it has to go twice as fast.
  await expect.poll(async () => { const [c] = await clips(page); return [c.stretch.toFixed(4), c.length.toFixed(2)]; }).toEqual(['0.5000', '1.00']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(ed(page).getByRole('button', { name: 'Cut out silence' })).toBeEnabled();
  await ed(page).getByRole('button', { name: 'Cut out silence' }).click();
  await expect.poll(async () => (await clips(page)).length).toBe(4);
  const at = (await clips(page)).map((c) => c.start / PER_SECOND).sort((a, b) => a - b);
  at.forEach((t, i) => expect(Math.abs(t - HITS[i])).toBeLessThan(0.03));
  await expect(page.getByRole('heading', { name: '4 recordings are selected' })).toBeVisible();
});

test('the menu of a recording exports it and opens it in the sampler', async ({ page }) => {
  await open(page);
  const clip = page.locator('.arr-clip');
  await clip.click({ button: 'right' });
  const saved = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export region as WAV' }).click();
  const d = await saved, b = await readFile((await d.path())!);
  expect(d.suggestedFilename()).toBe('hits.wav');
  expect([b.toString('latin1', 0, 4), b.readUInt32LE(24), b.readUInt16LE(34)]).toEqual(['RIFF', RATE, 24]);
  let top = 0;
  for (let i = b.length % 3; i < b.length - 2; i += 3) top = Math.max(top, Math.abs(b.readInt8(i + 2)));
  expect(top).toBeGreaterThan(30);
  await clip.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open in sampler' }).click();
  await expect.poll(async () => (await storedSong<Song>(page)).tracks.at(-1)?.patch?.type).toBe('sampler');
});

for (const theme of ['light', 'dark'] as const) test(`is readable and reachable, ${theme}`, async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: theme });
  await open(page);
  expect(await axe(page)).toEqual([]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath(`audio-${theme}.png`) });
});
