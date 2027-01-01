// The Mastering page: everything about the finished song in one place, by mouse, by keyboard and on a small screen.
import { expect, test, type Page } from '@playwright/test';
import { axe, openStudio, overflow } from './studio';

/** Two bars that play by themselves: the band of a new song. */
const open = async (page: Page, editor = 'master') => { await openStudio(page, { mode: 'studio', editor, pane: 'editor', level: 'advanced' }); };
const view = (page: Page) => page.locator('.mastering');
const headings = ['Chain', 'Starting points', 'Whole song', 'Loudness LUFS', 'Over full level', 'Left and right', 'Spectrum', 'Before and after', 'Reference track'];
/** A second of a tone as a WAV file, 16 bit, mono. */
const tone = () => { const n = 48000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * 500 * i) / 48000)), 44 + i * 2); return b; };

test('brings chain, loudness, stereo, spectrum, overs and comparisons together, and has no key of its own', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page, 'chords');
  await page.keyboard.press('9');
  await expect(page.getByRole('tab', { name: 'Play' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab').filter({ hasText: 'Mastering' })).toHaveCount(1);
  await page.getByRole('tab', { name: 'Mastering' }).click();
  await expect(view(page).getByRole('heading')).toHaveText(headings);
  // Empty: no limiter to drive, nothing to compare.
  await expect(view(page).getByText('No limiter is on')).toBeVisible();
  await expect(view(page).getByText('There is nothing to compare')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('empty.png') });
  await view(page).getByRole('combobox', { name: 'Starting point' }).selectOption({ label: 'Trap Master' });
  await view(page).getByRole('button', { name: 'Use this chain' }).click();
  await view(page).getByRole('button', { name: 'Measure the song' }).click();
  await expect(view(page).getByRole('progressbar', { name: 'Measuring the song' })).toBeVisible();
  await expect(view(page).getByRole('button', { name: 'Measure again' })).toBeVisible({ timeout: 60_000 });
  await expect(view(page).getByRole('row', { name: /^Over full level/ }).getByRole('cell').last()).toHaveText('0');
  await expect(view(page).getByRole('switch', { name: 'Match the levels' }).or(view(page).getByLabel('Match the levels')).first()).toBeChecked();
  await page.locator('.t-btn.play').click();
  await expect.poll(async () => Number((await view(page).locator('[data-reading="Now"]').textContent())!.replace('−', '-'))).toBeGreaterThan(-60);
  await page.screenshot({ path: test.info().outputPath('full.png') });
  await page.locator('.t-btn.play').click();
  expect(await axe(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('the keyboard turns drive and ceiling, and the song keeps them', async ({ page }) => {
  await open(page);
  await view(page).getByRole('button', { name: 'Add a limiter' }).focus();
  await page.keyboard.press('Enter');
  const limiter = view(page).getByRole('group', { name: 'Limiter at the end' }), drive = limiter.getByRole('slider', { name: 'Drive' }), ceiling = limiter.getByRole('slider', { name: 'Ceiling' });
  await expect(ceiling).toHaveAttribute('aria-valuenow', '-1');
  const before = Number(await drive.getAttribute('aria-valuenow'));
  await drive.focus();
  await page.keyboard.press('PageUp');
  await expect.poll(async () => Number(await drive.getAttribute('aria-valuenow'))).toBeGreaterThan(before);
  await ceiling.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('-2'); await page.keyboard.press('Enter');
  await expect(ceiling).toHaveAttribute('aria-valuenow', '-2');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(ceiling).toHaveAttribute('aria-valuenow', '-1');
});

test('a bad reference is refused, a good one is matched, and a second editor can show the meters too', async ({ page }) => {
  await open(page);
  const files = view(page).getByLabel('Reference file');
  await files.setInputFiles({ name: 'Notes.wav', mimeType: 'audio/wav', buffer: Buffer.from('not a sound') });
  await expect(view(page).getByRole('alert')).toHaveText('This file could not be read as sound.');
  await files.setInputFiles({ name: 'Finished.wav', mimeType: 'audio/wav', buffer: tone() });
  await expect(view(page).getByText('Finished', { exact: true })).toBeVisible();
  await expect(view(page).getByText('Play or measure the song first.')).toBeVisible();
  await view(page).getByRole('button', { name: 'Measure the whole song' }).click();
  await expect(view(page).getByText(/is turned down by|Both are equally loud/).last()).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('Shift+d');
  await page.getByRole('combobox', { name: 'Second editor' }).selectOption({ label: 'Mixer' });
  await page.locator('.mix-bar').getByRole('button', { name: 'Meters' }).click();
  await expect(page.getByRole('heading', { name: 'Reference track' })).toHaveCount(2);
  const ids = await page.locator('.pane-editor h2[id]').evaluateAll((l) => l.map((e) => e.id));
  expect(new Set(ids).size).toBe(ids.length);
  // Closing one of the two leaves the reference that plays alone.
  await view(page).getByRole('button', { name: 'Reference', exact: true }).click();
  await page.locator('.mix-bar').getByRole('button', { name: 'Meters' }).click();
  await expect(view(page).getByRole('button', { name: 'Reference', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('side.png') });
});

test.describe('small', () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  test('fits a phone, one column after the other', async ({ page }) => {
    await open(page);
    await expect(view(page).getByRole('heading')).toHaveText(headings);
    expect(await overflow(page)).toBe(0);
    expect(await view(page).evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await page.screenshot({ path: test.info().outputPath('phone.png') });
    expect(await axe(page)).toEqual([]);
  });
});
