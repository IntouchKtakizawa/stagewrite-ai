// Hits that are put right by hand, what stretching keeps, and several recordings at once, through the built app.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { axe, openStudio, overflow } from './studio';

interface Clip { id: string; name: string; trackId: string; start: number; offset: number; length: number; pitch: number; character?: string; formants?: number; hits?: { at: number; hand?: true; off?: true }[]; dips?: { start: number; end: number; db: number }[]; warp: { src: number; dst: number }[]; tune: { shift: number }[]; takes: string | null }
interface Song { clips: Clip[]; tracks: { id: string; name: string; kind?: string }[]; sections: { notes: Record<string, { pitch: number; start: number }[]> }[] }

const RATE = 44100, BPM = 104, SIXTEENTH = 15 / BPM, HITS = [0.1, 0.56, 1.05, 1.44];
function wav(fill: (x: Float32Array) => void, seconds = 2): Buffer {
  const n = Math.round(seconds * RATE), b = Buffer.alloc(44 + n * 2), x = new Float32Array(n);
  fill(x);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
}
const beats = (at: readonly number[], hz = 700) => wav((x) => at.forEach((t) => { for (let i = 0; i < 0.15 * RATE; i++) x[Math.round(t * RATE) + i] += Math.sin((2 * Math.PI * hz * i) / RATE) * 0.43 * Math.exp(-i / (0.03 * RATE)); }));
const clips = async (page: Page) => (await storedSong<Song>(page)).clips;
const ed = (page: Page) => page.getByRole('region', { name: 'Audio editor' });
async function open(page: Page, files: { name: string; buffer: Buffer }[]) {
  await openStudio(page, { editor: 'audio' });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import audio…' }).click();
  await (await chooser).setFiles(files.map((f) => ({ ...f, mimeType: 'audio/wav' })));
}

test('hits can be moved, taken away and added before they are used', async ({ page }) => {
  await open(page, [{ name: 'hits.wav', buffer: beats(HITS) }]);
  await expect(ed(page).getByRole('button', { name: 'Fit to the beat' })).toBeEnabled();
  await ed(page).getByRole('button', { name: 'Find hits' }).click();
  await expect(ed(page).getByRole('button', { name: '4 hits' })).toBeVisible();
  await ed(page).getByRole('button', { name: 'Edit hits' }).click();
  await expect.poll(async () => (await clips(page))[0].hits?.length).toBe(4);
  const second = ed(page).getByRole('slider', { name: 'Hit 2' }), was = (await clips(page))[0].hits![1].at;
  // By mouse, 40 pixels to the right.
  const box = (await second.boundingBox())!, wave = (await ed(page).getByRole('group', { name: /^Waveform/ }).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 4 }); await page.mouse.up();
  const live = async () => (await clips(page))[0].hits!.filter((h) => !h.off).map((h) => h.at);
  await expect.poll(async () => (await live())[1] - was).toBeCloseTo((40 / wave.width) * 2, 1);
  await second.focus();
  await page.keyboard.press('ArrowRight');
  await ed(page).getByRole('slider', { name: 'Hit 4' }).focus();
  await page.keyboard.press('Delete');
  await expect(ed(page).getByRole('button', { name: '3 hits' })).toBeVisible();
  // Looking again keeps what was decided.
  await ed(page).getByRole('button', { name: '3 hits' }).click();
  await expect.poll(async () => (await clips(page))[0].hits!.filter((h) => h.off).length).toBe(2);
  await expect(ed(page).getByRole('button', { name: '3 hits' })).toBeVisible();
  await ed(page).getByRole('group', { name: /^Waveform/ }).dblclick({ position: { x: wave.width * 0.9, y: wave.height * 0.6 } });
  await expect(ed(page).getByRole('button', { name: '4 hits' })).toBeVisible();
  await expect.poll(async () => (await live())[3]).toBeCloseTo(1.8, 1);
  expect((await clips(page))[0].warp).toEqual([]);
  expect(await axe(page)).toEqual([]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('hits.png') });
  await ed(page).getByRole('button', { name: 'Fit to the beat' }).click();
  await expect.poll(async () => (await clips(page))[0].warp.length).toBeGreaterThanOrEqual(4);
  const moved = (await live())[1];
  expect((await clips(page))[0].warp.some((w) => Math.abs(w.src - moved) < 0.002 && Math.abs(w.dst / SIXTEENTH - Math.round(w.dst / SIXTEENTH)) < 0.01)).toBe(true);
});

