// Whole pieces of work, from the first file to the finished one, as a person does them in the built app.
// What comes out is measured. The microphone is the browser's stand-in, which beeps.
import { expect, test } from '@playwright/test';
import { PPQ, apart, bring, effect, exportAs, file, fixture, loud, mixdown, muteBand, record, saved, sine, song, studio, tone, wav } from './work';

test.use({ launchOptions: { args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } });

test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

for (const type of ['mp3', 'm4a', 'aac', 'flac', 'ogg', 'aiff']) {
  test(`a beat comes in from ${type}`, async ({ browser }) => {
    const { page, errors } = await studio(browser);
    await muteBand(page);
    await bring(page, fixture(`beat.${type}`));
    await expect.poll(async () => (await song(page)).clips?.length).toBe(1);
    // Some formats put a moment of silence around the sound.
    expect(Math.abs((await song(page)).clips[0].length - 4)).toBeLessThan(0.12);
    const y = await mixdown(page);
    expect(tone(y, 90, 0, 3.9)).toBeGreaterThan(5 * tone(y, 400, 0, 3.9));
    expect(tone(y, 2400, 0, 3.9)).toBeGreaterThan(3 * tone(y, 5000, 0, 3.9));
    expect(errors).toEqual([]);
  });
}

test('A: a singer records over a beat, adds effects, comes back to it and exports', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, errors } = await studio(browser);
  await muteBand(page);
  await bring(page, fixture('beat.mp3'));
  await record(page, 3500);
  await expect.poll(async () => (await song(page)).clips.length).toBe(2);
  const beat = (await song(page)).tracks.find((t) => /beat/i.test(t.name))!.name, voice = (await song(page)).tracks.at(-1)!.name;
  const before = await mixdown(page);
  await effect(page, voice, 'Compressor'); await effect(page, voice, 'Reverb');
  await saved(page);
  const now = await song(page), strip = now.strips[now.tracks.at(-1)!.id];
  expect(strip.inserts.map((i) => i.type)).toEqual(['compressor', 'reverb']);
  await page.reload();
  await expect(page.locator('.arr-clip')).toHaveCount(2);
  const after = await mixdown(page);
  expect(apart(before, after)).toBeGreaterThan(0.01);
  // The beat is there, and with it silent the voice is left.
  expect(tone(after, 90, 0, 3.9)).toBeGreaterThan(0.01);
  await page.locator('.arr-head').getByRole('button', { name: `Mute ${beat}`, exact: true }).click();
  const alone = await mixdown(page);
  expect(tone(alone, 90, 0, 3.4)).toBeLessThan(tone(after, 90, 0, 3.4) / 10); expect(loud(alone, 0, 3.4)).toBeGreaterThan(0.002);
  expect(errors).toEqual([]);
});

test('B: a producer cuts a record into sixteen, plays it anew and places it in the song', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, errors } = await studio(browser, 'sampler');
  await muteBand(page);
  // Each sixteenth of the record has a pitch of its own.
  await page.getByLabel('Choose a file: audio file').setInputFiles(file('Old record.wav', wav(4, (t) => { const n = Math.floor(t * 4), into = t % 0.25; return 0.6 * sine(300 + 100 * n, t) * Math.min(1, into * 400, (0.25 - into) * 400); })));
  await page.getByRole('button', { name: 'Cut into pads' }).click();
  await page.getByRole('combobox', { name: 'Cut', exact: true }).selectOption('parts');
  await page.getByRole('combobox', { name: 'Parts' }).selectOption('16');
  await page.getByRole('button', { name: 'Cut into 16' }).click();
  await expect(page.getByRole('button', { name: /^Pad \d+, Slice/ })).toHaveCount(16);
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await page.keyboard.press('Space');
  // The song starts once its sounds are there. Its first two slices have to be over before they are played again.
  await expect(page.locator('.lcd-position .lcd-big')).not.toHaveText('1.1.1');
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Pad 1, Slice 1', exact: true }).focus();
  // Slices last a quarter of a second. The gaps leave room for a busy computer, so that no two sound at once.
  for (const k of ['Digit1', 'Digit2', 'KeyV']) { await page.keyboard.down(k); await page.waitForTimeout(300); await page.keyboard.up(k); await page.waitForTimeout(400); }
  await page.getByRole('button', { name: 'Recording is on' }).click();
  await page.keyboard.press('Space');
  const played = async () => { const s = await song(page), t = s.tracks.findLast((x) => x.patch)!; return s.sections.flatMap((x) => x.notes[t.id] ?? []).sort((a, b) => a.start - b.start); };
  await expect.poll(async () => (await played()).map((n) => n.pitch)).toEqual([36, 37, 51]);
  const y = await mixdown(page), bpm = (await song(page)).bpm, second = (tick: number) => (tick / PPQ) * (60 / bpm);
  const notes = await played();
  // Every hit sounds in its place with the slice it stands for: the first, the second and the last.
  [300, 400, 1800].forEach((hz, i) => { const t = second(notes[i].start); for (const other of [300, 400, 1800]) if (other !== hz) expect(tone(y, hz, t + 0.02, t + 0.12)).toBeGreaterThan(4 * tone(y, other, t + 0.02, t + 0.12)); });
  expect(errors).toEqual([]);
});

