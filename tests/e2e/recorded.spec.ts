// The recorded instruments as a person meets them: found in the browser, tried, put on a track, sent to
// someone else, and missing while there is no connection.
import { readFile } from 'node:fs/promises';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { returning } from './studio';

const ALL = [['Recorded electric piano', 'epiano'], ['Recorded clean guitar', 'guitar-electric'], ['Recorded acoustic kit', 'drums-acoustic'], ['Recorded claps and shaker', 'percussion']] as const;
type Ears = { heard: number };

/** A visitor of their own. What the page sends to the loudspeakers is listened to on the way. */
async function visitor(browser: Browser) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } }), page = await context.newPage();
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    const ears = ((window as unknown as { ears: Ears }).ears = { heard: 0 }), connect = AudioNode.prototype.connect as (...a: unknown[]) => unknown, seen = new WeakSet<BaseAudioContext>();
    AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
      if (a[0] instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const tap = this.context.createAnalyser(), x = new Float32Array(2048);
        connect.call(this, tap);
        if (!seen.has(this.context)) { seen.add(this.context); setInterval(() => { tap.getFloatTimeDomainData(x); for (const v of x) ears.heard = Math.max(ears.heard, Math.abs(v)); }, 20); }
      }
      return connect.apply(this, a);
    } as AudioNode['connect'];
  });
  await returning(page);
  await page.goto('/');
  await expect(page.locator('main')).toBeVisible();
  return page;
}
const inst = (page: Page) => page.locator('.inst');
const heard = (page: Page) => page.evaluate(() => (window as unknown as { ears: Ears }).ears.heard);
const deafen = (page: Page) => page.evaluate(() => { (window as unknown as { ears: Ears }).ears.heard = 0; });
async function find(page: Page, name: string) {
  if (!await inst(page).isVisible()) { await page.keyboard.press('b'); await page.getByRole('tab', { name: 'Instruments' }).click(); }
  await inst(page).getByLabel('Search instruments').fill(name);
  return inst(page).getByRole('button', { name, exact: true });
}
async function exportAs(page: Page, format: RegExp) {
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('radio', { name: format }).check();
  const waiting = page.waitForEvent('download', { timeout: 90_000 });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const file = await waiting;
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) };
}

test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

for (const [name, folder] of ALL) test(`${name} is fetched when it is tried, heard, and put on a track`, async ({ browser }) => {
  const page = await visitor(browser), asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/samples/')) asked.push(r.url()); });
  const entry = await find(page, name);
  await expect(entry).toBeVisible();
  // Nothing of it is fetched for those who never play it.
  expect(asked.filter((u) => u.includes(`/samples/${folder}/`))).toEqual([]);
  await entry.click();
  await expect(entry).toHaveAttribute('aria-current', 'true');
  await expect(inst(page).locator('#inst-more')).toContainText(/[Rr]ecorded|recordings/);
  await expect.poll(() => heard(page)).toBeGreaterThan(0.005);
  expect(asked.some((u) => u.includes(`/samples/${folder}/`))).toBe(true);
  await inst(page).getByRole('button', { name: 'New track' }).click();
  await expect(page.getByText(new RegExp(`${name} is on a new`))).toBeVisible();
  await expect(inst(page).getByRole('alert')).toHaveCount(0);
});

test('without a connection it says so, both when tried and on a track, and comes as soon as there is one', async ({ browser }) => {
  const page = await visitor(browser), here = '**/samples/epiano/**';
  await page.route(here, (r) => r.abort());
  const entry = await find(page, 'Recorded electric piano');
  await entry.click();
  await expect(inst(page).getByRole('alert')).toContainText('Check your connection');
  await inst(page).getByRole('button', { name: 'New track' }).click();
  await expect(page.getByText(/Recorded electric piano could not be loaded, so its notes are silent/)).toBeVisible();
  await page.unroute(here);
  await deafen(page);
  await entry.click();
  await expect.poll(() => heard(page)).toBeGreaterThan(0.005);
  await expect(inst(page).getByRole('alert')).toHaveCount(0);
});

test('a song with recorded instruments sounds the same for someone it is sent to', async ({ browser }) => {
  test.setTimeout(120_000);
  const one = await visitor(browser);
  const made = await exportAs(one, /Song file/), file = JSON.parse(made.data.toString()) as Record<string, unknown>;
  const song = (Array.isArray(file.songs) ? file.songs[0] : file.project ?? file) as { tracks: object[]; sections: { notes?: object }[]; schemaVersion: number };
  const note = (pitch: number, start: number, i: number) => ({ id: `n${i}`, pitch, start, dur: 400, vel: 90 });
  const base = { ...song.tracks[0], instrument: 'epiano' };
  song.schemaVersion = 5;
  song.tracks = [{ ...base, id: 'keys', name: 'Keys', kind: 'instrument', patch: { type: 'samples', set: 'recorded-epiano', name: 'Recorded electric piano', params: {} } },
    { ...base, id: 'gtr', name: 'Guitar', kind: 'instrument', patch: { type: 'samples', set: 'recorded-guitar', name: 'Recorded clean guitar', params: {} } }];
  song.sections[0].notes = { keys: [60, 64, 67].map((p, i) => note(p, 0, i)), gtr: [45, 52].map((p, i) => note(p, 960 * (i + 1), i + 9)) };
  const open = async (page: Page, name: string, buffer: Buffer) => {
    await page.keyboard.press('ControlOrMeta+i');
    await page.getByLabel('File to import').setInputFiles([{ name, mimeType: 'application/octet-stream', buffer }]);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  };
  await open(one, 'song.json', Buffer.from(JSON.stringify(file)));
  const pack = await exportAs(one, /Package/), sound = await exportAs(one, /Audio/);
  const two = await visitor(browser);
  await open(two, pack.name, pack.data);
  const there = await exportAs(two, /Audio/);
  expect(there.data.length).toBe(sound.data.length);
  const at = sound.data.indexOf('data') + 8;
  let most = 0, apart = 0;
  for (let i = at; i + 2 < sound.data.length; i += 3) { const a = sound.data.readIntLE(i, 3) / 2 ** 23, b = there.data.readIntLE(i, 3) / 2 ** 23; most = Math.max(most, Math.abs(a)); apart = Math.max(apart, Math.abs(a - b)); }
  expect(most).toBeGreaterThan(0.05);
  expect(apart).toBeLessThan(1e-3);
});

test('the recordings are credited in the settings', async ({ browser }) => {
  const page = await visitor(browser);
  await page.keyboard.press('ControlOrMeta+,');
  const list = page.locator('.set-licences');
  if (!await list.isVisible()) await page.getByRole('button', { name: 'Settings' }).first().click();
  await list.locator('summary').click();
  await expect(list).toContainText('samples are from jRhodes3d - https://github.com/sfzinstruments/jlearman.jRhodes3d');
  await expect(list).toContainText('CC BY 4.0');
});
