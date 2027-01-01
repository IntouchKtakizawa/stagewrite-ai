// The word about skipping playback, and the button that does something about it.
import { expect, test, type Page } from '@playwright/test';
import { seedJournal, storedSong } from './song';
import { axe } from './studio';

interface Song { freezes: Record<string, unknown> }
async function open(page: Page, theme = 'light') {
  const project = {
    schemaVersion: 3, id: 'e2e', name: 'Heavy song', tonic: 0, mode: 'major', genre: 'pop', mood: 'happy', complexity: 'standard', length: 4, bpm: 120, timeSig: { num: 4, den: 4 },
    tracks: ['Lead', 'Pad'].map((name, i) => ({ id: `t${i}`, name, instrument: 'piano', volume: 0.8, pan: 0, mute: false, solo: false, clef: 'treble' })),
    sections: [{ id: 's0', name: 'Verse', repeat: 16, bars: 2, chords: [{ id: 'c0', root: 0, quality: '', beats: 8 }], notes: Object.fromEntries(['t0', 't1'].map((t) => [t, [{ id: `n${t}`, pitch: 60, start: 0, dur: 1920, vel: 90 }]])) }],
    activeSection: 0, notes: '', folder: '', favourite: false, createdAt: 1, updatedAt: Date.now(),
  };
  await page.addInitScript(([p, t]) => {
    // A counter that this test can turn.
    const w = window as unknown as { drops: number };
    w.drops = 0;
    Object.defineProperty(AudioContext.prototype, 'playbackStats', { configurable: true, get: () => ({ underrunEvents: w.drops, underrunDuration: w.drops * 0.05 }) });
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', p); localStorage.setItem('stagewrite3:current', 'e2e'); localStorage.setItem('sw2:theme', t);
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.45, editor: 'mixer', inspectorOpen: false }));
  }, [seedJournal(project), theme] as const);
  await page.goto('/');
  await expect(page.locator('.mixer')).toBeVisible();
}
const strip = (page: Page, name: string) => page.getByRole('group', { name, exact: true }).and(page.locator('.strip'));
async function add(page: Page, channel: string, effect: string) {
  await strip(page, channel).getByRole('button', { name: `Add an effect to ${channel}` }).click();
  await page.getByRole('combobox', { name: 'Search effects' }).or(page.getByRole('searchbox', { name: 'Search effects' })).last().fill(effect);
  await page.keyboard.press('Enter');
  await expect(page.locator('.fx-panel').getByRole('heading', { name: effect })).toBeVisible();
}
const command = async (page: Page, name: string) => {
  // The page may be drawn a moment before it listens to keys.
  await expect(async () => { await page.keyboard.press('ControlOrMeta+k'); await expect(page.getByLabel('Command', { exact: true })).toBeFocused({ timeout: 1000 }); }).toPass();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
};
/** Contrast is judged once everything has faded in. */
const seen = async (page: Page) => { await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished))); return axe(page); };
const chip = (page: Page) => page.getByRole('button', { name: 'Playback is skipping. See what helps' });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Audio health' });
const play = (page: Page) => page.getByRole('button', { name: 'Play', exact: true }).first();
const stop = (page: Page) => page.getByRole('button', { name: 'Stop', exact: true }).first();
/** Loses some sound every second, for as long as it takes to be noticed. */
async function skip(page: Page) {
  await page.waitForTimeout(2500);
  await expect(chip(page)).toHaveCount(0);
  await expect(async () => { await page.evaluate(() => { (window as unknown as { drops: number }).drops += 2; }); await expect(chip(page)).toBeVisible({ timeout: 900 }); }).toPass({ timeout: 10_000 });
}

