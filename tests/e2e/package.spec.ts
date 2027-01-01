// A song with a recording on its way to another device and back, through the dialogs a person uses.
import { readFile } from 'node:fs/promises';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { returning } from './studio';

/** Two seconds of a tone that changes, 16-bit mono. `hz` makes different files. */
function tone(hz = 330, seconds = 2) {
  const n = 48000 * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * hz * i) / 48000) * (1 - (i % 12000) / 12000)), 44 + i * 2);
  return b;
}
const pick = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/octet-stream', buffer });

test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

async function device(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await returning(page);
  await page.goto('/');
  await expect(page.locator('main')).toBeVisible();
  return page;
}
async function choose(page: Page, ...files: { name: string; mimeType: string; buffer: Buffer }[]) {
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles(files);
}
async function confirm(page: Page, name = 'Import') {
  await page.getByRole('button', { name, exact: true }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}
async function exportAs(page: Page, format: RegExp, prepare?: () => Promise<unknown>) {
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('radio', { name: format }).check();
  await prepare?.();
  const waiting = page.waitForEvent('download', { timeout: 90_000 });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const file = await waiting;
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) };
}
/** Samples of a 32-bit float WAV. */
const floats = (b: Buffer) => { expect([b.readUInt16LE(20), b.readUInt16LE(34)]).toEqual([3, 32]); const at = b.indexOf('data') + 8; return Float32Array.from({ length: b.readUInt32LE(at - 4) / 4 }, (_, i) => b.readFloatLE(at + i * 4)); };
const asFloat = (page: Page) => page.getByRole('button', { name: '32-bit float' }).click();
const banner = (page: Page) => page.getByText(/not on this device, so/);

test('a recording travels in a package and sounds the same on the other side', async ({ browser }) => {
  test.setTimeout(150_000);
  const one = await device(browser);
  await choose(one, pick('My take.wav', tone()));
  await confirm(one);
  // There are no notes in this song, only sound, and it can be exported all the same.
  const before = floats((await exportAs(one, /Audio/, () => asFloat(one))).data);
  expect(before.reduce((a, b) => Math.max(a, Math.abs(b)), 0)).toBeGreaterThan(0.1);
  const pack = await exportAs(one, /Package/);
  expect(pack.name).toMatch(/\.stagewrite$/);
  // Song files say that they have no sound in them.
  const json = await exportAs(one, /Song file/, () => expect(one.getByText('are not in a song file')).toBeVisible());

  const two = await device(browser);
  await choose(two, pick(pack.name, pack.data));
  await expect(two.getByText('With 1 sound file')).toBeVisible();
  await confirm(two);
  await expect(banner(two)).toHaveCount(0);
  const after = floats((await exportAs(two, /Audio/, () => asFloat(two))).data);
  expect(after.length).toBe(before.length);
  expect(after.reduce((m, x, i) => Math.max(m, Math.abs(x - before[i])), 0)).toBeLessThan(1e-6);

  // The song without its sound: named, and put right by the original file under any name.
  const three = await device(browser);
  await choose(three, pick(json.name, json.data));
  await confirm(three);
  await expect(banner(three)).toContainText('My take');
  await three.getByRole('button', { name: 'Find files' }).click();
  await three.getByLabel('Files to look through').setInputFiles([pick('renamed.wav', tone())]);
  await expect(three.getByText('Everything this song needs is on this device.')).toBeVisible();
  await three.getByRole('button', { name: 'Done' }).click();
  await expect(banner(three)).toHaveCount(0);
});

test('another file can stand in for a missing one, and that can be undone', async ({ browser }) => {
  const one = await device(browser);
  await choose(one, pick('Guitar.wav', tone()));
  await confirm(one);
  const json = await exportAs(one, /Song file/);
  const two = await device(browser);
  await choose(two, pick(json.name, json.data));
  await confirm(two);
  await two.getByRole('button', { name: 'Find files' }).click();
  await two.getByRole('button', { name: /^Choose a file for Guitar/ }).click();
  await two.getByLabel('Files to look through').setInputFiles([pick('Other.wav', tone(500, 1))]);
  await expect(two.getByText('is not the same file')).toContainText('one clip will end in silence');
  await two.getByRole('button', { name: 'Use it instead' }).click();
  await two.getByRole('button', { name: 'Done' }).click();
  await expect(banner(two)).toHaveCount(0);
  await two.getByRole('button', { name: 'Undo' }).last().click();
  await expect(banner(two)).toBeVisible();
});

