// Whole pieces of work, from the first file to the finished one, as a person does them in the built app.
// What comes out is measured. The microphone is the browser's stand-in, which beeps.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { storedSong } from './song';
import { openStudio } from './studio';

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } });

const RATE = 48000, PPQ = 480;
interface Clip { id: string; name: string; trackId: string; start: number; length: number; stretch: number }
interface Song {
  bpm: number; clips: Clip[]; automation: { channel: string; target: string; points: { tick: number; value: number }[] }[];
  tracks: { id: string; name: string; patch: { type: string; pads: unknown[] } | null }[]; sections: { notes: Record<string, { pitch: number; start: number }[]> }[];
  strips: Record<string, { inserts: { type: string; on: boolean }[] }>;
}
const song = (page: Page) => storedSong<Song>(page, { clips: [], tracks: [], sections: [], automation: [], strips: {} });
const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

/** A WAV of what `f` gives at each moment, 16-bit mono. */
function wav(seconds: number, f: (t: number) => number): Buffer {
  const n = Math.round(RATE * seconds), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(32000 * f(i / RATE)), 44 + i * 2);
  return b;
}
const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'audio/wav', buffer });
const sine = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);

async function studio(browser: Browser, editor = 'mixer') {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'] })).newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await openStudio(page, { mode: 'studio', editor, pane: 'editor' });
  return { page, errors };
}
test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

/** Bring sound files into the open song. */
async function bring(page: Page, files: Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0]) {
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles(files);
  await page.getByRole('button', { name: 'This song' }).click();
  await page.getByRole('button', { name: /^Import( \d+ files)?$/ }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}
async function exportAs(page: Page, format: RegExp, prepare?: () => Promise<unknown>) {
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('radio', { name: format }).check();
  await prepare?.();
  const waiting = page.waitForEvent('download', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const d = await waiting;
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  return { name: d.suggestedFilename(), data: await readFile((await d.path())!) };
}
/** The left side of the finished song. */
async function mixdown(page: Page) {
  const { data: b } = await exportAs(page, /Audio/, () => page.getByRole('button', { name: '32-bit float' }).click());
  expect([b.readUInt16LE(20), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt16LE(34)]).toEqual([3, 2, RATE, 32]);
  const at = b.indexOf('data') + 8;
  return Float32Array.from({ length: Math.floor((b.length - at) / 8) }, (_, i) => b.readFloatLE(at + i * 8));
}
/** How much of one frequency there is between two times. */
function tone(y: Float32Array, hz: number, from = 0, to = y.length / RATE) {
  let re = 0, im = 0;
  const a = Math.round(from * RATE), b = Math.min(y.length, Math.round(to * RATE));
  for (let i = a; i < b; i++) { const w = (2 * Math.PI * hz * i) / RATE; re += y[i] * Math.cos(w); im += y[i] * Math.sin(w); }
  return (2 * Math.hypot(re, im)) / (b - a);
}
const loud = (y: Float32Array, from = 0, to = y.length / RATE) => { let s = 0; const a = Math.round(from * RATE), b = Math.round(to * RATE); for (let i = a; i < b; i++) s += y[i] * y[i]; return Math.sqrt(s / (b - a)); };
const apart = (a: Float32Array, b: Float32Array) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - (b[i] ?? 0))), 0);

async function effect(page: Page, channel: string, name: string) {
  await page.getByRole('button', { name: `Add an effect to ${channel}`, exact: true }).click();
  await page.getByRole('combobox', { name: 'Search effects' }).or(page.getByRole('searchbox', { name: 'Search effects' })).last().fill(name);
  await page.keyboard.press('Enter');
  await expect(page.locator('.fx-panel').getByRole('heading', { name })).toBeVisible();
}
/** Nothing but what this test adds is to be heard. */
const muteBand = async (page: Page) => { for (const c of ['Chords', 'Bass', 'Drums']) await page.locator('.arr-head').getByRole('button', { name: `Mute ${c}` }).click(); };
async function record(page: Page, ms: number) {
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect(page.locator('.arr-live')).toBeVisible();
  await page.waitForTimeout(ms);
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect(page.locator('.arr-live')).toHaveCount(0);
}
const saved = (page: Page) => expect(page.getByText('Saved', { exact: true })).toBeVisible();

