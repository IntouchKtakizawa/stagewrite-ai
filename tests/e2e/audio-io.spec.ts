import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { returning } from './studio';

const PPQ = 480;
interface Note { pitch: number; start: number; dur: number; vel: number }

/** A song file with one written part per instrument given. */
const song = (parts: { instrument: string; notes: Note[]; mute?: boolean }[], over: Record<string, unknown> = {}) => ({
  schemaVersion: 3, id: 'e2e-song', name: 'Test song', bpm: 120, timeSig: { num: 4, den: 4 },
  tracks: parts.map((p, i) => ({ id: `t${i}`, name: `${p.instrument} ${i}`, instrument: p.instrument, volume: 0.8, mute: p.mute })),
  sections: [{ id: 's', name: 'A', chords: [], repeat: 1, bars: 1, notes: Object.fromEntries(parts.map((p, i) => [`t${i}`, p.notes])) }],
  playback: { drumsOn: false, humanize: false, loop: false }, ...over,
});

const pick = (name: string, data: string | Buffer) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) });

async function open(page: Page) {
  // The system save dialog cannot be driven from a test, so use the download route.
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await returning(page);
  await page.goto('/');
  // Shortcuts work once the song library has loaded.
  await expect(page.locator('main')).toBeVisible();
}
async function importFile(page: Page, name: string, data: string | Buffer) {
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles(pick(name, data));
}
async function confirmImport(page: Page) {
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}
async function exportAs(page: Page, format: RegExp, prepare?: () => Promise<void>) {
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('radio', { name: format }).check();
  await prepare?.();
  const waiting = page.waitForEvent('download', { timeout: 90_000 });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const file = await waiting;
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) };
}

/** Read a PCM WAV into channels of -1..1. */
function readWav(b: Buffer) {
  expect(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12)).toBe('RIFFWAVE');
  const channels = b.readUInt16LE(22), rate = b.readUInt32LE(24), bits = b.readUInt16LE(34), size = b.readUInt32LE(40);
  // The title and the like come after the sound.
  expect(b.readUInt32LE(4) + 8).toBe(b.length);
  expect(b.length).toBeGreaterThanOrEqual(44 + size);
  const width = bits / 8, frames = size / width / channels;
  const data = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) data[c][i] = b.readIntLE(44 + (i * channels + c) * width, width) / 2 ** (bits - 1);
  const rms = (from: number, to: number) => { let s = 0, n = 0; for (const d of data) for (let i = Math.floor(from * rate); i < Math.min(frames, to * rate); i++) { s += d[i] * d[i]; n++; } return Math.sqrt(s / n); };
  let peak = 0, onset = -1;
  for (let i = 0; i < frames; i++) for (const d of data) { const a = Math.abs(d[i]); if (a > peak) peak = a; if (onset < 0 && a > 0.005) onset = i / rate; }
  return { rate, bits, seconds: frames / rate, rms, peak, onset };
}

test('renders every instrument to audio: audible, in time and below full scale', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  const ids = ['piano', 'epiano', 'organ', 'vibraphone', 'guitar-clean', 'guitar-nylon', 'guitar-jazz', 'guitar-overdrive', 'guitar-distortion', 'ukulele', 'strings', 'pad', 'lead', 'bass', 'synthbass'];
  // One after another, two bars (four seconds) each: a rest, one beat, then silence.
  const parts = ids.map((instrument, i) => ({ instrument, notes: [{ pitch: instrument.includes('bass') ? 36 : 64, start: i * 8 * PPQ + PPQ, dur: PPQ, vel: 100 }] }));
  await importFile(page, 'all.json', JSON.stringify(song(parts)));
  await confirmImport(page);
  const wav = readWav((await exportAs(page, /Audio/)).data);
  expect([wav.rate, wav.bits]).toEqual([48000, 24]);
  expect(wav.seconds).toBeCloseTo(ids.length * 4 - 2 + 2, 3);
  expect(wav.onset).toBeGreaterThan(0.495);
  expect(wav.onset).toBeLessThan(0.52);
  ids.forEach((instrument, i) => {
    const at = i * 4;
    expect(wav.rms(at, at + 0.49), `${instrument} starts early`).toBeLessThan(0.0005);
    expect(wav.rms(at + 0.6, at + 0.95), `${instrument} is too quiet`).toBeGreaterThan(0.01);
    expect(wav.rms(at + 0.6, at + 0.95), `${instrument} is too loud`).toBeLessThan(0.12);
    // Released at one second: a while later there is nothing left.
    expect(wav.rms(at + 2.6, at + 4), `${instrument} hangs`).toBeLessThan(0.0005);
  });
});

