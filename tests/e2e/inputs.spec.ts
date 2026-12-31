// Recording as a person sets it up, in the built app. The microphone is the stand-in of Chrome: it beeps, says that
// it has two channels with the same sound, and there are two more of it to choose from. No real device was used.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { openStudio } from './studio';

const ARGS = ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
test.use({ launchOptions: { args: ARGS }, permissions: ['microphone'] });

interface Song { clips: { start: number; trackId: string; mute: boolean }[]; tracks: { id: string; name: string; kind?: string }[]; strips: Record<string, { inserts: unknown[] }> }
const song = (page: Page) => storedSong<Song>(page, { clips: [], tracks: [], strips: {} });
const record = (page: Page) => page.getByRole('button', { name: 'Record audio' });
const armButton = (page: Page, name: string) => page.locator('.arr-head').getByRole('button', { name: `Arm ${name} for recording` });
const settings = (page: Page) => page.getByRole('dialog', { name: 'Recording', exact: true });
async function template(page: Page, name: string) {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await page.getByRole('menuitem', { name: 'File' }).or(page.getByRole('button', { name: 'File', exact: true })).first().click();
  await page.getByRole('menuitem', { name: 'New from template' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('.pj-template').filter({ hasText: name }).click();
  await dialog.getByRole('button', { name: /^(Start|Create|Open|Use)/ }).click();
  await expect(dialog).toHaveCount(0);
}
async function take(page: Page, ms = 1200) {
  await record(page).click();
  await expect(page.locator('.arr-live').first()).toBeVisible();
  await page.waitForTimeout(ms);
  await record(page).click();
  await expect(page.locator('.arr-live')).toHaveCount(0);
}
/** Refuses the microphone until the page is told otherwise, and counts how often it is asked for. */
const refuse = (page: Page, message: string) => page.addInitScript((m) => {
  const w = window as unknown as { allow: boolean }, get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = (c) => (w.allow ? get(c) : Promise.reject(new DOMException(m, 'NotAllowedError')));
}, message);
const allow = (page: Page) => page.evaluate(() => { (window as unknown as { allow: boolean }).allow = true; });

test('after a recording template, Record uses the prepared track with its effects and adds none', async ({ page }) => {
  await template(page, 'Record over a beat');
  await take(page);
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);
  const s = await song(page), at = s.tracks.find((t) => t.id === s.clips[0].trackId)!;
  expect(s.tracks.map((t) => t.name)).toEqual(['Beat', 'Vocal']);
  expect(at.name).toBe('Vocal');
  expect(s.strips[at.id].inserts.length).toBe(2);
});

test('the track that is chosen, or armed, is the one that records', async ({ page }) => {
  await template(page, 'Vocal recording');
  await page.locator('.arr-head[aria-label="Double"] .arr-head-name').click();
  await take(page);
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);
  await armButton(page, 'Harmony left').click();
  await expect(armButton(page, 'Harmony left')).toHaveAttribute('aria-pressed', 'true');
  await expect(armButton(page, 'Double')).toHaveAttribute('aria-pressed', 'false');
  await take(page);
  await expect.poll(async () => (await song(page)).clips.length).toBe(2);
  const s = await song(page);
  expect(s.clips.map((c) => s.tracks.find((t) => t.id === c.trackId)!.name).sort()).toEqual(['Double', 'Harmony left']);
  expect(s.tracks.length).toBe(4);
});