for (const type of ['mp3', 'm4a', 'aac', 'flac', 'ogg', 'aiff']) {
  test(`a beat comes in from ${type}`, async ({ browser }) => {
    const { page, errors } = await studio(browser);
    await muteBand(page);
    await bring(page, fixture(`beat.${type}`));
    await expect.poll(async () => (await song(page)).clips?.length).toBe(1);
    // Some formats put a moment of silence around the sound.
    expect(Math.abs((await song(page)).clips[0].length - 4)).toBeLessThan(0.12);
    const y = await mixdown(page);
    expect(tone(y, 90, 0, 3.9)).toBeGreaterThan(5 * tone(y, 400, 0, 3.9));
    expect(tone(y, 2400, 0, 3.9)).toBeGreaterThan(3 * tone(y, 5000, 0, 3.9));
    expect(errors).toEqual([]);
  });
}

test('A: a singer records over a beat, adds effects, comes back to it and exports', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, errors } = await studio(browser);
  await muteBand(page);
  await bring(page, fixture('beat.mp3'));
  await record(page, 3500);
  await expect.poll(async () => (await song(page)).clips.length).toBe(2);
  const beat = (await song(page)).tracks.find((t) => /beat/i.test(t.name))!.name, voice = (await song(page)).tracks.at(-1)!.name;
  const before = await mixdown(page);
  await effect(page, voice, 'Compressor'); await effect(page, voice, 'Reverb');
  await saved(page);
  const now = await song(page), strip = now.strips[now.tracks.at(-1)!.id];
  expect(strip.inserts.map((i) => i.type)).toEqual(['compressor', 'reverb']);
  await page.reload();
  await expect(page.locator('.arr-clip')).toHaveCount(2);
  const after = await mixdown(page);
  expect(apart(before, after)).toBeGreaterThan(0.01);
  // The beat is there, and with it silent the voice is left.
  expect(tone(after, 90, 0, 3.9)).toBeGreaterThan(0.01);
  await page.locator('.arr-head').getByRole('button', { name: `Mute ${beat}`, exact: true }).click();
  const alone = await mixdown(page);
  expect(tone(alone, 90, 0, 3.4)).toBeLessThan(tone(after, 90, 0, 3.4) / 10); expect(loud(alone, 0, 3.4)).toBeGreaterThan(0.002);
  expect(errors).toEqual([]);
});

test('B: a producer cuts a record into sixteen, plays it anew and places it in the song', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, errors } = await studio(browser, 'sampler');
  await muteBand(page);
  // Each sixteenth of the record has a pitch of its own.
  await page.getByLabel('Choose a file: audio file').setInputFiles(file('Old record.wav', wav(4, (t) => { const n = Math.floor(t * 4), into = t % 0.25; return 0.6 * sine(300 + 100 * n, t) * Math.min(1, into * 400, (0.25 - into) * 400); })));
  await page.getByRole('button', { name: 'Cut into pads' }).click();
  await page.getByRole('combobox', { name: 'Cut', exact: true }).selectOption('parts');
  await page.getByRole('combobox', { name: 'Parts' }).selectOption('16');
  await page.getByRole('button', { name: 'Cut into 16' }).click();
  await expect(page.getByRole('button', { name: /^Pad \d+, Slice/ })).toHaveCount(16);
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await page.keyboard.press('Space');
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Pad 1, Slice 1', exact: true }).focus();
  for (const k of ['Digit1', 'Digit2', 'KeyV']) { await page.keyboard.down(k); await page.waitForTimeout(220); await page.keyboard.up(k); await page.waitForTimeout(120); }
  await page.getByRole('button', { name: 'Recording is on' }).click();
  await page.keyboard.press('Space');
  const played = async () => { const s = await song(page), t = s.tracks.findLast((x) => x.patch)!; return s.sections.flatMap((x) => x.notes[t.id] ?? []).sort((a, b) => a.start - b.start); };
  await expect.poll(async () => (await played()).map((n) => n.pitch)).toEqual([36, 37, 51]);
  const y = await mixdown(page), bpm = (await song(page)).bpm, second = (tick: number) => (tick / PPQ) * (60 / bpm);
  const notes = await played();
  // Every hit sounds in its place with the slice it stands for: the first, the second and the last.
  [300, 400, 1800].forEach((hz, i) => { const t = second(notes[i].start); for (const other of [300, 400, 1800]) if (other !== hz) expect(tone(y, hz, t + 0.02, t + 0.12)).toBeGreaterThan(4 * tone(y, other, t + 0.02, t + 0.12)); });
  expect(errors).toEqual([]);
});

