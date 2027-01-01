// The meters of the mixer, ways to listen, a reference track and faders that move together, as a user meets them.
import { expect, test, type Page } from '@playwright/test';
import { axe, openStudio } from './studio';
import { bring, file, sine, studio, wav } from './work';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Meters' });
const reading = (page: Page, name: string) => async () => parseFloat(((await panel(page).locator(`[data-reading="${name}"]`).textContent()) ?? '').replace('−', '-'));
const strip = (page: Page, name: string) => page.locator('.mixer').getByRole('group', { name, exact: true });
const play = (page: Page) => page.locator('.t-btn.play').click();

test('reads the loudness, peak and sides of a known tone, and clears', async ({ browser }) => {
  const { page, errors } = await studio(browser);
  // -20 dBFS on both sides reads -20 LUFS, by the standard's own calibration.
  await bring(page, file('Tone.wav', wav(20, (t) => 0.1024 * sine(1000, t))));
  await strip(page, 'Tone').getByRole('button', { name: 'Solo Tone' }).click();
  await page.locator('.mix-bar').getByText('Mastering').click();
  await page.locator('.mastering').getByText('Clean', { exact: true }).click();
  await page.getByRole('tab', { name: 'Mixer' }).click();
  await page.locator('.mix-bar').getByRole('button', { name: 'Meters' }).click();
  await expect(panel(page).getByText('Play the song to measure it.')).toBeVisible();
  await play(page);
  await expect.poll(reading(page, 'Now')).toBeGreaterThan(-60);
  // On a busy computer the engine may take a recording up again in its first second, and the two halves
  // overlap for a moment. That is a true peak too, but not the one of the tone.
  await page.waitForTimeout(1000);
  await panel(page).getByRole('button', { name: 'Restart' }).click();
  await expect.poll(reading(page, '3 seconds'), { timeout: 12_000 }).toBeGreaterThan(-60);
  // The fader of the new track and of the master, which stand in the way.
  const level = async (name: string) => parseFloat((await strip(page, name).locator('.strip-db').textContent())!);
  const want = -19.88 + (await level('Tone')) + (await level('Master'));
  for (const name of ['Now', '3 seconds', 'Since Play']) expect(Math.abs((await reading(page, name)()) - want), name).toBeLessThan(0.35);
  expect(Math.abs((await reading(page, 'True peak')()) - want)).toBeLessThan(0.35);
  expect(await reading(page, 'Correlation')()).toBe(1);
  const top = strip(page, 'Master').getByRole('button', { name: /^Highest level of Master: −\d/ });
  await expect(top).toBeVisible();
  // Something is drawn.
  for (const c of await panel(page).locator('canvas').all()) expect(await c.evaluate((el: HTMLCanvasElement) => { const d = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 150 && d[i] < 120) n++; return n; })).toBeGreaterThan(20);
  await page.locator('.t-btn.play').click();
  await strip(page, 'Master').locator('.clip-light').click();
  await expect(strip(page, 'Master').getByRole('button', { name: 'Highest level of Master: –' })).toBeVisible();
  await panel(page).getByRole('button', { name: 'Restart' }).click();
  await expect(panel(page).locator('[data-reading="Since Play"]')).toHaveText('–');
  expect(await axe(page)).toEqual([]);
  expect(errors).toEqual([]);
  await page.context().close();
});