test('two tracks record at once, each from its own input, and one undo takes both away', async ({ page }) => {
  await template(page, 'Podcast');
  await armButton(page, 'Host').click();
  await expect(page.getByRole('group', { name: 'Recording input' })).toBeVisible();
  await page.getByRole('button', { name: /^Recording input: Fake Default/ }).click();
  await expect(settings(page).locator('[data-delivered]')).toContainText('delivers 2 channels at 44.1 kHz, without call processing. Both channels carry the same sound.');
  await settings(page).getByRole('combobox', { name: 'Also record' }).selectOption({ label: 'Guest' });
  await expect(settings(page).getByRole('region', { name: 'Guest' }).getByRole('combobox', { name: 'Channels' })).toHaveValue('two');
  await expect(settings(page).getByRole('region', { name: 'Host' }).getByRole('combobox', { name: 'Channels' })).toHaveValue('one');
  await page.screenshot({ path: test.info().outputPath('two-tracks.png') });
  await page.keyboard.press('Escape');
  await expect(page.locator('.arr-head .arm[aria-pressed="true"]')).toHaveCount(2);
  await record(page).click();
  await expect(page.locator('.arr-live')).toHaveCount(2);
  await page.waitForTimeout(1300);
  await page.screenshot({ path: test.info().outputPath('two-tracks-recording.png') });
  await record(page).click();
  await expect.poll(async () => (await song(page)).clips.length).toBe(2);
  const [a, b] = (await song(page)).clips;
  expect(a.start).toBe(b.start);
  expect(a.trackId).not.toBe(b.trackId);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.arr-clip')).toHaveCount(0);
  // The button of one track lets go of that one only.
  await armButton(page, 'Guest').click();
  await expect(page.locator('.arr-head .arm[aria-pressed="true"]')).toHaveCount(1);
  await armButton(page, 'Guest').click({ modifiers: ['Shift'] });
  await expect(page.locator('.arr-head .arm[aria-pressed="true"]')).toHaveCount(2);
});

test('a refused microphone is explained with the way back, adds no track, and can be tried again', async ({ page }) => {
  await refuse(page, 'Permission denied');
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const heads = await page.locator('.arr-head').count();
  await record(page).click();
  await expect(page.getByText('The browser is not allowed to use the microphone.')).toBeVisible();
  await expect(page.locator('.arr-head')).toHaveCount(heads);
  await page.getByRole('button', { name: 'How to allow it' }).click();
  await expect(settings(page).getByRole('alert').getByRole('listitem')).toHaveText(['Click the icon at the left end of the address bar.', 'Turn Microphone on.', 'Come back here and try again.']);
  await page.screenshot({ path: test.info().outputPath('refused.png') });
  await allow(page);
  await settings(page).getByRole('button', { name: 'Try again' }).click();
  await expect(settings(page).getByRole('alert')).toHaveCount(0);
  await expect(settings(page).locator('[data-delivered]')).toBeVisible();
  await expect(page.locator('.arr-head')).toHaveCount(heads + 1);
});

test('arming with R says why it failed, and the message goes when a recording starts', async ({ page }) => {
  await refuse(page, 'Permission denied by system');
  await template(page, 'Vocal recording');
  await armButton(page, 'Lead vocal').click();
  const toast = page.locator('.toast').filter({ hasText: 'This computer does not let the browser use the microphone.' });
  await expect(toast).toBeVisible();
  await expect(armButton(page, 'Lead vocal')).toHaveAttribute('aria-pressed', 'false');
  await allow(page);
  await record(page).click();
  await expect(page.locator('.arr-live')).toBeVisible();
  await expect(toast).toHaveCount(0);
  await record(page).click();
});

test('the delay is remembered for each input, and for the sound buffer it was measured with', async ({ page }) => {
  await template(page, 'Vocal recording');
  await armButton(page, 'Lead vocal').click();
  await page.getByRole('button', { name: /^Recording input: / }).click();
  const input = settings(page).getByRole('combobox', { name: 'Input', exact: true }), delay = settings(page).getByRole('spinbutton', { name: 'Input delay in milliseconds' });
  const got = settings(page).locator('[data-delivered]');
  await input.selectOption({ label: 'Fake Audio Input 1' });
  await expect(got).toContainText('Fake Audio Input 1');
  await delay.fill('12.5');
  await input.selectOption({ label: 'Fake Audio Input 2' });
  await expect(got).toContainText('Fake Audio Input 2');
  await expect(delay).toHaveValue('');
  await delay.fill('31');
  await input.selectOption({ label: 'Fake Audio Input 1' });
  await expect(got).toContainText('Fake Audio Input 1');
  await expect(delay).toHaveValue('12.5');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('group', { name: 'Sound buffer' }).getByRole('button', { name: 'Long' }).click();
  await expect(page.locator('[data-output-delay]')).toHaveText(/ms$/);
  await page.getByRole('button', { name: 'Close settings' }).click();
  // The track is armed again by itself after the sound was opened anew.
  await page.getByRole('button', { name: /^Recording input: / }).click();
  await expect(delay).toHaveValue('');
  await expect(settings(page)).toContainText('measured with another output, sample rate or sound buffer');
});