test('a found hit keeps the keyboard while it is moved and taken away', async ({ page }) => {
  await open(page, [{ name: 'hits.wav', buffer: beats(HITS) }]);
  await expect(ed(page).getByRole('button', { name: 'Fit to the beat' })).toBeEnabled();
  await ed(page).getByRole('button', { name: 'Find hits' }).click();
  await ed(page).getByRole('button', { name: 'Edit hits' }).click();
  await expect.poll(async () => (await clips(page))[0].hits?.length).toBe(4);
  const live = async () => (await clips(page))[0].hits!.filter((h) => !h.off).map((h) => h.at), was = await live(), second = ed(page).getByRole('slider', { name: 'Hit 2' });
  await second.focus();
  await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowRight');
  await expect(second).toBeFocused();
  await expect.poll(async () => (await live())[1] - was[1]).toBeCloseTo(0.02, 3);
  await page.keyboard.press('Delete'); await page.keyboard.press('Delete');
  await expect.poll(async () => (await live()).length).toBe(2);
  expect((await live())[1]).toBeCloseTo(was[3], 3);
  expect(await clips(page)).toHaveLength(1);
});

test('made for drums it is cut at its hits, made for a voice it keeps its formants, each as one step', async ({ page }) => {
  await open(page, [{ name: 'hits.wav', buffer: beats(HITS) }]);
  await expect(ed(page).getByRole('button', { name: 'Fit to the beat' })).toBeEnabled();
  const kind = ed(page).getByRole('combobox', { name: 'What is stretched' });
  await kind.selectOption('Drums');
  await expect.poll(async () => { const [c] = await clips(page); return [c.character, c.warp.length, c.warp.every((w) => w.src === w.dst)]; }).toEqual(['drums', 4, true]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => { const [c] = await clips(page); return [c.character, c.warp.length, c.hits]; }).toEqual([undefined, 0, undefined]);
  await kind.selectOption('Voice');
  await expect.poll(async () => { const [c] = await clips(page); return [c.character, c.formants]; }).toEqual(['voice', 0]);
  await kind.selectOption('Full mix');
  await expect.poll(async () => { const [c] = await clips(page); return [c.character, c.formants]; }).toEqual([undefined, undefined]);
  await kind.selectOption('Voice');
  await ed(page).getByRole('button', { name: 'Keep formants' }).click();
  await expect.poll(async () => { const [c] = await clips(page); return [c.character, c.formants]; }).toEqual(['voice', undefined]);
});

test('several microphones are fitted to the beat together', async ({ page }) => {
  await open(page, [{ name: 'close.wav', buffer: beats(HITS) }, { name: 'room.wav', buffer: beats(HITS.map((h) => h + 0.008), 300) }]);
  await expect(page.getByRole('heading', { name: '2 recordings are selected' })).toBeVisible();
  // Both have to begin at the same place for this.
  await expect.poll(async () => new Set((await clips(page)).map((c) => c.start)).size).toBe(1);
  await ed(page).getByRole('combobox', { name: 'Guide recording' }).selectOption({ label: 'close' });
  await ed(page).getByRole('button', { name: 'Fit together' }).click();
  await expect.poll(async () => (await clips(page)).map((c) => c.character)).toEqual(['drums', 'drums']);
  const [a, b] = await clips(page);
  expect(b.warp).toEqual(a.warp);
  expect(a.warp.length).toBeGreaterThanOrEqual(4);
  expect(await axe(page)).toEqual([]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('together.png') });
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await clips(page)).map((c) => c.warp.length)).toEqual([0, 0]);
});