test('remembers which channel went over full level and where', async ({ browser }) => {
  const { page } = await studio(browser);
  // Loud for a moment in the second bar only: a bar is 2.3 s at 104 beats a minute.
  await bring(page, file('Hot.wav', wav(5, (t) => (t > 3 && t < 3.4 ? 0.95 : 0.05) * sine(200, t))));
  const trim = strip(page, 'Hot').getByRole('spinbutton', { name: 'Input level of Hot in decibels' }).or(strip(page, 'Hot').getByLabel('Input level of Hot in decibels')).first();
  await trim.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('12'); await page.keyboard.press('Enter');
  await page.locator('.mix-bar').getByRole('button', { name: 'Meters' }).click();
  await expect(panel(page).getByText('No channel has gone over since the meters were opened.')).toBeVisible();
  await play(page);
  const row = panel(page).getByRole('listitem').filter({ hasText: 'Hot' });
  await expect(row).toBeVisible({ timeout: 12_000 });
  await play(page);
  await expect(strip(page, 'Hot').getByRole('button', { name: /^Hot went \d+\.\d dB over full level/ })).toHaveAttribute('data-lit', 'true');
  await row.getByRole('button', { name: 'Bar 2' }).click();
  await expect(page.locator('.lcd')).toContainText(/2\.\d\.\d/);
  await panel(page).getByRole('button', { name: 'Clear' }).click();
  await expect(panel(page).getByText('No channel has gone over since the meters were opened.')).toBeVisible();
  await expect(strip(page, 'Hot').locator('.clip-light')).toHaveAttribute('data-lit', 'false');
  await page.context().close();
});

test('sees a channel go over while its strip is not on the page', async ({ browser }) => {
  const { page } = await studio(browser);
  await bring(page, file('Hot.wav', wav(4, (t) => 0.95 * sine(200, t))));
  const trim = strip(page, 'Hot').getByLabel('Input level of Hot in decibels').first();
  await trim.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('12'); await page.keyboard.press('Enter');
  // The Mastering page shows no strips at all.
  await page.locator('.mix-bar').getByText('Mastering').click();
  await expect(page.locator('.strip')).toHaveCount(0);
  await play(page);
  await expect(page.locator('.mastering').getByRole('listitem').filter({ hasText: 'Hot' })).toBeVisible({ timeout: 12_000 });
  await page.context().close();
});

test('the transport meter agrees with the master strip on sound from one side', async ({ browser }) => {
  const { page } = await studio(browser);
  await bring(page, file('Tone.wav', wav(20, (t) => 0.25 * sine(1000, t))));
  await strip(page, 'Tone').getByRole('button', { name: 'Solo Tone' }).click();
  await strip(page, 'Tone').getByRole('slider', { name: 'Tone pan' }).press('End');
  await play(page);
  const master = async () => parseFloat(((await strip(page, 'Master').locator('.clip-light > span:nth-child(2)').textContent()) ?? '').replace('−', '-'));
  await expect.poll(master).toBeGreaterThan(-30);
  await page.waitForTimeout(800);
  // The bar goes from -48 to 0 dB.
  const bar = await page.locator('.transport .meter canvas').evaluate((c: HTMLCanvasElement) => {
    // The mark of the highest level is the last thing on the bar.
    const row = c.getContext('2d')!.getImageData(0, 0, c.width, 1).data;
    let end = 0;
    for (let x = 0; x < c.width; x++) if (row[x * 4 + 3] > 127) end = x + 1;
    return (end / c.width) * 48 - 48;
  });
  expect(Math.abs(bar - (await master()))).toBeLessThan(0.8);
  await page.context().close();
});