test('the screen is kept awake while recording, asked for again when the page comes back, and let go of after it', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { locks: { on: boolean; drop: () => void }[] };
    w.locks = [];
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => {
      const t = new EventTarget() as EventTarget & { release: () => Promise<void> }, l = { on: true, drop: () => { l.on = false; t.dispatchEvent(new Event('release')); } };
      t.release = async () => l.drop();
      w.locks.push(l);
      return t;
    } } });
  });
  const locks = () => page.evaluate(() => (window as unknown as { locks: { on: boolean }[] }).locks.map((l) => l.on));
  await template(page, 'Vocal recording');
  await armButton(page, 'Lead vocal').click();
  await expect(armButton(page, 'Lead vocal')).toHaveAttribute('aria-pressed', 'true');
  expect(await locks()).toEqual([]);
  await record(page).click();
  await expect(page.locator('.arr-live')).toBeVisible();
  expect(await locks()).toEqual([true]);
  // The browser takes it away while the page is hidden.
  await page.evaluate(() => { (window as unknown as { locks: { drop: () => void }[] }).locks[0].drop(); document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(locks).toEqual([false, true]);
  await record(page).click();
  await expect.poll(locks).toEqual([false, false]);
});

test('wireless sound is warned about once, and does not stop the recording', async ({ page }) => {
  await page.addInitScript(() => {
    const list = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
    navigator.mediaDevices.enumerateDevices = async () => (await list()).map((d) => (d.kind === 'audiooutput' && d.deviceId === 'default' ? { kind: d.kind, deviceId: d.deviceId, groupId: d.groupId, label: 'Default - Headset (Bluetooth)', toJSON: () => ({}) } as MediaDeviceInfo : d));
  });
  await template(page, 'Vocal recording');
  await armButton(page, 'Lead vocal').click();
  const warning = page.locator('.toast').filter({ hasText: 'Bluetooth' });
  await expect(warning).toHaveCount(1);
  await warning.getByRole('button', { name: 'Dismiss' }).click();
  await take(page);
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);
  await expect(warning).toHaveCount(0);
});

test('how the input is heard is chosen beside what it costs, and names what is left out', async ({ page }) => {
  await template(page, 'Vocal recording');
  await armButton(page, 'Lead vocal').click();
  await page.getByRole('button', { name: /^Recording input: / }).click();
  const hear = settings(page).getByRole('group', { name: 'Hear the input' });
  await expect(hear.getByRole('button', { name: 'Off' })).toHaveAttribute('aria-pressed', 'true');
  await expect(settings(page).locator('[data-monitor-delay]')).toHaveCount(0);
  await hear.getByRole('button', { name: 'With effects' }).click();
  await expect(settings(page).locator('[data-monitor-delay]')).toHaveText(/^(About|At least) \d+ ms late/);
  await expect(settings(page).getByRole('switch', { name: 'Low delay' })).toHaveAttribute('aria-checked', 'true');
  await page.screenshot({ path: test.info().outputPath('monitoring.png') });
  await hear.getByRole('button', { name: 'Direct' }).click();
  await expect(settings(page).getByRole('switch', { name: 'Low delay' })).toHaveCount(0);
});

