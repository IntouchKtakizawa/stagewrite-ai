// Moving the notes of a recording, through the interface of the built app.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { axe, openStudio, overflow } from './studio';

interface Note { start: number; end: number; shift: number; drift: number; vibrato: number }
interface Song { clips: { tune: Note[] }[] }
const RATE = 44100;
/** A voice that sings A3, a flat C4 and D4, each for 0.7 s with a breath after it. */
const SUNG = [57, 59.7, 62];
function voice(notes: readonly number[] = SUNG): Buffer {
  const n = Math.round(RATE * 0.8 * Math.max(1, notes.length)), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / RATE, k = Math.floor(t / 0.8), f = t - k * 0.8, hz = 440 * 2 ** (((notes[k] ?? 0) - 69) / 12), level = notes[k] ? Math.min(1, f / 0.03, Math.max(0, 0.7 - f) / 0.03) : 0;
    let y = 0; if (level > 0) for (let h = 1; h < 12; h++) y += Math.sin(2 * Math.PI * hz * h * f) / h;
    b.writeInt16LE(Math.round(8000 * y * level), 44 + i * 2);
  }
  return b;
}
const tune = async (page: Page) => (await storedSong<Song>(page)).clips[0].tune;
const shifts = async (page: Page) => (await tune(page)).map((n) => Math.round(n.shift * 100) / 100);
const ed = (page: Page) => page.getByRole('region', { name: 'Audio editor' });
const list = (page: Page) => ed(page).getByRole('listbox', { name: /^Notes of/ });

async function open(page: Page, buffer = voice()) {
  await openStudio(page, { editor: 'audio', pane: 'editor' });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import audio…' }).click();
  await (await chooser).setFiles([{ name: 'voice.wav', mimeType: 'audio/wav', buffer }]);
  await expect(ed(page).getByRole('button', { name: 'Fit to the beat' })).toBeEnabled();
  await ed(page).getByRole('button', { name: 'Notes', exact: true }).click();
}

test('notes are found, dragged, snapped, split, joined and undone, and are there after a reload', async ({ page }) => {
  await open(page);
  const notes = list(page).getByRole('option');
  await expect(notes).toHaveCount(3);
  await expect(notes.nth(0)).toHaveAccessibleName(/^A3, 0\.0\d to 0\.\d+ seconds$/);
  await expect(notes.nth(1)).toHaveAccessibleName(/^C4, \d+ cents flat/);
  expect(await tune(page)).toEqual([]);

  // Two rows up from A is B. Holding Ctrl leaves the scale out.
  const drag = async (dy: number, drop = true) => { const r = (await notes.nth(0).boundingBox())!, x = r.x + r.width / 2, y = r.y + r.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + dy / 2, { steps: 3 }); await page.mouse.move(x, y + dy, { steps: 3 }); if (drop) await page.mouse.up(); };
  await drag(-26);
  await expect.poll(() => shifts(page)).toEqual([2, 0, 0]);
  await expect(notes.nth(0)).toHaveAccessibleName(/^B3.*moved by \+2\.00 st$/);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => tune(page)).toEqual([]);
  // Escape in the middle of a drag leaves everything as it was.
  await drag(-26, false);
  await expect(page.locator('.pn-value')).toHaveText('+2.00 st');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.pn-value')).toHaveCount(0);
  await expect(notes.nth(0)).toHaveAccessibleName(/^A3/);
  expect(await tune(page)).toEqual([]);

  // Only the flat note is out of tune.
  await notes.nth(1).click();
  await ed(page).getByRole('button', { name: 'Snap to scale' }).click();
  await expect.poll(async () => { const s = await shifts(page); return s[0] === 0 && Math.abs(s[1] - 0.3) < 0.05 && s[2] === 0; }).toBe(true);
  await expect(notes.nth(1)).toHaveAccessibleName(/^C4, \d/);

  await ed(page).getByRole('button', { name: 'Split' }).click();
  await expect(notes).toHaveCount(4);
  await notes.nth(2).click({ modifiers: ['Shift'] });
  await expect(ed(page).getByText('2 of 4 chosen')).toBeVisible();
  await ed(page).getByRole('button', { name: 'Join' }).click();
  await expect(notes).toHaveCount(3);

  await expect.poll(async () => (await tune(page)).length).toBe(3);
  await page.waitForTimeout(600);
  await page.reload();
  await expect.poll(async () => Math.abs((await shifts(page))[1] - 0.3) < 0.05).toBe(true);
  expect(await axe(page)).toEqual([]);
});

test('the keyboard does it all, and reset takes everything back', async ({ page }) => {
  await open(page);
  const notes = list(page).getByRole('option');
  await expect(notes).toHaveCount(3);
  await notes.first().focus();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  await expect(notes.nth(2)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => shifts(page)).toEqual([0, 0, 2]);
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => shifts(page)).toEqual([0, 0, 1.9]);
  // Deleting a note puts it back. It does not delete the recording.
  await page.keyboard.press('Delete');
  await expect.poll(() => tune(page)).toEqual([]);
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+a');
  await expect(ed(page).getByText('3 of 3 chosen')).toBeVisible();
  const vibrato = ed(page).getByRole('slider', { name: 'Vibrato' });
  await vibrato.focus(); await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await tune(page)).every((n) => n.vibrato < 1)).toBe(true);
  expect(await axe(page)).toEqual([]);
  await expect(ed(page).getByRole('button', { name: 'Listen to these' })).toBeEnabled();
  await ed(page).getByRole('button', { name: 'Listen to these' }).click();
  await expect(ed(page).getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await ed(page).getByRole('button', { name: 'Reset all' }).click();
  await expect.poll(() => tune(page)).toEqual([]);
});

test('says so when nothing was sung', async ({ page }) => {
  await open(page, voice([]));
  await expect(ed(page).getByText('No clear pitch found')).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('notes fit the screen and are moved with a finger', async ({ page }) => {
    await open(page);
    const notes = list(page).getByRole('option');
    await expect(notes).toHaveCount(3);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await notes.nth(0).scrollIntoViewIfNeeded();
    const r = (await notes.nth(0).boundingBox())!, x = r.x + r.width / 2, y = r.y + r.height / 2, cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 4.5 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => shifts(page)).toEqual([2, 0, 0]);
  });
});
