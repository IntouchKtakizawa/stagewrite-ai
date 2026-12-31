// What files say about themselves, and sounds that follow the song.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { openStudio } from './studio';

const RATE = 44100;
const chunk = (id: string, body: Buffer) => { const head = Buffer.alloc(8); head.write(id, 0); head.writeUInt32LE(body.length, 4); return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]); };
const words = (...n: number[]) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
/** Eight beats at 100, with a hit on each. `facts` writes the root note A2, a loop, two markers and the tempo as samplers do. */
function loopWav(facts: boolean): Buffer {
  const n = Math.round(4.8 * RATE), pcm = Buffer.alloc(n * 2), fmt = Buffer.alloc(16);
  for (let i = 0; i < n; i++) { const t = (i % Math.round(0.6 * RATE)) / RATE; pcm.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 110 * t) * Math.exp(-t * 12) * 26000), i * 2); }
  fmt.writeUInt16LE(1, 0); fmt.writeUInt16LE(1, 2); fmt.writeUInt32LE(RATE, 4); fmt.writeUInt32LE(RATE * 2, 8); fmt.writeUInt16LE(2, 12); fmt.writeUInt16LE(16, 14);
  const chunks = [chunk('fmt ', fmt)];
  if (facts) {
    const cue = (id: number, at: number) => Buffer.concat([words(id, at), Buffer.from('data'), words(0, 0, at)]), acid = Buffer.alloc(24);
    acid.writeUInt32LE(8, 12); acid.writeUInt16LE(4, 16); acid.writeUInt16LE(4, 18); acid.writeFloatLE(100, 20);
    chunks.push(chunk('smpl', words(0, 0, Math.round(1e9 / RATE), 45, 0, 0, 0, 1, 0, 0, 0, Math.round(n * 0.25), Math.round(n * 0.75) - 1, 0, 0)), chunk('cue ', Buffer.concat([words(2), cue(1, Math.round(n / 4)), cue(2, Math.round(n / 2))])), chunk('acid', acid));
  }
  const body = Buffer.concat([Buffer.from('WAVE'), ...chunks, chunk('data', pcm)]);
  return Buffer.concat([Buffer.from('RIFF'), words(body.length), body]);
}
interface Song { bpm: number; tracks: { name: string; kind?: string; patch: { type: string; sound: string; params: Record<string, number>; pads: { start: number; end: number; sound: string }[] } | null }[]; clips: { asset: string; length: number; stretch: number; start: number }[] }
const kept = async (page: Page): Promise<Song> => {
  for (let i = 0; i < 5; i++) { const s = await Promise.race([storedSong<Song>(page).catch(() => null), page.waitForTimeout(1000).then(() => null)]); if (s) return s; }
  throw new Error('The song is not stored.');
};
const patches = async (page: Page) => (await kept(page)).tracks.flatMap((t) => t.patch ?? []);
async function withSound(page: Page, name: string, facts: boolean) {
  await openStudio(page, { mode: 'studio', editor: 'sampler', pane: 'editor' });
  await page.keyboard.press('b');
  await page.getByLabel('Import: audio file').setInputFiles({ name, mimeType: 'audio/wav', buffer: loopWav(facts) });
  await expect(page.getByRole('button', { name: `Play ${name}` })).toBeVisible();
}
const act = async (page: Page, name: string, item: string) => { await page.getByRole('button', { name: `Actions for ${name}` }).click(); await page.getByRole('menuitem', { name: item }).click(); };

test('a file says its root note, loop, markers and tempo; the sampler and the cuts use them until the user says no', async ({ page }) => {
  await withSound(page, 'Told.wav', true);
  await act(page, 'Told.wav', 'Details');
  await expect(page.getByText('100 BPM, root note A2, a loop, 2 markers')).toBeVisible();
  await expect(page.locator('[data-sound] small').first()).toContainText('100 BPM');
  await expect(page.locator('[data-sound] small').first()).not.toContainText('≈ 100 BPM');

  await act(page, 'Told.wav', 'Open in sampler');
  await expect.poll(async () => (await patches(page)).at(-1)?.params).toMatchObject({ root: 45, loop: 1 });
  const { params } = (await patches(page)).at(-1)!;
  expect(params.loopStart).toBeCloseTo(0.25, 3);
  expect(params.loopEnd).toBeCloseTo(0.75, 3);
  await expect(page.getByText(/with the root note and the loop from the file/)).toBeVisible();

  await act(page, 'Told.wav', 'Chop into pads');
  await expect.poll(async () => (await patches(page)).at(-1)?.pads?.map((p) => +p.start.toFixed(3))).toEqual([0, 0.25, 0.5]);

  await page.getByRole('button', { name: 'Ignore it' }).click();
  await expect(page.getByRole('button', { name: 'Use it' })).toBeVisible();
  await act(page, 'Told.wav', 'Open in sampler');
  await expect.poll(async () => (await patches(page)).filter((x) => x.type === 'sampler').length).toBe(2);
  expect((await patches(page)).at(-1)!.params).toMatchObject({ root: 60, loop: 0 });
});

