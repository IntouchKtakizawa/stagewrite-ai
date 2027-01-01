// What simulated customers stumbled over in the review of version 5.
import { expect, test } from '@playwright/test';
import { addTrack, emptyProject, newTrack, type Project } from '../../src/state/project';
import { seedJournal, storedSong } from './song';
import { openStudio } from './studio';

test('after a dialog, Space plays the song and leaves the button alone that was clicked before', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer' });
  const mute = page.locator('.arr-head').getByRole('button', { name: 'Mute Bass' }), stop = page.getByRole('button', { name: /^(Stop|Pause)/ }).first();
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(stop).toBeVisible();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  // Reached with the keyboard, a button keeps Space for itself.
  await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  await expect(mute).toBeFocused();
  await page.keyboard.press('Space');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
});

test('the tuner listens to the input that was chosen for recording, and names it', async ({ browser }) => {
  const own = await browser.browserType().launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-audio-output'] });
  try {
    const page = await (await own.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'], baseURL: test.info().project.use.baseURL })).newPage();
    await openStudio(page, { mode: 'studio', editor: 'mixer' });
    const second = await page.evaluate(async () => { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default').at(-1)!; });
    await page.evaluate((device) => localStorage.setItem('sw4:input', JSON.stringify({ device })), second.deviceId);
    await page.reload();
    await page.locator('.topbar').getByRole('button', { name: 'Tuner' }).click();
    await page.getByRole('button', { name: 'Start tuner' }).click();
    await expect(page.getByText(`Listening to ${second.label}`)).toBeVisible();
    await page.getByRole('button', { name: 'Choose another input' }).click();
    await expect(page.getByRole('dialog', { name: 'Recording' })).toBeVisible();
  } finally { await own.close(); }
});

test('without a MIDI keyboard, the big button records from the keys on the screen', async ({ page }) => {
  await page.addInitScript(() => { delete (Navigator.prototype as { requestMIDIAccess?: unknown }).requestMIDIAccess; });
  await page.addInitScript((p) => { if (sessionStorage.getItem('song')) return; sessionStorage.setItem('song', '1'); localStorage.setItem('stagewrite3:journal', p); localStorage.setItem('stagewrite3:current', 'touch'); },
    seedJournal({ ...addTrack(emptyProject(), { ...newTrack('piano', 'Keys'), id: 'keys' }), id: 'touch' }));
  await openStudio(page, { mode: 'studio', level: 'simple', editor: 'chords' });
  await page.locator('.arr-head[aria-label="Keys"] .arr-head-name').click();
  const button = page.getByRole('button', { name: 'Record notes on Keys' });
  await button.click();
  await expect(page.getByRole('tab', { name: 'Play' })).toHaveAttribute('aria-selected', 'true');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lcd-position')).toContainText('1.2.');
  await page.getByRole('button', { name: 'C4', exact: true }).first().click();
  await button.click();
  await expect.poll(async () => (await storedSong<Project>(page)).sections.flatMap((s) => s.notes.keys ?? []).map((n) => n.pitch)).toEqual([60]);
});

test('the print key never prints the studio itself, also in a song with nothing to print', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Make a beat' }).click();
  await expect(page.locator('.transport')).toBeVisible();
  await page.evaluate(() => { window.addEventListener('keydown', (e) => { if (e.key === 'p') document.body.dataset.kept = `${e.defaultPrevented} ${document.activeElement?.tagName}.${document.activeElement?.className}`; }); });
  await page.keyboard.press('ControlOrMeta+p');
  await expect(page.locator('body')).toHaveAttribute('data-kept', /^true/);
  await expect(page.getByText('There are no words or chords to print yet.')).toBeVisible();
});

test('in Simple the level of the drums is set in Details, and only theirs changes', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Make a beat' }).click();
  await page.locator('.arr-head[aria-label="Drums"] .arr-head-name').click();
  const before = (await storedSong<Project>(page)).playback.mix, field = page.getByLabel('Volume', { exact: true });
  await field.fill('-12'); await field.press('Enter');
  await expect.poll(async () => (await storedSong<Project>(page)).playback.mix.drums).toBeCloseTo(0.25, 1);
  const { drums: _now, ...others } = (await storedSong<Project>(page)).playback.mix, { drums: _was, ...same } = before;
  expect(others).toEqual(same);
});