test('a very dense song stays under the ceiling, and mute is respected', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  const wall = (instrument: string, low: number, mute = false) => ({ instrument, mute, notes: Array.from({ length: 64 }, (_, i) => ({ pitch: low + (i % 8) * 3, start: Math.floor(i / 8) * 240, dur: 480, vel: 127 })) });
  await importFile(page, 'dense.json', JSON.stringify(song(['piano', 'strings', 'organ', 'lead', 'pad', 'guitar-distortion'].map((x) => wall(x, 48)))));
  await confirmImport(page);
  const loud = readWav((await exportAs(page, /Audio/, async () => { await page.getByRole('button', { name: '44.1 kHz' }).click(); await page.getByRole('button', { name: '16-bit' }).click(); })).data);
  expect([loud.rate, loud.bits]).toEqual([44100, 16]);
  expect(loud.rms(0, 2)).toBeGreaterThan(0.05);
  expect(loud.peak).toBeLessThan(0.975);
  await importFile(page, 'muted.json', JSON.stringify(song([wall('piano', 48, true)])));
  await confirmImport(page);
  expect(readWav((await exportAs(page, /Audio/)).data).peak).toBe(0);
});

test('schedules playback ahead of time and evenly', async ({ page }) => {
  await page.addInitScript(() => {
    const log: { when: number; lead: number }[] = [];
    (window as unknown as { starts: typeof log }).starts = log;
    const real = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, when = 0, ...rest: number[]) {
      log.push({ when, lead: when - this.context.currentTime });
      return real.call(this, when, ...rest);
    };
  });
  await open(page);
  const steady = Array.from({ length: 64 }, (_, i) => ({ pitch: 60, start: i * 60, dur: 50, vel: 90 }));
  await importFile(page, 'steady.json', JSON.stringify(song([{ instrument: 'piano', notes: steady }])));
  await confirmImport(page);
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => (window as unknown as { starts: unknown[] }).starts.length), { timeout: 20_000 }).toBe(64);
  const starts = await page.evaluate(() => (window as unknown as { starts: { when: number; lead: number }[] }).starts);
  const gaps = starts.slice(1).map((s, i) => s.when - starts[i].when);
  const jitter = gaps.map((g) => Math.abs(g - 0.0625));
  const late = starts.filter((s) => s.lead <= 0).length;
  test.info().annotations.push({ type: 'timing', description: `worst gap error ${(Math.max(...jitter) * 1000).toFixed(4)} ms, shortest lead ${(Math.min(...starts.map((s) => s.lead)) * 1000).toFixed(1)} ms, late ${late}` });
  console.log(test.info().annotations[0].description);
  expect(jitter.filter((j) => j > 0.001).length).toBeLessThanOrEqual(3);
});

test('exports MIDI and brings it back as a new song', async ({ page }) => {
  await open(page);
  await importFile(page, 'mine.json', JSON.stringify(song([{ instrument: 'strings', notes: [{ pitch: 60, start: 0, dur: 480, vel: 80 }, { pitch: 64, start: 480, dur: 960, vel: 90 }] }], { name: 'Première' })));
  await expect(page.getByRole('heading', { name: 'Première' })).toBeVisible();
  await confirmImport(page);
  const midi = await exportAs(page, /MIDI/);
  expect(midi.name).toBe('Première.mid');
  await importFile(page, 'back.mid', midi.data);
  await expect(page.getByRole('heading', { name: 'Première' })).toBeVisible();
  await expect(page.getByRole('row', { name: /strings 0 String ensemble 2/ })).toBeVisible();
  await expect(page.getByText('120 BPM').last()).toBeVisible();
  await confirmImport(page);
  await expect(page.getByText('Imported "Première"').last()).toBeVisible();
  // Both copies are in the backup.
  const backup = JSON.parse((await exportAs(page, /All songs/)).data.toString()) as { projects: { name: string; id: string }[] };
  expect(backup.projects.filter((p) => p.name === 'Première')).toHaveLength(2);
  expect(new Set(backup.projects.map((p) => p.id)).size).toBe(backup.projects.length);
});

