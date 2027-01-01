// Sidechain, freezing and the settings for playback.
import { expect, test, type Page } from '@playwright/test';
import { seedJournal, storedSong } from './song';
import { axe } from './studio';

interface Insert { id: string; type: string; on: boolean; params: Record<string, number> }
interface Song { freezes: Record<string, { asset: string; seconds: number }>; strips: Record<string, { inserts: Insert[]; sends: { bus: string; level: number; pre: boolean }[]; output: string }>; buses: { id: string; name: string }[]; master: { style: string; volume: number }; tracks: { id: string; name: string; mute: boolean; kind?: string }[] }

async function open(page: Page, ui: object = {}, theme = 'light') {
  const project = {
    schemaVersion: 3, id: 'e2e', name: 'Mixer song', tonic: 0, mode: 'major', genre: 'pop', mood: 'happy', complexity: 'standard', length: 4, bpm: 240, timeSig: { num: 4, den: 4 },
    tracks: ['Lead', 'Pad'].map((name, i) => ({ id: `t${i}`, name, instrument: 'piano', volume: 0.8, pan: 0, mute: false, solo: false, clef: 'treble' })),
    sections: [{ id: 's0', name: 'Verse', repeat: 1, bars: 2, chords: [{ id: 'c0', root: 0, quality: '', beats: 8 }], notes: { t0: [{ id: 'n0', pitch: 60, start: 0, dur: 1920, vel: 90 }, { id: 'n1', pitch: 64, start: 1920, dur: 1920, vel: 90 }] } }],
    activeSection: 0, notes: '', folder: '', favourite: false, createdAt: 1, updatedAt: Date.now(),
  };
  await page.addInitScript(([p, u, t]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', p);
    localStorage.setItem('stagewrite3:current', 'e2e');
    localStorage.setItem('sw2:theme', t);
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.45, editor: 'mixer', inspectorOpen: true, ...(u as object) }));
  }, [seedJournal(project), ui, theme] as const);
  await page.goto('/');
  await expect(page.locator('.mixer')).toBeVisible();
}
const strip = (page: Page, name: string) => page.getByRole('group', { name, exact: true }).and(page.locator('.strip'));
const panel = (page: Page) => page.locator('.fx-panel');
const song = (page: Page) => storedSong<Song>(page);
async function add(page: Page, channel: string, effect: string) {
  await strip(page, channel).getByRole('button', { name: `Add an effect to ${channel}` }).click();
  await page.getByRole('combobox', { name: 'Search effects' }).or(page.getByRole('searchbox', { name: 'Search effects' })).last().fill(effect);
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { name: effect })).toBeVisible();
}

const menu = async (page: Page, channel: string, item: string) => { await strip(page, channel).locator('.strip-name').click({ button: 'right' }); await page.getByRole('menuitem', { name: item }).click(); };

test('another channel can move an effect, but not in a circle, and it is kept', async ({ page }) => {
  await open(page);
  await add(page, 'Pad', 'Compressor');
  const by = panel(page).getByRole('combobox', { name: 'Moved by' });
  await expect(by).toHaveValue('');
  await by.selectOption({ label: 'Lead' });
  await expect(panel(page).getByText('Follows Lead before its fader')).toBeVisible();
  await expect.poll(async () => (await song(page)).strips.t1?.inserts[0]).toMatchObject({ side: 't0' });
  expect(await axe(page)).toEqual([]);
  await add(page, 'Lead', 'Gate');
  await expect(by.getByRole('option', { name: 'Pad' })).toBeDisabled();
  await expect(by.getByRole('option', { name: 'Drums' })).toBeEnabled();
  // Effects that listen to nothing else have no such choice.
  await add(page, 'Lead', 'Reverb');
  await expect(by).toHaveCount(0);
  await page.reload();
  await expect.poll(async () => (await song(page)).strips.t1?.inserts[0]).toMatchObject({ side: 't0' });
});

test('freezes a channel until it is changed, and undo freezes it again', async ({ page }) => {
  await open(page);
  await add(page, 'Lead', 'Reverb');
  await menu(page, 'Lead', 'Freeze to save work');
  const sound = strip(page, 'Lead').getByText(/^Frozen: /);
  await expect(sound).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => Object.keys((await song(page)).freezes)).toEqual(['t0']);
  // Its level does not touch the recording.
  await strip(page, 'Lead').getByRole('button', { name: 'Mute Lead' }).click();
  await expect(sound).toBeVisible();
  await strip(page, 'Lead').getByRole('button', { name: 'Reverb on' }).click();
  await expect(sound).toHaveCount(0);
  await expect(page.getByText('Lead was changed, so it plays live again instead of frozen.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(sound).toBeVisible();
  await page.reload();
  await expect(sound).toBeVisible();
  await menu(page, 'Lead', 'Unfreeze');
  await expect(sound).toHaveCount(0);
  await expect.poll(async () => (await song(page)).freezes).toEqual({});
});

test('a frozen channel whose recording is gone plays live again', async ({ page }) => {
  await open(page);
  await menu(page, 'Lead', 'Freeze to save work');
  await expect(strip(page, 'Lead').getByText(/^Frozen: /)).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => Object.keys((await song(page)).freezes)).toEqual(['t0']);
  await page.evaluate(async () => { for (const d of await indexedDB.databases()) if (d.name?.includes('audio')) await new Promise((ok) => { const q = indexedDB.open(d.name!); q.onsuccess = () => { const db = q.result, names = [...db.objectStoreNames], t = db.transaction(names, 'readwrite'); names.forEach((n) => t.objectStore(n).clear()); t.oncomplete = () => { db.close(); ok(0); }; }; }); });
  await page.reload();
  await expect(page.locator('.mixer')).toBeVisible();
  await expect(strip(page, 'Lead').getByText(/^Frozen: /)).toHaveCount(0);
});

test('playback can be made lighter, also while the song plays, and the choice is kept', async ({ page }) => {
  await open(page);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Settings');
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Settings' });
  await sheet.getByRole('radiogroup', { name: 'Detail while playing' }).or(sheet.getByRole('group', { name: 'Detail while playing' })).getByText('Light').click();
  await sheet.getByRole('radiogroup', { name: 'Sound buffer' }).or(sheet.getByRole('group', { name: 'Sound buffer' })).getByText('Long').click();
  expect(await page.evaluate(() => localStorage.getItem('sw4:quality'))).toBe('{"detail":"light","buffer":"playback","sounds":"high"}');
  expect(await axe(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Close settings' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect(page.getByRole('button', { name: /^(Pause|Stop)$/ }).first()).toBeVisible();
  await page.reload();
  expect(await page.evaluate(() => localStorage.getItem('sw4:quality'))).toContain('light');
});