test('C: a remix of three parts is brought to the tempo of the song, treated, automated and exported', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, errors } = await studio(browser);
  await muteBand(page);
  // Eight beats at 90 BPM; the song goes at 104.
  const beats = (hz: number) => wav(8 * (60 / 90), (t) => { const x = t % (60 / 90); return 0.7 * sine(hz, x) * Math.exp(-x * 14); });
  await bring(page, [file('Low 90 bpm.wav', beats(110)), file('Middle 90 bpm.wav', beats(700)), file('High 90 bpm.wav', beats(2500))]);
  await expect.poll(async () => (await song(page)).clips.length).toBe(3);
  for (let i = 0; i < 3; i++) {
    await page.locator('.arr-clip').nth(i).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Match the tempo of the song' }).click();
    await expect.poll(async () => (await song(page)).clips.filter((c) => Math.abs(c.stretch - 90 / 104) < 0.01).length, { timeout: 20_000 }).toBe(i + 1);
  }
  const parts = (await song(page)).tracks.filter((t) => /90/.test(t.name)).map((t) => t.name);
  await effect(page, parts[2], 'Stereo delay');
  // The low part fades away.
  await page.getByRole('button', { name: 'Show automation' }).click();
  const line = page.getByRole('slider', { name: new RegExp(`^Volume automation of ${parts[0]}`) });
  await line.scrollIntoViewIfNeeded();
  const r = (await line.boundingBox())!;
  await page.mouse.click(r.x + r.width * 0.3, r.y + r.height - 8);
  await expect.poll(async () => (await song(page)).automation[0]?.points.length).toBe(2);
  const down = (await song(page)).automation[0].points[1], bpm = (await song(page)).bpm, at = (down.tick / PPQ) * (60 / bpm);
  const y = await mixdown(page), beat = 60 / bpm;
  // The hits are on the beats of the song now.
  for (let i = 1; i < 8; i++) expect(loud(y, i * beat, i * beat + 0.1), `beat ${i + 1}`).toBeGreaterThan(1.5 * loud(y, i * beat - 0.12, i * beat - 0.02));
  const last = Math.min(7, Math.ceil(at / beat)) * beat;
  expect(tone(y, 110, last, last + 0.2)).toBeLessThan(tone(y, 110, 0, 0.2) / 5);
  expect(tone(y, 700, last, last + 0.2)).toBeGreaterThan(tone(y, 700, 0, 0.2) / 2);
  expect(errors).toEqual([]);
});

