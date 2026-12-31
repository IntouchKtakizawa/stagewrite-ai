// What is made of a recording of one voice: notes on a track, a harmony, a double in time, quieter breaths and its spectrum.
import { expect, test, type Page } from '@playwright/test';
import { sing } from '../../src/audio/fx/kernels/testVoices';
import { storedSong } from './song';
import { axe, openStudio, overflow } from './studio';

interface Clip { id: string; name: string; trackId: string; start: number; offset: number; length: number; pitch: number; character?: string; formants?: number; hits?: { at: number; hand?: true; off?: true }[]; dips?: { start: number; end: number; db: number }[]; warp: { src: number; dst: number }[]; tune: { shift: number }[]; takes: string | null }
interface Song { clips: Clip[]; tracks: { id: string; name: string; kind?: string }[]; sections: { notes: Record<string, { pitch: number; start: number }[]> }[] }

const RATE = 44100, BPM = 104;
function wav(fill: (x: Float32Array) => void, seconds = 2): Buffer {
  const n = Math.round(seconds * RATE), b = Buffer.alloc(44 + n * 2), x = new Float32Array(n);
  fill(x);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
}
const clips = async (page: Page) => (await storedSong<Song>(page)).clips;
const ed = (page: Page) => page.getByRole('region', { name: 'Audio editor' });
async function open(page: Page, files: { name: string; buffer: Buffer }[]) {
  await openStudio(page, { editor: 'audio' });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import audio…' }).click();
  await (await chooser).setFiles(files.map((f) => ({ ...f, mimeType: 'audio/wav' })));
}


/** Beginning, length and pitch of each word. */
type Word = readonly [number, number, number];
const EIGHTH = 30 / BPM, LEAD: Word[] = [60, 62, 64, 65, 67, 64].map((n, i) => [EIGHTH * (1 + i * 2) + 0.01, 0.45, n]);
const voice = (words: readonly Word[], breath?: readonly [number, number]) => wav((x) => {
  x.set(sing(RATE, { seconds: x.length / RATE, vowel: 'aFemale', breath: 0.05, hiss: 0.0015, level: 0.4, pitch: (t) => { const w = words.find(([a, d]) => t >= a && t < a + d); return w ? w[2] + 0.2 * Math.sin(2 * Math.PI * 5.5 * t) : null; } }).subarray(0, x.length));
  if (!breath) return;
  let seed = 7, low = 0, base = 0;
  // Noise between some 400 and 3500 Hz.
  for (let i = Math.round(breath[0] * RATE); i < breath[1] * RATE; i++) { seed = (seed * 16807) % 2147483647; low += 0.35 * (seed / 1073741823.5 - 1 - low); base += 0.055 * (low - base); x[i] += (low - base) * 0.03 * Math.sin((Math.PI * (i / RATE - breath[0])) / (breath[1] - breath[0])) ** 0.5; }
}, 4.5);
const notesOf = async (page: Page, name: string) => { const s = await storedSong<Song>(page), t = s.tracks.find((x) => x.name === name); return t ? s.sections[0].notes[t.id] ?? [] : []; };

test('a sung line becomes notes on a track, and a harmony on another', async ({ page }) => {
  await open(page, [{ name: 'lead.wav', buffer: voice(LEAD) }]);
  await ed(page).getByRole('button', { name: 'Notes', exact: true }).click();
  await expect(ed(page).getByRole('listbox')).toBeVisible({ timeout: 20000 });
  await ed(page).getByRole('combobox', { name: 'Timing of the copied notes' }).selectOption({ label: '1/8' });
  await ed(page).getByRole('button', { name: 'Copy as MIDI' }).click();
  await expect.poll(async () => (await notesOf(page, 'lead notes')).map((n) => [n.pitch, n.start])).toEqual(LEAD.map(([, , n], i) => [n, 240 * (1 + i * 2)]));
  await ed(page).getByRole('button', { name: 'Make harmony' }).click();
  await expect.poll(async () => (await clips(page)).length).toBe(2);
  const song = await storedSong<Song>(page), h = song.clips[1];
  expect(song.tracks.find((t) => t.id === h.trackId)).toMatchObject({ name: 'Third above', kind: 'audio' });
  // A new song is in C major, where C D E F G E goes to E F G A B G.
  expect(h.tune.map((n) => Math.round(n.shift))).toEqual([4, 3, 3, 4, 4, 3]);
  expect(await axe(page)).toEqual([]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('notes.png') });
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => [(await clips(page)).length, (await storedSong<Song>(page)).tracks.some((t) => t.name === 'Third above')]).toEqual([1, false]);
});