test('dim and mono say that they are on everywhere, and are gone after a reload', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const bar = page.locator('.mix-bar');
  await bar.getByRole('button', { name: 'Dim' }).click(); await bar.getByRole('button', { name: 'Mono' }).click();
  await expect(bar.getByRole('button', { name: 'Mono' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('tab', { name: 'Piano roll' }).or(page.getByRole('button', { name: 'Piano roll' })).first().click();
  await page.getByRole('button', { name: 'Dim is on. Turn it off' }).click();
  await expect(page.getByRole('button', { name: 'Dim is on. Turn it off' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mono is on. Turn it off' })).toBeVisible();
  await page.reload();
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mono is on. Turn it off' })).toHaveCount(0);
});

test('compares with a reference track, and stops it when the meters close', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const meters = page.locator('.mix-bar').getByRole('button', { name: 'Meters' }), bad = file('Notes.wav', Buffer.from('not a sound'));
  await meters.click();
  await panel(page).getByLabel('Reference file').setInputFiles(bad);
  await expect(panel(page).getByRole('alert')).toHaveText('This file could not be read as sound.');
  await panel(page).getByLabel('Reference file').setInputFiles(file('Finished.wav', wav(6, (t) => 0.5 * sine(1000, t))));
  await expect(panel(page).getByText(/Finished −6\.\d LUFS, true peak −6\.\d dB/)).toBeVisible();
  await expect(panel(page).getByText('Play or measure the song first.')).toBeVisible();
  const which = panel(page).getByRole('group', { name: 'What this device plays' });
  await which.getByRole('button', { name: 'Reference' }).click();
  await expect.poll(async () => Number(await panel(page).getByRole('slider', { name: 'Place in the reference' }).inputValue())).toBeGreaterThan(0.4);
  await panel(page).getByRole('button', { name: 'Measure the whole song' }).click();
  await expect(panel(page).getByText(/(The reference|The song) is turned down by \d+\.\d dB|Both are equally loud/)).toBeVisible({ timeout: 20_000 });
  await expect(panel(page).getByText('what has played so far')).toHaveCount(0);
  // Stop is for everything that sounds.
  await play(page); await page.waitForTimeout(600); await play(page);
  await expect(which.getByRole('button', { name: 'Song' })).toHaveAttribute('aria-pressed', 'true');
  await which.getByRole('button', { name: 'Reference' }).click();
  await meters.click(); await meters.click();
  await expect(which.getByRole('button', { name: 'Song' })).toHaveAttribute('aria-pressed', 'true');
  await panel(page).getByRole('button', { name: 'Remove' }).click();
  await expect(panel(page).getByRole('button', { name: 'Choose a file' })).toBeVisible();
});

test('the faders of a folder move together once they are tied, as one step', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const mixer = page.locator('.mixer'), level = (name: string) => strip(page, name).locator('.strip-db'), fader = (name: string) => mixer.getByRole('slider', { name: `${name} volume` });
  await strip(page, 'Chords').locator('.strip-name').click();
  await strip(page, 'Bass').locator('.strip-name').click({ modifiers: ['Shift'] });
  await mixer.getByRole('button', { name: 'What to do with the chosen channels' }).click();
  await page.getByRole('menuitem', { name: 'Folder' }).click();
  await page.getByRole('menuitem', { name: 'New folder', exact: true }).click();
  const link = mixer.getByRole('button', { name: 'Move the faders of Folder together' });
  const before = [await level('Chords').textContent(), await level('Bass').textContent()].map(Number);
  await fader('Chords').press('ArrowDown');
  await expect(level('Bass')).toHaveText(before[1].toFixed(1));
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await link.click(); await expect(link).toHaveAttribute('aria-pressed', 'true');
  await fader('Chords').press('PageDown');
  await expect(level('Chords')).not.toHaveText(before[0].toFixed(1));
  const after = [await level('Chords').textContent(), await level('Bass').textContent()].map(Number);
  expect(Math.abs((after[0] - before[0]) - (after[1] - before[1]))).toBeLessThan(0.11); expect(after[1]).toBeLessThan(before[1] - 0.3);
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(level('Chords')).toHaveText(before[0].toFixed(1)); await expect(level('Bass')).toHaveText(before[1].toFixed(1));
  await expect(link).toHaveAttribute('aria-pressed', 'true');
});

test('the measurement lists the loudness of each section', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'both' });
  await page.getByRole('button', { name: 'Add a section' }).or(page.getByRole('button', { name: 'Add section' })).first().click();
  const pick = page.getByRole('menuitem').first();
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await page.locator('.mix-bar').getByText('Mastering').click();
  await page.locator('.mastering').getByRole('button', { name: 'Measure the song' }).click();
  const parts = page.getByRole('table', { name: 'Loudness of each section' });
  await expect(parts.getByRole('row')).toHaveCount(2, { timeout: 25_000 });
  await expect(parts.getByRole('row').first()).toHaveText(/Verse.*−\d+\.\d/);
});