test('says when playback skips, makes it lighter while it plays on, then freezes the heaviest tracks', async ({ page }) => {
  await open(page);
  await add(page, 'Lead', 'Reverb'); await add(page, 'Pad', 'Reverb');
  await play(page).click();
  await skip(page);
  // The word itself has to be readable, before the panel covers it.
  await expect(chip(page)).toHaveText('Skipping');
  expect(await seen(page)).toEqual([]);
  await chip(page).click();
  await expect(panel(page).getByText(/^Playback skipped \d+ times and lost about/)).toBeVisible();
  expect(await seen(page)).toEqual([]);
  await panel(page).getByRole('button', { name: 'Make playback lighter' }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sw4:quality')!))).toEqual({ detail: 'light', buffer: 'playback', sounds: 'high' });
  await expect(panel(page).getByText('Playback has not skipped.')).toBeVisible();
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await expect(stop(page)).toBeVisible();
  // It goes on from where it was, not from the start.
  await expect(page.locator('.lcd-position .lcd-big')).not.toHaveText(/^\s*1\./);
  // Still too much: the next step is offered.
  await skip(page);
  await chip(page).click();
  await panel(page).getByRole('button', { name: /^Freeze (Lead and Pad|Pad and Lead)$/ }).click();
  await expect.poll(async () => Object.keys((await storedSong<Song>(page)).freezes).sort(), { timeout: 30_000 }).toEqual(['t0', 't1']);
  await expect(panel(page).getByText(/^2 tracks are frozen: (Lead and Pad|Pad and Lead)$/)).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Unfreeze' })).toBeVisible();
  await expect(chip(page)).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Close' }).click();
  // Both in one step.
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect.poll(async () => (await storedSong<Song>(page)).freezes).toEqual({});
});

test('the panel shows the delay, the work and the speed of this device, and goes back to full quality', async ({ page }) => {
  await open(page, 'dark');
  await page.evaluate(() => localStorage.setItem('sw4:quality', '{"detail":"light","buffer":"playback"}'));
  await page.reload();
  await expect(page.locator('.mixer')).toBeVisible();
  await command(page, 'Audio health');
  await expect(panel(page).getByText('Skips in playback are counted while a song plays.')).toBeVisible();
  await expect(panel(page).getByRole('heading', { name: 'Where the work is, estimated' })).toBeVisible();
  await panel(page).getByRole('button', { name: 'Measure' }).click();
  await expect(panel(page).getByText(/^([\d.]+ times as fast as|Slower than) the song plays/)).toBeVisible({ timeout: 20_000 });
  expect(await seen(page)).toEqual([]);
  await panel(page).getByRole('button', { name: 'Back to full detail and a short buffer' }).click();
  await expect(panel(page).getByRole('button', { name: 'Make playback lighter' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sw4:quality')!))).toEqual({ detail: 'full', buffer: 'interactive', sounds: 'high' });
});

test('settings offer the output device and lead to audio health', async ({ page }) => {
  await open(page);
  await command(page, 'Settings');
  const sheet = page.getByRole('dialog', { name: 'Settings' });
  await expect(sheet.getByRole('button', { name: 'Show devices' }).or(sheet.getByRole('combobox', { name: 'Output device' }))).toBeVisible();
  expect(await seen(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Dropouts, delay and memory' }).click();
  await expect(panel(page)).toBeVisible();
});

test('the built app draws the waveform of a long file in a worker', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { answers: string[] }, Real = window.Worker;
    w.answers = [];
    window.Worker = class extends Real { constructor(url: string | URL, o?: WorkerOptions) { super(url, o); this.addEventListener('message', () => w.answers.push(String(url))); } };
  });
  await open(page);
  const n = 8000 * 200, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin(i * 0.2)), 44 + i * 2);
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles({ name: 'long.wav', mimeType: 'audio/wav', buffer: b });
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.locator('.arr-clip').first()).toBeVisible();
  // One answer for each part of the file.
  await expect.poll(() => page.evaluate(() => (window as unknown as { answers: string[] }).answers.filter((u) => u.includes('peaks')).length)).toBe(Math.ceil(n / (256 * 2048)));
});