test('a double is lined up with its lead, and something else is left alone', async ({ page }) => {
  const off = [0.08, -0.06, 0.05, 0.09, -0.07, 0.06], late = LEAD.map(([a, d, n], i): Word => [a + off[i], d, n]), other: Word[] = [[0.2, 0.3, 50], [0.8, 0.9, 71], [2.1, 0.2, 55], [2.6, 0.15, 48], [3.3, 0.8, 74]];
  await open(page, [{ name: 'lead.wav', buffer: voice(LEAD) }, { name: 'double.wav', buffer: voice(late) }, { name: 'other.wav', buffer: voice(other) }]);
  await ed(page).getByRole('combobox', { name: 'Guide recording' }).selectOption({ label: 'lead' });
  await ed(page).getByRole('button', { name: 'Line up' }).click();
  await expect(page.getByText(/1 recording lined up with the guide\. other does not sound enough like the guide/)).toBeVisible({ timeout: 20000 });
  await expect.poll(async () => (await clips(page)).find((c) => c.name === 'double')!.warp.length).toBeGreaterThan(5);
  const all = await clips(page), { warp } = all.find((c) => c.name === 'double')!;
  const found = late.map(([at], i) => { const w = warp.find((x) => Math.abs(x.src - at) < 0.03); return w ? Math.abs(w.dst - w.src + off[i]) : 1; });
  expect(found.filter((v) => v < 0.015).length).toBeGreaterThanOrEqual(5);
  expect(all.filter((c) => c.name !== 'double').every((c) => !c.warp.length)).toBe(true);
});

test('breaths are turned down one by one, and the spectrum shows the same sound', async ({ page }) => {
  await open(page, [{ name: 'lead.wav', buffer: voice(LEAD.filter((_, i) => i !== 2), [1.55, 1.85]) }]);
  await expect(ed(page).getByRole('button', { name: 'Turn breaths down' })).toBeEnabled();
  await ed(page).getByRole('button', { name: 'Turn breaths down' }).click();
  await expect.poll(async () => (await clips(page))[0].dips?.length, { timeout: 20000 }).toBe(1);
  const [d] = (await clips(page))[0].dips!;
  expect(d.db).toBe(-10);
  expect(Math.abs(d.start - 1.55)).toBeLessThan(0.06); expect(Math.abs(d.end - 1.85)).toBeLessThan(0.06);
  await ed(page).getByRole('button', { name: 'Spectrum', exact: true }).click();
  const wave = ed(page).getByRole('group', { name: /^Spectrum of lead/ });
  await expect(wave).toBeVisible();
  await expect(ed(page).getByRole('status').filter({ hasText: 'Working' })).toHaveCount(0);
  // The voice begins at the first eighth. Before it there is only hiss, so the picture is lighter there.
  const ink = (from: number, to: number) => wave.locator('canvas').first().evaluate((c: HTMLCanvasElement, [a, b]) => { const w = c.width, { data } = c.getContext('2d')!.getImageData(Math.round(w * a), Math.round(c.height * 0.3), Math.max(1, Math.round(w * (b - a))), Math.round(c.height * 0.5)); let s = 0; for (let i = 0; i < data.length; i += 4) s += 255 - data[i]; return s / (data.length / 4); }, [from, to] as const);
  await expect.poll(async () => await ink(0.09, 0.14) - await ink(0.02, 0.05)).toBeGreaterThan(20);
  expect(await axe(page)).toEqual([]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('spectrum.png') });
  await ed(page).getByRole('group', { name: 'Breaths' }).getByRole('button').click();
  await expect.poll(async () => (await clips(page))[0].dips![0].db).toBe(0);
});

test('fits a phone, in every view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, [{ name: 'lead.wav', buffer: voice(LEAD) }]);
  for (const view of ['Sound', 'Notes', 'Spectrum']) {
    await ed(page).getByRole('button', { name: view, exact: true }).click();
    await expect(view === 'Notes' ? ed(page).getByRole('listbox') : ed(page).getByRole('group', { name: / of lead/ })).toBeVisible({ timeout: 20000 });
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    const [part] = await ed(page).locator('.wv-over').all(), over = await part?.boundingBox(), below = (await ed(page).locator('.sm-groups').boundingBox())!;
    if (over) expect(over.y + over.height).toBeLessThanOrEqual(below.y + 1);
    await page.screenshot({ path: test.info().outputPath(`phone-${view}.png`) });
  }
});