test('a damaged package says which file is damaged and still opens', async ({ browser }) => {
  const one = await device(browser);
  await choose(one, pick('Voice.wav', tone()));
  await confirm(one);
  const { data } = await exportAs(one, /Package/);
  // Something changed in the middle of the sound.
  data[data.indexOf('WAVEfmt ') + 5000] ^= 0xff;
  const two = await device(browser);
  await choose(two, pick('broken.stagewrite', data));
  await expect(two.getByText(/damaged and will be left out: Voice/)).toBeVisible();
  await confirm(two);
  await expect(banner(two)).toContainText('Voice');
  await two.getByRole('button', { name: 'Not now' }).click();
  await choose(two, pick('nonsense.stagewrite', Buffer.from('PK\x03\x04 and nothing else')));
  await expect(two.getByRole('alert')).toContainText('nonsense.stagewrite');
});

test('stems come in one archive, and a peak above full scale is a question', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await device(browser);
  await choose(page, pick('A.wav', tone(200)), pick('B.wav', tone(300)));
  await confirm(page, 'Import 2 files');
  const { name, data } = await exportAs(page, /Stems/);
  expect(name).toMatch(/ - Stems\.zip$/);
  const text = data.toString('latin1');
  expect(text).toMatch(/01 .* - A\.wav/);
  expect(text).toMatch(/02 .* - B\.wav/);

  const { projects: [song] } = JSON.parse((await exportAs(page, /Song file/)).data.toString());
  song.id = 'loud'; song.name = 'Loud';
  for (const c of song.clips) c.gain = 12;
  await choose(page, pick('loud.json', Buffer.from(JSON.stringify(song))));
  await confirm(page);
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.locator('dialog[open]').getByRole('alert')).toContainText('above full scale');
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Turn down/ }).click();
  const file = await readFile(await (await waiting).path());
  let peak = 0;
  for (let i = 44; i < 44 + file.readUInt32LE(40); i += 3) peak = Math.max(peak, Math.abs(file.readIntLE(i, 3)));
  expect(peak / 2 ** 23).toBeGreaterThan(0.95);
  expect(peak / 2 ** 23).toBeLessThan(1);
});

test('unused files are listed, and only what is ticked goes', async ({ browser }) => {
  const page = await device(browser);
  await choose(page, pick('Kept.wav', tone(210)));
  await confirm(page);
  // Two files that no song uses, old enough not to be on their way into one.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('stagewrite-audio'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const tx = db.transaction(['info', 'data'], 'readwrite');
    const all = await new Promise<{ id: string; created: number }[]>((ok) => { const r = tx.objectStore('info').getAll(); r.onsuccess = () => ok(r.result); });
    const put = (x: unknown, key: string, store: string) => { const s = tx.objectStore(store); if (s.keyPath) s.put(x); else s.put(x, key); };
    put({ ...all[0], created: 1000 }, all[0].id, 'info');
    for (const [id, name] of [['a'.repeat(32), 'Old one'], ['b'.repeat(32), 'Old two']]) { put({ ...all[0], id, name, created: 1000 }, id, 'info'); put(new ArrayBuffer(2000), id, 'data'); }
    await new Promise((ok) => { tx.oncomplete = ok; });
  });
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('button', { name: 'Find unused files' }).click();
  const list = page.getByRole('group', { name: 'Unused files' });
  await expect(list.getByRole('checkbox')).toHaveCount(3);
  await expect(list).not.toContainText('Kept');
  await expect(list.getByRole('button', { name: 'Delete' })).toBeDisabled();
  await list.getByRole('checkbox', { name: /Old one/ }).check();
  await list.getByRole('button', { name: 'Delete 1 sound file' }).click();
  await expect(page.getByText('1 sound file deleted')).toBeVisible();
  await expect(list).toContainText('Old two');
  // The other one is not what its name says, and the check finds it.
  await page.getByRole('button', { name: 'Check sound files' }).click();
  await expect(page.getByText('1 sound file is damaged: Old two')).toBeVisible();
});

test('a backup with sound restores everything on an empty device', async ({ browser }) => {
  const one = await device(browser);
  await choose(one, pick('Drums.wav', tone(150)));
  await confirm(one);
  const { data, name } = await exportAs(one, /All songs/, () => expect(one.getByRole('switch', { name: /With sound files/ })).toBeChecked());
  expect(name).toMatch(/^stagewrite-backup-.*\.stagewrite$/);
  const two = await device(browser);
  await two.keyboard.press('ControlOrMeta+,');
  await two.getByLabel('Backup file').setInputFiles([pick(name, data)]);
  await expect(two.getByRole('group', { name: 'Restore' })).toContainText('1 sound file to add');
  await two.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(two.getByText('Restored. The songs are in Projects.')).toBeVisible();
  await two.getByLabel('Backup file').setInputFiles([pick(name, data)]);
  await expect(two.getByText(/is already here/)).toBeVisible();
});