test('C: a remix of three parts is brought to the tempo of the song, treated, automated and exported', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, errors } = await studio(browser);
  await muteBand(page);
  // Eight beats at 90 BPM; the song goes at 104.
  const beats = (hz: number) => wav(8 * (60 / 90), (t) => { const x = t % (60 / 90); return 0.7 * sine(hz, x) * Math.exp(-x * 14); });
  await bring(page, [file('Low 90 bpm.wav', beats(110)), file('Middle 90 bpm.wav', beats(700)), file('High 90 bpm.wav', beats(2500))]);
  await expect.poll(async () => (await song(page)).clips.length).toBe(3);
  for (let i = 0; i < 3; i++) {
    await page.locator('.arr-clip').nth(i).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Match the tempo of the song' }).click();
    await expect.poll(async () => (await song(page)).clips.filter((c) => Math.abs(c.stretch - 90 / 104) < 0.01).length, { timeout: 20_000 }).toBe(i + 1);
  }
  const parts = (await song(page)).tracks.filter((t) => /90/.test(t.name)).map((t) => t.name);
  await effect(page, parts[2], 'Stereo delay');
  // The low part fades away.
  await page.getByRole('button', { name: 'Show automation' }).click();
  const line = page.getByRole('slider', { name: new RegExp(`^Volume automation of ${parts[0]}`) });
  await line.scrollIntoViewIfNeeded();
  const r = (await line.boundingBox())!;
  await page.mouse.click(r.x + r.width * 0.3, r.y + r.height - 8);
  await expect.poll(async () => (await song(page)).automation[0]?.points.length).toBe(2);
  const down = (await song(page)).automation[0].points[1], bpm = (await song(page)).bpm, at = (down.tick / PPQ) * (60 / bpm);
  const y = await mixdown(page), beat = 60 / bpm;
  // The hits are on the beats of the song now.
  for (let i = 1; i < 8; i++) expect(loud(y, i * beat, i * beat + 0.1), `beat ${i + 1}`).toBeGreaterThan(1.5 * loud(y, i * beat - 0.12, i * beat - 0.02));
  const last = Math.min(7, Math.ceil(at / beat)) * beat;
  expect(tone(y, 110, last, last + 0.2)).toBeLessThan(tone(y, 110, 0, 0.2) / 5);
  expect(tone(y, 700, last, last + 0.2)).toBeGreaterThan(tone(y, 700, 0, 0.2) / 2);
  expect(errors).toEqual([]);
});