test('D: a recording becomes an instrument, plays a melody and is kept as a preset', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, errors } = await studio(browser);
  await muteBand(page);
  await record(page, 2500);
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  await page.locator('.arr-clip').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open in sampler' }).click();
  const editor = page.getByRole('region', { name: 'Sampler editor' });
  await expect(editor).toBeVisible();
  // The take begins with silence that is longer than a short note.
  await editor.getByRole('button', { name: 'One shot', exact: true }).click();
  await editor.getByRole('button', { name: 'Instrument menu' }).click();
  await page.getByRole('menuitem', { name: 'Save as an instrument…' }).click();
  await page.getByLabel('Name', { exact: true }).fill('My beep');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved “My beep” in your instruments')).toBeVisible();
  // A melody, written in the piano roll of the new track.
  const track = (await song(page)).tracks.at(-1)!;
  await page.getByRole('tab', { name: 'Piano roll' }).click();
  const grid = page.locator('.pr-grid, .roll-grid, [data-roll-grid]').first(), r = (await grid.boundingBox())!;
  for (const [x, y] of [[0.05, 0.3], [0.2, 0.45], [0.35, 0.2]]) await page.mouse.dblclick(r.x + r.width * x, r.y + r.height * y);
  await expect.poll(async () => (await song(page)).sections.flatMap((s) => s.notes[track.id] ?? []).length).toBe(3);
  const clipTrack = (await song(page)).tracks.at(-2)!.name;
  await page.locator('.arr-head').getByRole('button', { name: `Mute ${clipTrack}`, exact: true }).click();
  expect(loud(await mixdown(page))).toBeGreaterThan(0.0005);
  // The preset is there for another song too.
  await saved(page);
  await page.reload();
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  expect((await song(page)).tracks.at(-1)!.patch!.type).toBe('sampler');
  expect(errors).toEqual([]);
});

test('E: a package carries recordings, pads, effects and automation to another device, and sounds the same', async ({ browser }) => {
  test.setTimeout(120_000);
  const { page: one } = await studio(browser, 'sampler');
  await muteBand(one);
  await one.getByLabel('Choose a file: audio file').setInputFiles(file('Hits.wav', wav(2, (t) => 0.6 * sine(500 + 200 * Math.floor(t * 2), t) * Math.exp(-(t % 0.5) * 6))));
  await one.getByRole('button', { name: 'Cut into pads' }).click();
  await one.getByRole('combobox', { name: 'Cut', exact: true }).selectOption('parts');
  await one.getByRole('combobox', { name: 'Parts' }).selectOption('16');
  await one.getByRole('button', { name: 'Cut into 16' }).click();
  await one.getByRole('button', { name: 'Record', exact: true }).click();
  await one.keyboard.press('Space');
  await one.waitForTimeout(500);
  await one.getByRole('button', { name: 'Pad 1, Slice 1', exact: true }).focus();
  for (const k of ['Digit1', 'KeyQ']) { await one.keyboard.down(k); await one.waitForTimeout(150); await one.keyboard.up(k); await one.waitForTimeout(100); }
  await one.getByRole('button', { name: 'Recording is on' }).click();
  await one.keyboard.press('Space');
  await bring(one, fixture('beat.flac'));
  await one.getByRole('tab', { name: 'Mixer' }).click();
  await saved(one);
  const beat = (await song(one)).tracks.find((t) => /beat/i.test(t.name))!.name;
  await effect(one, beat, 'Vowel filter');
  await one.getByRole('button', { name: 'Show automation' }).click();
  await one.getByLabel(`Control to automate on ${beat}`).selectOption({ label: 'Pan' });
  await one.getByRole('slider', { name: new RegExp(`^Pan automation of ${beat}`) }).focus();
  await one.keyboard.press('Enter');
  await one.keyboard.press('Shift+ArrowUp');
  await saved(one);
  const sent = await song(one), before = await mixdown(one), pack = await exportAs(one, /Package/);
  expect(loud(before)).toBeGreaterThan(0.005);

  const { page: two, errors } = await studio(browser);
  await two.keyboard.press('ControlOrMeta+i');
  await two.getByLabel('File to import').setInputFiles({ name: pack.name, mimeType: 'application/octet-stream', buffer: pack.data });
  await expect(two.getByText('With 2 sound files')).toBeVisible();
  await two.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(two.locator('dialog[open]')).toHaveCount(0);
  await expect(two.getByText(/not on this device, so/)).toHaveCount(0);
  await saved(two);
  const got = await song(two);
  expect(got.tracks.map((t) => [t.name, t.patch?.type, t.patch?.pads?.length])).toEqual(sent.tracks.map((t) => [t.name, t.patch?.type, t.patch?.pads?.length]));
  expect(got.automation).toEqual(sent.automation); expect(got.strips).toEqual(sent.strips);
  const after = await mixdown(two);
  expect(after.length).toBe(before.length); expect(apart(before, after)).toBeLessThan(1e-4);
  expect(errors).toEqual([]);
});