for (const [width, height] of [[1280, 800], [1100, 800], [1024, 768], [768, 1024], [390, 844]]) {
  test(`the input shown beside the transport fits a screen ${width} wide`, async ({ page }) => {
    await template(page, 'Podcast');
    const beyond = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    // At 768 the bar is one pixel too wide with nothing armed as well.
    const before = await beyond();
    expect(before).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1440, height: 900 });
    await armButton(page, 'Host').first().click();
    await armButton(page, 'Guest').first().click({ modifiers: ['Shift'] });
    await expect(page.locator('.arr-head .arm[aria-pressed="true"]')).toHaveCount(2);
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath(`armed-${width}.png`) });
    const out = await page.evaluate(() => {
      const over = [...document.querySelectorAll<HTMLElement>('.transport *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1); });
      return over.map((e) => e.className);
    });
    expect(out).toEqual([]);
    expect(await beyond()).toBe(before);
  });
}

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1440, height: 900 } });
  test('two armed tracks leave the transport as high as it was', async ({ page }) => {
    await template(page, 'Podcast');
    await page.setViewportSize({ width: 1180, height: 820 });
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const height = () => page.locator('.transport').evaluate((e) => e.getBoundingClientRect().height), before = await height();
    await armButton(page, 'Host').click();
    await armButton(page, 'Guest').click({ modifiers: ['Shift'] });
    await expect(page.locator('.transport-end .in-clip')).toHaveCount(2);
    expect(await height()).toBe(before);
    await page.screenshot({ path: test.info().outputPath('touch.png') });
  });
});

test('on a phone the recording settings open from the playback options', async ({ page }) => {
  await template(page, 'Podcast');
  await armButton(page, 'Host').click();
  await expect(armButton(page, 'Host')).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  // The bar is another one as soon as the screen is narrow.
  await expect(page.locator('.transport-end button')).toHaveCount(1);
  await page.locator('.transport-end button').click();
  await page.getByRole('button', { name: /^Recording input: / }).click();
  await settings(page).getByRole('combobox', { name: 'Channels' }).selectOption('two');
  await expect(settings(page).getByRole('combobox', { name: 'Channels' })).toHaveValue('two');
  await page.screenshot({ path: test.info().outputPath('phone.png') });
});

test('the settings that the live version stored are taken over', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('sw4:input', JSON.stringify({ device: null, channels: 'two', gain: 0.5, monitor: true, punch: true, delay: 17 })); } });
  await template(page, 'Vocal recording');
  await armButton(page, 'Lead vocal').click();
  await page.getByRole('button', { name: /^Recording input: / }).click();
  const d = settings(page);
  await expect(d.getByRole('combobox', { name: 'Channels' })).toHaveValue('two');
  await expect(d.locator('.rec-gain output')).toHaveText('-6.0 dB');
  await expect(d.getByRole('group', { name: 'Hear the input' }).getByRole('button', { name: 'With effects' })).toHaveAttribute('aria-pressed', 'true');
  await expect(d.getByRole('spinbutton', { name: 'Input delay in milliseconds' })).toHaveValue('17');
  await expect(d.getByRole('switch', { name: /inside the loop region/ })).toHaveAttribute('aria-checked', 'true');
});

test('a silent input and processing that stayed on are said, an unplugged one is offered again, and the count-in is at hand', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { mic: MediaStreamTrack }, get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await get(c), t = s.getAudioTracks()[0], real = t.getSettings.bind(t);
      t.getSettings = () => ({ ...real(), echoCancellation: true });
      w.mic = t;
      return s;
    };
  });
  const happens = (what: string) => page.evaluate((e) => (window as unknown as { mic: MediaStreamTrack }).mic.dispatchEvent(new Event(e)), what);
  await template(page, 'Vocal recording');
  await armButton(page, 'Lead vocal').click();
  await page.getByRole('button', { name: /^Recording input: / }).click();
  await expect(settings(page).locator('.rec-warn')).toContainText('The browser keeps echo cancellation on');
  await happens('mute');
  await expect(settings(page)).toContainText('The input is silent.');
  await happens('unmute');
  await expect(settings(page)).not.toContainText('The input is silent.');
  await settings(page).getByRole('switch', { name: 'Count-in' }).click();
  await expect.poll(async () => ((await song(page)) as unknown as { playback: { countIn: boolean } }).playback.countIn).toBe(true);
  await page.keyboard.press('Escape');
  await happens('ended');
  await expect(armButton(page, 'Lead vocal')).toHaveAttribute('aria-pressed', 'false');
  await page.evaluate(() => navigator.mediaDevices.dispatchEvent(new Event('devicechange')));
  await page.getByRole('button', { name: 'Arm again' }).click();
  await expect(armButton(page, 'Lead vocal')).toHaveAttribute('aria-pressed', 'true');
});