test('D: a recording becomes an instrument, plays a melody and is kept as a preset', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, errors } = await studio(browser);
  await muteBand(page);
  await record(page, 2500);
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  await page.locator('.arr-clip').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open in sampler' }).click();
  const editor = page.getByRole('region', { name: 'Sampler editor' });
  await expect(editor).toBeVisible();
  // The take begins with silence that is longer than a short note.
  await editor.getByRole('button', { name: 'One shot', exact: true }).click();
  await editor.getByRole('button', { name: 'Instrument menu' }).click();
  await page.getByRole('menuitem', { name: 'Save as an instrument…' }).click();
  await page.getByLabel('Name', { exact: true }).fill('My beep');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved “My beep” in your instruments')).toBeVisible();
  // A melody, written in the piano roll of the new track.
  const track = (await song(page)).tracks.at(-1)!;
  await page.getByRole('tab', { name: 'Piano roll' }).click();
  const grid = page.locator('.pr-grid, .roll-grid, [data-roll-grid]').first(), r = (await grid.boundingBox())!;
  for (const [x, y] of [[0.05, 0.3], [0.2, 0.45], [0.35, 0.2]]) await page.mouse.dblclick(r.x + r.width * x, r.y + r.height * y);
  await expect.poll(async () => (await song(page)).sections.flatMap((s) => s.notes[track.id] ?? []).length).toBe(3);
  const clipTrack = (await song(page)).tracks.at(-2)!.name;
  await page.locator('.arr-head').getByRole('button', { name: `Mute ${clipTrack}`, exact: true }).click();
  expect(loud(await mixdown(page))).toBeGreaterThan(0.0005);
  // The preset is there for another song too.
  await saved(page);
  await page.reload();
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  expect((await song(page)).tracks.at(-1)!.patch!.type).toBe('sampler');
  expect(errors).toEqual([]);
});

test('E: a package carries recordings, pads, effects and automation to another device, and sounds the same', async ({ browser }) => {
  test.setTimeout(120_000);
  const { page: one } = await studio(browser, 'sampler');
  await muteBand(one);
  await one.getByLabel('Choose a file: audio file').setInputFiles(file('Hits.wav', wav(2, (t) => 0.6 * sine(500 + 200 * Math.floor(t * 2), t) * Math.exp(-(t % 0.5) * 6))));
  await one.getByRole('button', { name: 'Cut into pads' }).click();
  await one.getByRole('combobox', { name: 'Cut', exact: true }).selectOption('parts');
  await one.getByRole('combobox', { name: 'Parts' }).selectOption('16');
  await one.getByRole('button', { name: 'Cut into 16' }).click();
  await one.getByRole('button', { name: 'Record', exact: true }).click();
  await one.keyboard.press('Space');
  await one.waitForTimeout(500);
  await one.getByRole('button', { name: 'Pad 1, Slice 1', exact: true }).focus();
  for (const k of ['Digit1', 'KeyQ']) { await one.keyboard.down(k); await one.waitForTimeout(150); await one.keyboard.up(k); await one.waitForTimeout(100); }
  await one.getByRole('button', { name: 'Recording is on' }).click();
  await one.keyboard.press('Space');
  await bring(one, fixture('beat.flac'));
  await one.getByRole('tab', { name: 'Mixer' }).click();
  await saved(one);
  const beat = (await song(one)).tracks.find((t) => /beat/i.test(t.name))!.name;
  await effect(one, beat, 'Vowel filter');
  await one.getByRole('button', { name: 'Show automation' }).click();
  await one.getByLabel(`Control to automate on ${beat}`).selectOption({ label: 'Pan' });
  await one.getByRole('slider', { name: new RegExp(`^Pan automation of ${beat}`) }).focus();
  await one.keyboard.press('Enter');
  await one.keyboard.press('Shift+ArrowUp');
  await saved(one);
  const sent = await song(one), before = await mixdown(one), pack = await exportAs(one, /Package/);
  expect(loud(before)).toBeGreaterThan(0.005);

  const { page: two, errors } = await studio(browser);
  await two.keyboard.press('ControlOrMeta+i');
  await two.getByLabel('File to import').setInputFiles({ name: pack.name, mimeType: 'application/octet-stream', buffer: pack.data });
  await expect(two.getByText('With 2 sound files')).toBeVisible();
  await two.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(two.locator('dialog[open]')).toHaveCount(0);
  await expect(two.getByText(/not on this device, so/)).toHaveCount(0);
  await saved(two);
  const got = await song(two);
  expect(got.tracks.map((t) => [t.name, t.patch?.type, t.patch?.pads?.length])).toEqual(sent.tracks.map((t) => [t.name, t.patch?.type, t.patch?.pads?.length]));
  expect(got.automation).toEqual(sent.automation); expect(got.strips).toEqual(sent.strips);
  const after = await mixdown(two);
  expect(after.length).toBe(before.length); expect(apart(before, after)).toBeLessThan(1e-4);
  expect(errors).toEqual([]);
});