test('a loop is added in the tempo of the song as one step, and as it is when that is turned off', async ({ page }) => {
  await withSound(page, 'Loop.wav', true);
  await act(page, 'Loop.wav', 'Add to timeline');
  await expect.poll(async () => (await kept(page)).clips.length).toBe(1);
  const song = await kept(page), clip = song.clips[0];
  expect(song.bpm).not.toBe(100);
  expect(clip.length).toBeCloseTo((8 * 60) / song.bpm, 3);
  expect(clip.stretch).toBe(1);
  await expect(page.getByText(`from 100 to ${song.bpm} BPM`)).toBeVisible();
  // The file that was imported is still there beside the copy.
  await expect(page.getByRole('button', { name: 'Play Loop.wav', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Play Loop (${song.bpm} BPM).wav` })).toBeVisible();
  await page.locator('.topbar').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => { const s = await kept(page); return [s.clips.length, s.tracks.length]; }).toEqual([0, song.tracks.length - 1]);

  await page.getByRole('switch', { name: 'In time with the song' }).click();
  await act(page, 'Loop.wav', 'Add to timeline');
  await expect.poll(async () => (await kept(page)).clips.map((c) => +c.length.toFixed(2))).toEqual([4.8]);
  // The choice is kept.
  await page.reload();
  await expect(page.getByRole('region', { name: 'Arrangement' })).toBeVisible();
  await page.keyboard.press('b');
  await expect(page.getByRole('switch', { name: 'In time with the song' })).not.toBeChecked();
});

test('the pads of a chopped loop are brought to the tempo of the song, and back with one undo', async ({ page }) => {
  await withSound(page, 'Loop.wav', true);
  await act(page, 'Loop.wav', 'Chop into pads');
  await expect(page.getByRole('region', { name: 'Pads editor' })).toBeVisible();
  const pads = async () => (await patches(page)).at(-1)!.pads;
  await expect.poll(async () => (await pads()).length).toBe(3);
  const before = await pads();
  await page.getByRole('button', { name: 'Instrument menu' }).click();
  await page.getByRole('menuitem', { name: /Match the tempo of the song/ }).click();
  await expect.poll(async () => (await pads())[0].sound).not.toBe(before[0].sound);
  const after = await pads();
  expect(new Set(after.map((p) => p.sound)).size).toBe(1);
  expect(after.map((p) => [p.start, p.end])).toEqual(before.map((p) => [p.start, p.end]));
  await page.getByRole('button', { name: 'Instrument menu' }).click();
  await expect(page.getByRole('menuitem', { name: /Match the tempo of the song/ })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.locator('.topbar').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await pads())[0].sound).toBe(before[0].sound);
});

interface Full extends Song { patterns: { name: string }[]; blocks: { start: number }[]; sections: { notes: Record<string, { pitch: number; start: number }[]> }[] }
const full = async (page: Page) => (await kept(page)) as Full;
const search = (page: Page) => page.getByLabel('Search your sounds');
const loops = (page: Page) => page.locator('[data-loop]');

test('the starter library is there without a file: found, marked, heard, and added as a pattern or as notes', async ({ page }) => {
  const errors: string[] = [], asked: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openStudio(page, { mode: 'studio', editor: 'sampler', pane: 'editor' });
  await page.keyboard.press('b');
  await expect(page.getByText('Your recordings and the audio files you import live here.')).toBeVisible();
  expect(await loops(page).count()).toBeGreaterThan(50);

  // By kind and style, by tempo, by key: the song is in C major, so its loops are.
  await search(page).fill('house bass');
  await expect(loops(page)).toHaveCount(1);
  await search(page).fill('drums 120-126');
  await expect(page.getByRole('button', { name: 'Play Classic house' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Dusty boom bap' })).toHaveCount(0);
  await search(page).fill('c major bass');
  expect(await loops(page).count()).toBeGreaterThan(5);
  await search(page).fill('f# minor bass');
  await expect(page.getByText('No sound fits.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all' }).click();
  await page.getByRole('button', { name: 'Fits this song' }).click();
  await expect(page.getByRole('button', { name: 'Play Straight pop beat' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Trap rolls' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Fits this song' }).click();

  // Heard, and stopped. No recording is fetched for it; the piano belongs to the song.
  page.on('request', (r) => { if (/\.(wav|mp3|ogg|flac|m4a|aac)$/.test(r.url()) && !r.url().includes('/samples/piano/')) asked.push(r.url()); });
  await page.getByRole('button', { name: 'Play Straight pop beat' }).click();
  await expect(page.getByRole('button', { name: 'Stop Straight pop beat' })).toBeVisible();
  await page.getByRole('button', { name: 'Stop Straight pop beat' }).click();
  await expect(page.getByRole('button', { name: 'Play Straight pop beat' })).toBeVisible();
  expect(asked).toEqual([]);

  // A favourite, and what was used, survive a reload.
  await page.getByRole('button', { name: 'Favourite, Pop roots' }).click();
  await act(page, 'Straight pop beat', 'Add as a pattern');
  await expect.poll(async () => (await full(page)).blocks.length).toBe(1);
  await act(page, 'Pop roots', 'Add as notes');
  const added = async () => { const s = await full(page), t = s.tracks.at(-1)!; return s.sections.flatMap((x) => Object.entries(x.notes)).filter(([, n]) => n.length).length && t.name; };
  await expect.poll(added).toBe('Pop roots');
  expect((await full(page)).clips).toEqual([]);
  await page.locator('.topbar').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await full(page)).tracks.length).toBe(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => { const s = await full(page); return [s.tracks.length, s.blocks.length, s.patterns.length]; }).toEqual([1, 0, 0]);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Arrangement' })).toBeVisible();
  await page.keyboard.press('b');
  await page.getByRole('button', { name: 'Favourites' }).click();
  await expect(loops(page).locator('[data-part="name"] > span')).toHaveText(['Pop roots']);
  await page.getByRole('button', { name: 'Favourites' }).click();
  await page.getByLabel('Order').selectOption('used');
  await expect(loops(page).locator('[data-part="name"] > span')).toHaveText(['Pop roots', 'Straight pop beat']);
  expect(errors).toEqual([]);
});

/** Drag with the pointer, as a hand does. */
async function drag(page: Page, from: ReturnType<Page['locator']>, x: number, y: number) {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + 60, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 80, a.y + a.height / 2 + 6, { steps: 3 });
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
}
test('a loop is dragged to a bar of the timeline as notes, past the sections as audio, and onto a pad', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'sampler', pane: 'editor' });
  await page.keyboard.press('b');
  const row = (id: string) => page.locator(`[data-loop="${id}"] .snd-row`), lanes = (await page.locator('.arr-lanes').boundingBox())!;
  // The new song has one section of four bars, which the timeline is fitted to.
  await search(page).fill('pop');
  await drag(page, row('d-pop'), lanes.x + 335, lanes.y + 60);
  await expect.poll(async () => (await full(page)).blocks.map((b) => b.start)).toEqual([3840]);
  expect((await full(page)).tracks.at(-1)).toMatchObject({ name: 'Straight pop beat', kind: 'drum' });
  await drag(page, row('b-pop'), lanes.x + 645, lanes.y + 60);
  await expect.poll(async () => (await full(page)).clips.length).toBe(1);
  const song = await full(page);
  expect(song.clips[0].start).toBeGreaterThanOrEqual(1920 * 4);
  expect(song.clips[0].length).toBeCloseTo((16 * 60) / song.bpm, 3);
  await expect(page.getByText(/as audio, because there is no section there/)).toBeVisible();

  await page.getByRole('button', { name: 'Empty pads' }).click();
  await expect(page.getByRole('region', { name: 'Pads editor' })).toBeVisible();
  await search(page).fill('trap clap');
  const pad = (await page.getByRole('button', { name: /^Pad 2\b/ }).boundingBox())!;
  await drag(page, row('s-clap'), pad.x + pad.width / 2, pad.y + pad.height / 2);
  await expect.poll(async () => (await patches(page)).at(-1)!.pads.map((p) => p.sound.slice(0, 6))).toEqual(['asset:']);
  await search(page).fill('');
  await expect(page.getByRole('button', { name: 'Play Trap clap.wav' })).toBeVisible();
});

test('a loop of the starter library is opened in the sampler and chopped from its menu', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'sampler', pane: 'editor' });
  await page.keyboard.press('b');
  await act(page, 'Dusty boom bap', 'Chop into pads');
  await expect.poll(async () => (await kept(page)).tracks.at(-1)?.patch?.pads?.length ?? 0).toBeGreaterThan(3);
  await act(page, 'Deep kick', 'Open in sampler');
  await expect.poll(async () => (await patches(page)).at(-1)?.sound).toMatch(/^asset:/);
});
