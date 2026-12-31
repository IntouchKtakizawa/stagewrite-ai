// Faults that a review of version 4 found, each done as a person would run into it, in the built app.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { openStudio } from './studio';

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }, permissions: ['microphone'] });

interface Song { clips: { start: number }[]; automation: { points: { tick: number }[] }[]; tracks: { id: string }[] }
const song = (page: Page) => storedSong<Song>(page, { clips: [], automation: [], tracks: [] });

function wav(seconds: number): Buffer {
  const rate = 48000, n = rate * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / rate)), 44 + i * 2);
  return b;
}
async function bring(page: Page) {
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles({ name: 'take.wav', mimeType: 'audio/wav', buffer: wav(3) });
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}
async function drag(page: Page, x: number, y: number, dx: number, dy = 0, drop = true) {
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: 4 });
  if (drop) await page.mouse.up();
}
const middle = async (page: Page, selector: string) => { const r = (await page.locator(selector).first().boundingBox())!; return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };

test('a recording is still selected after it was dragged, and can be split while a chord is chosen', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'chords', pane: 'editor' });
  await bring(page);
  const at = await middle(page, '.arr-clip');
  await drag(page, at.x, at.y, 60);
  await expect(page.locator('.arr-clip[aria-selected="true"], .arr-clip.selected')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(page.locator('.arr-clip')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  const r = (await page.locator('.arr-ruler').boundingBox())!, now = await middle(page, '.arr-clip');
  await page.mouse.click(now.x, r.y + r.height - 4);
  await page.locator('.arr-lanes [data-chord]').first().click();
  await page.mouse.click(now.x, now.y);
  await page.keyboard.press('Alt+p');
  await expect(page.locator('.arr-clip')).toHaveCount(2);
});

test('one press that adds a point of automation and moves it is one step of undo, and Escape leaves nothing', async ({ page }) => {
  await openStudio(page, { editor: 'mixer' });
  await page.getByRole('button', { name: 'Show automation' }).click();
  const r = (await page.getByRole('slider', { name: /^Volume automation of Bass\./ }).boundingBox())!;
  await drag(page, r.x + 200, r.y + r.height * 0.7, 90, -10, false);
  await expect(page.locator('.arr-auto .point')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.arr-auto .point')).toHaveCount(0);
  await drag(page, r.x + 200, r.y + r.height * 0.7, 90, -10);
  await expect(page.locator('.arr-auto .point')).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.arr-auto .point')).toHaveCount(0);
});

test('Escape lets go of a fader and leaves its level', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const fader = page.getByRole('slider', { name: /Bass/ }).filter({ hasNot: page.locator('svg') }).last(), before = await fader.getAttribute('aria-valuetext');
  const r = (await fader.locator('.fader-cap').boundingBox())!;
  await drag(page, r.x + r.width / 2, r.y + r.height / 2, 0, 70, false);
  await expect(fader).not.toHaveAttribute('aria-valuetext', before!);
  await page.keyboard.press('Escape');
  await expect(fader).toHaveAttribute('aria-valuetext', before!);
  await page.mouse.up();
  await expect(fader).toHaveAttribute('aria-valuetext', before!);
});

test('deleting the armed track lets go of the microphone', async ({ page }) => {
  await page.addInitScript(() => {
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices), w = window as unknown as { mics: MediaStreamTrack[] };
    w.mics = [];
    navigator.mediaDevices.getUserMedia = async (c) => { const s = await get(c); w.mics.push(...s.getTracks()); return s; };
  });
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await bring(page);
  await page.locator('.arr-head[aria-label="take"]').getByRole('button', { name: /^(Arm|Record)/ }).click();
  const open = () => page.evaluate(() => (window as unknown as { mics: MediaStreamTrack[] }).mics.filter((t) => t.readyState === 'live').length);
  await expect.poll(open).toBe(1);
  await page.locator('.arr-head[aria-label="take"]').getByRole('button', { name: 'take menu' }).click();
  await page.getByRole('menuitem', { name: /^Delete/ }).click();
  await expect(page.locator('.arr-head[aria-label="take"]')).toHaveCount(0);
  await expect.poll(open).toBe(0);
});

test('punching in goes straight on past the loop, also when something is changed meanwhile', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sw4:input', JSON.stringify({ punch: true })));
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const r = (await page.locator('.arr-ruler').boundingBox())!, bar = (await page.locator('.arr-ruler').evaluate(() => (document.querySelectorAll('.arr-lanes [data-section]')[0] as HTMLElement).getBoundingClientRect().width)) / 4;
  await drag(page, r.x + 2, r.y + 5, bar);
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect(page.locator('.arr-live')).toBeVisible();
  await page.getByRole('button', { name: 'Mute Drums' }).first().click();
  // The region lasts 2.3 seconds. Going round it would make a take of each round.
  await page.waitForTimeout(6000);
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);
  expect((await song(page)).clips[0].start).toBeLessThan(200);
});

test('says so when sounds cannot be stored on this device', async ({ page }) => {
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name: string, v?: number) => { if (/audio|sound|asset/i.test(name)) throw new Error('refused'); return open(name, v); };
  });
  await openStudio(page, { mode: 'studio' });
  await expect(page.getByText(/Sounds cannot be stored on this device right now/)).toBeVisible();
});