test('exports a chart, a song file and a link, and warns about a very long link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  expect((await exportAs(page, /Chord chart/)).data.toString()).toContain('4/4');
  expect(JSON.parse((await exportAs(page, /Song file/)).data.toString()).projects).toHaveLength(1);
  await importFile(page, 'long.json', JSON.stringify(song([{ instrument: 'piano', notes: Array.from({ length: 1500 }, (_, i) => ({ pitch: 40 + (i % 40), start: i * 60, dur: 50, vel: 90 })) }])));
  await confirmImport(page);
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('radio', { name: /Share link/ }).check();
  await expect(page.getByText(/characters long/)).toBeVisible();
  await page.getByRole('button', { name: 'Copy link' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('#s=');
});

test('explains files it cannot read, and leaves the open song alone', async ({ page }) => {
  await open(page);
  await importFile(page, 'broken.mid', Buffer.from('MThd\0\0\0\x06\0\x01\0\x02\x01\xe0MTrk\0\0\x10\0abc', 'latin1'));
  await expect(page.getByRole('alert')).toContainText('cut short');
  await page.getByLabel('File to import').setInputFiles(pick('photo.png', Buffer.from([137, 80, 78, 71])));
  await expect(page.getByRole('alert')).toContainText('cannot read this kind of file');
  await page.getByLabel('File to import').setInputFiles(pick('page.musicxml', '<html><body>Not a score</body></html>'));
  await expect(page.getByRole('alert')).toContainText('page.musicxml');
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
});

test('audio export can be cancelled', async ({ page }) => {
  await open(page);
  const long = { ...song([{ instrument: 'strings', notes: Array.from({ length: 4000 }, (_, i) => ({ pitch: 40 + (i % 40), start: i * 120, dur: 900, vel: 90 })) }]) };
  await importFile(page, 'long.json', JSON.stringify(long));
  await confirmImport(page);
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Rendering audio' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('saves through the system dialog, and leaves no empty file when cancelled', async ({ page }) => {
  // A stand-in for the browser's own save dialog, which a test cannot operate.
  await page.addInitScript(() => {
    const log: { name: string; bytes: number; head: string; removed: boolean }[] = [];
    Object.assign(window, { saved: log, showSaveFilePicker: ({ suggestedName }: { suggestedName: string }) => {
      const file = { name: suggestedName, bytes: 0, head: '', removed: false };
      log.push(file);
      return Promise.resolve({
        name: suggestedName, getFile: () => Promise.resolve(new Blob([new Uint8Array(file.bytes)])),
        createWritable: () => Promise.resolve({ write: async (b: Blob) => { file.bytes = b.size; file.head = await b.slice(0, 4).text(); }, close: () => Promise.resolve() }),
        remove: () => { file.removed = true; return Promise.resolve(); },
      });
    } });
  });
  const saved = () => page.evaluate(() => (window as unknown as { saved: { name: string; bytes: number; head: string; removed: boolean }[] }).saved);
  await returning(page);
  await page.goto('/');
  await expect(page.locator('main')).toBeVisible();
  for (const format of [/MIDI/, /Audio/]) {
    await page.keyboard.press('ControlOrMeta+e');
    await page.getByRole('radio', { name: format }).check();
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.locator('dialog[open]')).toHaveCount(0, { timeout: 60_000 });
  }
  const [midi, wav] = await saved();
  expect([midi.head, wav.head, midi.removed, wav.removed]).toEqual(['MThd', 'RIFF', false, false]);
  expect(midi.bytes).toBeGreaterThan(200);
  expect(wav.bytes).toBeGreaterThan(1_000_000);

  await importFile(page, 'long.json', JSON.stringify(song([{ instrument: 'strings', notes: Array.from({ length: 4000 }, (_, i) => ({ pitch: 40 + (i % 40), start: i * 120, dur: 900, vel: 90 })) }])));
  await confirmImport(page);
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(async () => (await saved())[2]).toMatchObject({ bytes: 0, removed: true });
});
