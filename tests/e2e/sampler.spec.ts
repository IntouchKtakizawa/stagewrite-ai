import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { axe, openStudio, overflow, weakControls } from './studio';

const RATE = 44100;
/** A beat at 120: a hit on every half beat, each at its own pitch, for four beats a bar. */
function beatWav(bars = 2, seed = 1): Buffer {
  const n = Math.round(bars * 2 * RATE), pcm = Buffer.alloc(44 + n * 2);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + n * 2, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(RATE, 24); pcm.writeUInt32LE(RATE * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(n * 2, 40);
  const step = RATE / 4;
  for (let i = 0; i < n; i++) {
    const hit = Math.floor(i / step), t = (i % step) / RATE, beat = hit % 2 === 0;
    const v = Math.cos(2 * Math.PI * (beat ? 90 + (hit % 4) * 60 : 2400 + seed) * t) * Math.exp(-t * (beat ? 18 : 60)) * (beat ? 0.85 : 0.3);
    pcm.writeInt16LE(Math.round(v * 32000), 44 + i * 2);
  }
  return pcm;
}
const file = (name: string, bars?: number, seed?: number) => ({ name, mimeType: 'audio/wav', buffer: beatWav(bars, seed) });

interface Song { tracks: { id: string; name: string; patch: { type: string; pads: { note: number; start: number; end: number; pitch: number; sound: string }[]; params: Record<string, number>; sound: string } | null }[]; sections: { notes: Record<string, { pitch: number; start: number }[]> }[] }
/** Between the journal and the database there can be a moment without the song. Ask again then, and do not wait for ever. */
const kept = async <T = Song>(page: Page): Promise<T> => {
  for (let i = 0; i < 5; i++) { const s = await Promise.race([storedSong<T>(page).catch(() => null), page.waitForTimeout(1000).then(() => null)]); if (s) return s; }
  throw new Error('The song is not stored.');
};
const patchOf = async (page: Page) => (await kept(page)).tracks.findLast((t) => t.patch)!.patch!;
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

/** Import a file in the sampler and cut it into sixteen equal pads. */
async function chopped(page: Page, name = 'Dusty beat.wav') {
  await openStudio(page, { mode: 'studio', editor: 'sampler', pane: 'editor' });
  await page.getByLabel('Choose a file: audio file').setInputFiles(file(name));
  await page.getByRole('button', { name: 'Cut into pads' }).click();
  await expect(page.getByRole('region', { name: 'Pads editor' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Cut', exact: true }).selectOption('parts');
  await page.getByRole('combobox', { name: 'Parts' }).selectOption('16');
  await page.getByRole('button', { name: 'Cut into 16' }).click();
  await expect(page.getByRole('button', { name: /^Pad \d+, Slice/ })).toHaveCount(16);
}

test('a file is cut into sixteen pads, a cut is moved, and the sound is there after a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await chopped(page);
  await expect.poll(async () => (await patchOf(page)).pads.map((p) => p.note)).toEqual(Array.from({ length: 16 }, (_, i) => 36 + i));

  // Cut 5 lies between pads 4 and 5. Both follow it.
  await page.getByRole('button', { name: 'Pad 5, Slice 5' }).click();
  const cut = page.getByRole('slider', { name: 'Cut 5', exact: true }), box = (await cut.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 12, box.y + 60, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => { const { pads } = await patchOf(page); return pads[4].start > 0.2505 && pads[3].end === pads[4].start; }).toBe(true);
  const dragged = (await patchOf(page)).pads[4].start;
  await cut.press('ArrowRight');
  await expect.poll(async () => (await patchOf(page)).pads[4].start - dragged).toBeCloseTo(0.001 / 4, 5);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await patchOf(page)).pads[4].start).toBeCloseTo(0.25, 2);

  // The sound is in My Sounds, now and after a reload.
  await page.locator('.topbar').click({ position: { x: 5, y: 5 } });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('b');
  await expect(page.getByRole('button', { name: 'Play Dusty beat.wav' })).toBeVisible();
  await expect.poll(async () => page.locator('[data-sound] small').innerText()).toContain('≈ 120 BPM');
  await page.reload();
  await page.getByRole('region', { name: 'Arrangement' }).getByText('Dusty beat').first().click();
  await expect(page.getByRole('button', { name: 'Pad 16, Slice 16' })).toBeVisible();
  // The list is still open, as it was left.
  await expect(page.getByRole('button', { name: 'Play Dusty beat.wav' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('pads play by key only where they should, and a performance is recorded with undo', async ({ page }) => {
  await chopped(page);
  const pad = (n: number) => page.getByRole('button', { name: `Pad ${n}, Slice ${n}`, exact: true });
  await pad(1).focus();
  await page.keyboard.down('KeyQ');
  await expect(pad(5)).toHaveClass(/lit/);
  await page.keyboard.up('KeyQ');
  await expect(pad(5)).not.toHaveClass(/lit/);
  // 1 is a pad here, not the way to the chords.
  await page.keyboard.press('Digit1');
  await expect(page.getByRole('region', { name: 'Pads editor' })).toBeVisible();

  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await page.keyboard.press('Space');
  await page.waitForTimeout(500);
  await expect(page.getByRole('region', { name: 'Pads editor' })).toBeVisible();
  await pad(1).focus();
  for (const k of ['Digit1', 'Digit2', 'KeyV']) { await page.keyboard.down(k); await page.waitForTimeout(90); await page.keyboard.up(k); await page.waitForTimeout(60); }
  const notes = async () => { const s = await kept(page), t = s.tracks.findLast((x) => x.patch)!; return s.sections.flatMap((x) => x.notes[t.id] ?? []).map((n) => n.pitch).sort((a, b) => a - b); };
  await expect.poll(notes).toEqual([36, 37, 51]);
  // Each note lies where the song was when its pad was struck: in the order played, and not all in one place.
  const played = await (async () => { const song = await kept(page), t = song.tracks.findLast((x) => x.patch)!; return [36, 37, 51].map((p) => song.sections.flatMap((x) => x.notes[t.id] ?? []).find((n) => n.pitch === p)!.start); })();
  expect(played).toEqual([...played].sort((a, b) => a - b));
  expect(played[2]).toBeGreaterThan(played[0]);
  await page.getByRole('button', { name: 'Recording is on' }).click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(notes).toEqual([]);

  // Outside the sampler the same key is the app's again, unless pad play is on.
  await page.getByRole('button', { name: 'Pad play' }).click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Digit1');
  await expect(page.getByRole('region', { name: 'Pads editor' })).toBeVisible();
  await page.getByRole('button', { name: 'Pad play' }).click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Digit1');
  await expect(page.getByRole('region', { name: 'Pads editor' })).toHaveCount(0);
});

test('every way to cut works, and a slice becomes a sound of its own', async ({ page }) => {
  await chopped(page);
  const count = () => page.getByRole('button', { name: /^Pad \d+, Slice/ }).count();
  await page.getByRole('combobox', { name: 'Cut', exact: true }).selectOption('attacks');
  await page.getByRole('button', { name: 'Cut into 16' }).click();
  await expect.poll(async () => (await patchOf(page)).pads.every((p, i) => Math.abs(p.start - i / 16) * 4 < 0.006)).toBe(true);
  await page.getByRole('combobox', { name: 'Cut', exact: true }).selectOption('beats');
  await expect(page.getByText('Tempo, estimated')).toBeVisible();
  await page.getByRole('button', { name: 'Cut into 8' }).click();
  await expect.poll(count).toBe(8);
  await page.getByRole('button', { name: 'Cut this slice in two' }).click();
  await expect.poll(count).toBe(9);
  await expect.poll(async () => (await patchOf(page)).pads.map((p) => p.note)).toEqual([36, 37, 38, 39, 40, 41, 42, 43, 44]);
  await page.getByRole('slider', { name: 'Pitch' }).press('ArrowUp');
  await expect.poll(async () => (await patchOf(page)).pads[8].pitch).toBe(1);
  await page.getByRole('button', { name: 'Save as a new sound' }).click();
  await expect(page.getByText(/^Saved “Dusty beat/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.evaluate(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await page.getByRole('button', { name: 'Export as WAV' }).click();
  expect((await download).suggestedFilename()).toBe('Dusty beat Slice 9.wav');
});

test('a sound is played over the keyboard, saved as an instrument and loaded again', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'sampler', pane: 'editor' });
  await page.getByLabel('Choose a file: audio file').setInputFiles(file('Tone.wav'));
  await page.getByRole('button', { name: 'Play over the keyboard' }).click();
  const editor = page.getByRole('region', { name: 'Sampler editor' });
  await expect(editor).toBeVisible();
  await expect.poll(async () => Object.keys((await patchOf(page)).params).sort()).toEqual(['attack', 'decay', 'end', 'gain', 'glide', 'highpass', 'loop', 'loopEnd', 'loopStart', 'lowpass', 'oneShot', 'pan', 'release', 'reverse', 'root', 'start', 'sustain', 'tune', 'velocity', 'voices', 'xfade']);
  await editor.getByRole('button', { name: 'Loop', exact: true }).click();
  await expect(editor.getByRole('slider', { name: 'Loop end' })).toBeVisible();
  await editor.getByRole('slider', { name: 'End', exact: true }).press('Shift+ArrowLeft');
  await expect.poll(async () => { const { params } = await patchOf(page); return params.end < 1 && params.loopEnd === params.end; }).toBe(true);
  await editor.getByRole('button', { name: /^C4, root note/ }).press('Enter');
  await editor.getByRole('button', { name: 'Instrument menu' }).click();
  await page.getByRole('menuitem', { name: 'Save as an instrument…' }).click();
  await page.getByLabel('Name', { exact: true }).fill('My tone');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved “My tone” in your instruments')).toBeVisible();
  await editor.getByRole('button', { name: 'Reverse' }).click();
  await expect.poll(async () => (await patchOf(page)).params.reverse).toBe(1);
  await editor.getByRole('button', { name: 'Instrument menu' }).click();
  await page.getByRole('menuitem', { name: 'Load an instrument' }).click();
  await page.getByRole('menuitem', { name: /My tone/ }).click();
  await expect.poll(async () => (await patchOf(page)).params.reverse).toBe(0);
});

test('My Sounds sorts, corrects, recognises copies and never deletes what a song needs', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'chords', pane: 'editor' });
  await page.keyboard.press('b');
  const input = page.getByLabel('Import: audio file'), names = page.locator('[data-sound] [data-part="name"] > span');
  await expect(page.getByText('Your recordings and the audio files you import live here.', { exact: false })).toBeVisible();
  await input.setInputFiles([file('Beat one.wav', 2, 1), file('Vocal take.wav', 1, 40)]);
  await expect(names).toHaveCount(2);
  await input.setInputFiles(file('Copy of beat one.wav', 2, 1));
  await expect(page.getByText('“Beat one.wav” is already in your sounds', { exact: false })).toBeVisible();
  await expect(names).toHaveCount(2);
  await input.setInputFiles({ name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('not audio') });
  await expect(page.getByText('“broken.wav” was not imported.', { exact: false })).toBeVisible();

  await page.getByLabel('Category', { exact: true }).first().selectOption('Vocals');
  await expect(names).toHaveText(['Vocal take.wav']);
  await page.getByLabel('Category', { exact: true }).first().selectOption('');
  await page.getByLabel('Search your sounds').fill('beat');
  await expect(names).toHaveText(['Beat one.wav']);

  await names.first().click();
  await expect(page.getByText('Estimated', { exact: false }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Set the tempo to 60' }).click();
  await expect(page.locator('[data-sound] small').first()).toContainText('60 BPM');
  await expect(page.locator('[data-sound] small').first()).not.toContainText('≈ 60');
  await page.getByRole('button', { name: 'Favourite, Beat one.wav' }).click();
  await page.getByLabel('Search your sounds').fill('');
  await page.getByRole('button', { name: 'Favourites' }).click();
  await expect(names).toHaveText(['Beat one.wav']);
  await page.getByRole('button', { name: 'Folder actions' }).click();
  await page.getByRole('menuitem', { name: 'New folder…' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Crate');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('No sound fits.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all' }).click();

  const menu = async (name: string, item: string) => { await page.getByRole('button', { name: `Actions for ${name}` }).click(); await page.getByRole('menuitem', { name: item }).click(); };
  // As it is, so that the song uses this very file and not a copy in its own tempo.
  await page.getByRole('switch', { name: 'In time with the song' }).click();
  await menu('Beat one.wav', 'Add to timeline');
  await expect.poll(async () => (await kept<{ clips: unknown[] }>(page)).clips.length).toBe(1);
  await menu('Beat one.wav', 'Delete…');
  await expect(page.getByRole('dialog', { name: 'This sound is in use' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await menu('Vocal take.wav', 'Delete…');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(names).toHaveText(['Beat one.wav']);
  await menu('Beat one.wav', 'Chop into pads');
  await expect(page.getByRole('button', { name: 'Pad 16, Slice 16' })).toBeVisible();
  await menu('Beat one.wav', 'Open in sampler');
  await expect(page.getByRole('region', { name: 'Sampler editor' })).toBeVisible();
});

test('a file is dropped onto a pad', async ({ page }) => {
  await chopped(page);
  await page.getByRole('button', { name: 'Bank B' }).click();
  const data = await page.evaluateHandle((b64) => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'Clap.wav', { type: 'audio/wav' })); return d; }, beatWav(1, 9).toString('base64'));
  const pad = page.getByRole('button', { name: 'Pad 20, empty' });
  for (const type of ['dragenter', 'dragover', 'drop']) await pad.dispatchEvent(type, { dataTransfer: data });
  await expect(page.getByRole('button', { name: 'Pad 20, Clap' })).toBeVisible();
});

test('a sound is dragged onto a pad', async ({ page }) => {
  await chopped(page);
  await page.getByRole('button', { name: 'Bank B' }).click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('b');
  await page.locator('.snd-row').first().dragTo(page.getByRole('button', { name: 'Pad 18, empty' }));
  await expect(page.getByRole('button', { name: 'Pad 18, Dusty beat' })).toBeVisible();
  await expect.poll(async () => (await patchOf(page)).pads.at(-1)).toMatchObject({ note: 53, start: 0, end: 1 });
});

for (const theme of ['light', 'dark'] as const) {
  test(`the sampler and My Sounds are accessible, ${theme}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('sw2:theme', t), theme);
    await chopped(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press('b');
    await page.locator('[data-part="name"]').first().click();
    await expect(page.getByText('Used in:')).toBeVisible();
    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
    await shot(page, `pads-${theme}`);
    // Left out: the tabs of the browser belong to the shell, and hold a close button and, in the dark theme, a chosen tab that is too dark.
    expect(await axe(page)).toEqual([]);
    expect(await weakControls(page)).toEqual([]);
    await page.getByRole('button', { name: 'Actions for Dusty beat.wav' }).click();
    await page.getByRole('menuitem', { name: 'Open in sampler' }).click();
    await expect(page.getByRole('region', { name: 'Sampler editor' })).toBeVisible();
    await page.getByRole('region', { name: 'Sampler editor' }).getByRole('button', { name: 'Loop', exact: true }).click();
    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
    await shot(page, `keys-${theme}`);
    // Left out: the tabs of the browser belong to the shell, and hold a close button and, in the dark theme, a chosen tab that is too dark.
    expect(await axe(page)).toEqual([]);
    expect(await weakControls(page)).toEqual([]);
    expect(await overflow(page)).toBe(0);
  });
}

test('the sampler and My Sounds fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await chopped(page);
  expect(await overflow(page)).toBe(0);
  const pad = (await page.getByRole('button', { name: 'Pad 1, Slice 1', exact: true }).boundingBox())!;
  expect(Math.min(pad.width, pad.height)).toBeGreaterThanOrEqual(44);
  await shot(page, 'phone');
});
