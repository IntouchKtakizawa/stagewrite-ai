// The nine pieces of work that version 5 promises, done in the built app as a person does them, and measured.
// The microphone is the browser's stand-in, which beeps, and the MIDI keyboard is a stand-in too.
import { inflateRawSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { parseMidi } from '../../src/audio/midiParse';
import { apart, bring, effect, exportAs, file, loud, mixdown, record, saved, sine, song, studio, tone, wav } from './work';

test.use({ launchOptions: { args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } });
test.setTimeout(90_000);
test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

const heads = (page: Page) => page.locator('.arr-head').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
const empty = async (page: Page) => { await page.keyboard.press('Alt+Shift+N'); await expect.poll(() => heads(page)).toEqual([]); };
async function remove(page: Page, name: string) {
  await page.locator(`.arr-head[aria-label="${name}"] .arr-head-name`).click();
  await page.keyboard.press('Alt+Shift+Backspace');
  await expect(page.locator(`.arr-head[aria-label="${name}"]`)).toHaveCount(0);
}

test('A: empty project, record vocals, edit, effects, export', async ({ browser }) => {
  const { page, errors } = await studio(browser);
  await empty(page);
  await record(page, 3000);
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);
  const [name] = await heads(page), whole = (await song(page)).clips[0].length;
  await page.locator('.arr-clip').first().click();
  await page.keyboard.press('Home');
  const dry = await mixdown(page);
  expect(loud(dry, 0, 2)).toBeGreaterThan(0.002);
  await effect(page, name, 'Three-band EQ');
  await effect(page, name, 'Reverb');
  await saved(page);
  const wet = await mixdown(page);
  expect(apart(dry, wet)).toBeGreaterThan(0.005);
  expect((await song(page)).clips[0].length).toBeCloseTo(whole, 5);
  expect(await heads(page)).toEqual([name]);
  expect(errors).toEqual([]);
});

test('B: empty project, import an instrumental, record over it, mix, export', async ({ browser }) => {
  const { page, errors } = await studio(browser);
  await empty(page);
  await bring(page, file('Instrumental.wav', wav(4, (t) => 0.3 * sine(220, t))));
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);
  await record(page, 2500);
  await expect.poll(async () => (await song(page)).clips.length).toBe(2);
  const names = await heads(page);
  expect(names).toHaveLength(2);
  const both = await mixdown(page), beat = names.find((n) => /instrumental/i.test(n))!, voice = names.find((n) => n !== beat)!;
  expect(tone(both, 220, 0.5, 2)).toBeGreaterThan(0.05);
  await page.locator('.arr-head').getByRole('button', { name: `Mute ${beat}`, exact: true }).click();
  const alone = await mixdown(page);
  expect(tone(alone, 220, 0.5, 2)).toBeLessThan(tone(both, 220, 0.5, 2) / 20);
  expect(loud(alone, 0, 2.5)).toBeGreaterThan(0.001);
  expect(voice).toBeTruthy();
  expect(errors).toEqual([]);
});

test('C: a MIDI track, a part played on a keyboard, put right in the piano roll, exported as MIDI', async ({ browser }) => {
  const { page, errors } = await studio(browser, 'piano');
  // The stand-in keyboard has to be there before the page looks for one.
  await page.addInitScript(() => {
    const input = { id: '1', name: 'Test keys', state: 'connected', type: 'input', onmidimessage: null as ((e: unknown) => void) | null };
    (window as unknown as { __play: (...b: number[]) => void }).__play = (...bytes) => input.onmidimessage?.({ data: new Uint8Array(bytes), timeStamp: performance.now() });
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => ({ inputs: new Map([['1', input]]), onstatechange: null }) });
  });
  await page.reload();
  const play = (...bytes: number[]) => page.evaluate((b) => (window as unknown as { __play: (...x: number[]) => void }).__play(...b), bytes);
  await empty(page);
  await page.getByRole('button', { name: 'Add track' }).first().click();
  await page.getByRole('menuitem', { name: /^Instrument/ }).click();
  await page.getByRole('menuitem', { name: 'Grand piano' }).click();
  await expect.poll(() => heads(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await page.keyboard.press('Space');
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(/1\.2\./, { timeout: 15_000 });
  for (const n of [60, 64, 67]) { await play(0x90, n, 100); await page.waitForTimeout(250); await play(0x80, n, 0); await page.waitForTimeout(150); }
  await page.keyboard.press('Space');
  const notes = async () => (await song(page)).sections?.flatMap((x) => Object.values(x.notes).flat()).sort((a, b) => a.start - b.start).map((n) => n.pitch);
  await expect.poll(notes).toEqual([60, 64, 67]);
  await page.getByRole('button', { name: /^Recording is on|^Record$/ }).last().click();
  await page.locator('.pr-scroll').focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ArrowUp');
  await expect.poll(notes).toEqual([61, 65, 68]);
  const { name, data } = await exportAs(page, /^MIDI/);
  expect(name).toMatch(/\.mid$/);
  const pitches = parseMidi(new Uint8Array(data)).parts.flatMap((t) => t.notes).map((n) => n.pitch).sort((a, b) => a - b);
  expect(pitches).toEqual([61, 65, 68]);
  expect(errors).toEqual([]);
});

test('D: chords made for you, every track deleted, then a song by hand', async ({ browser }) => {
  const { page, errors } = await studio(browser, 'chords');
  await page.keyboard.press('Alt+N');
  await expect.poll(async () => (await heads(page)).length).toBe(4);
  for (const n of await heads(page)) await remove(page, n);
  await saved(page);
  await page.reload();
  await expect(page.locator('.arr')).toBeVisible();
  expect(await heads(page)).toEqual([]);
  // A new genre and more sections used to bring the band back.
  await page.getByRole('button', { name: /^Add section/ }).first().click();
  expect(await heads(page)).toEqual([]);
  await bring(page, file('Riff.wav', wav(2, (t) => 0.4 * sine(330, t))));
  await expect.poll(() => heads(page)).toEqual(['Riff']);
  const y = await mixdown(page);
  expect(tone(y, 330, 0.2, 1.8)).toBeGreaterThan(0.1);
  expect(errors).toEqual([]);
});

/** The files in a ZIP. */
function unzip(b: Buffer) {
  const out: Record<string, Buffer> = {};
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  for (let i = 0, at = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    const packed = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), n = b.readUInt16LE(at + 28), head = b.readUInt32LE(at + 42);
    const from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28), raw = b.subarray(from, from + size);
    out[b.toString('utf8', at + 46, at + 46 + n)] = packed ? inflateRawSync(raw) : raw;
    at += 46 + n + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}

test('E: samples become a kit, the kit plays a beat, and the stems come out', async ({ browser }) => {
  const { page, errors } = await studio(browser, 'sampler');
  await empty(page);
  await page.getByLabel('Choose a file: audio file').setInputFiles(file('Hits.wav', wav(2, (t) => { const into = t % 0.5; return 0.7 * sine([90, 900, 300, 1500][Math.floor(t * 2)] ?? 0, t) * Math.exp(-into * 12); })));
  await page.getByRole('button', { name: 'Cut into pads' }).click();
  await page.getByRole('combobox', { name: 'Cut', exact: true }).selectOption('parts');
  await page.getByRole('combobox', { name: 'Parts' }).selectOption('4');
  await page.getByRole('button', { name: 'Cut into 4', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Pad \d+, Slice/ })).toHaveCount(4);
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await page.keyboard.press('Space');
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Pad 1, Slice 1', exact: true }).focus();
  for (const k of ['Digit1', 'Digit2', 'Digit1', 'Digit2']) { await page.keyboard.down(k); await page.waitForTimeout(90); await page.keyboard.up(k); await page.waitForTimeout(160); }
  await page.getByRole('button', { name: 'Recording is on' }).click();
  await page.keyboard.press('Space');
  await expect.poll(async () => (await song(page)).sections?.flatMap((x) => Object.values(x.notes).flat()).length).toBe(4);
  const names = await heads(page), { name, data } = await exportAs(page, /^Stems/), files = unzip(data);
  expect(name).toMatch(/\.zip$/);
  expect(Object.keys(files).filter((f) => f.endsWith('.wav'))).toHaveLength(names.length);
  const sounds = Object.values(files).map((f) => { let peak = 0; for (let i = 100; i + 2 < f.length; i += 3) peak = Math.max(peak, Math.abs(f.readIntLE(i - (i - 44) % 3, 3)) / 2 ** 23); return peak; });
  expect(Math.max(...sounds)).toBeGreaterThan(0.05);
  expect(errors).toEqual([]);
});

test('F: three takes, the best parts of two, put in tune, and mastered', async ({ browser }) => {
  const { page, errors } = await studio(browser);
  // A singer who is out of tune: every take has a pitch of its own, a little beside a note of C major.
  await page.addInitScript(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices), voices: [OscillatorNode, number][] = [];
    // The microphone stays open between takes, so the singer changes notes and not the stream.
    let pitch = 432;
    (window as unknown as { __sing: (hz: number) => void }).__sing = (hz) => { pitch = hz; for (const [o, n] of voices) o.frequency.value = hz * n; };
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (!c?.audio) return open(c);
      const ctx = new AudioContext(), out = ctx.createMediaStreamDestination(), level = ctx.createGain();
      level.gain.value = 0.25; level.connect(out);
      for (const n of [1, 2, 3, 4]) { const o = ctx.createOscillator(), g = ctx.createGain(); g.gain.value = 1 / n; o.frequency.value = pitch * n; o.connect(g).connect(level); o.start(); voices.push([o, n]); }
      return out.stream;
    };
  });
  await page.reload();
  await empty(page);
  const clips = async () => (await song(page)).clips as unknown as { mute: boolean; start: number; take?: number }[];
  for (const [i, hz] of [432, 338, 226].entries()) { const n = i + 1; await page.evaluate((x) => (window as unknown as { __sing: (hz: number) => void }).__sing(x), hz); await record(page, 3200); await expect.poll(async () => (await clips()).length).toBe(n); }
  await page.getByRole('button', { name: 'Show 3 takes' }).click();
  await expect(page.locator('.take-clip')).toHaveCount(3);
  const swipe = async (take: number, from: number, to: number) => {
    const r = (await page.locator('.take-clip').nth(take - 1).boundingBox())!, y = r.y + r.height / 2;
    await page.mouse.move(r.x + r.width * from, y); await page.mouse.down();
    await page.mouse.move(r.x + r.width * ((from + to) / 2), y, { steps: 4 }); await page.mouse.move(r.x + r.width * to, y, { steps: 4 }); await page.mouse.up();
  };
  const heard = async () => (await clips()).filter((c) => !c.mute).sort((a, b) => a.start - b.start).map((c) => c.take);
  await swipe(1, 0.01, 0.5);
  await swipe(2, 0.5, 0.99);
  await expect.poll(async () => (await heard()).filter((t) => t !== 3)).toEqual([1, 2]);
  const [name] = await heads(page), raw = await mixdown(page), whole = raw.length / 48000;
  expect(whole).toBeGreaterThan(2.5);
  const early = [0.4, 1.2] as const, late = [2, 2.8] as const;
  expect(tone(raw, 432, ...early)).toBeGreaterThan(4 * tone(raw, 338, ...early));
  expect(tone(raw, 338, ...late)).toBeGreaterThan(4 * tone(raw, 432, ...late));
  await effect(page, name, 'Pitch correction');
  const tuned = await mixdown(page);
  expect(tone(tuned, 440, ...early)).toBeGreaterThan(4 * tone(tuned, 432, ...early));
  expect(tone(tuned, 329.63, ...late)).toBeGreaterThan(4 * tone(tuned, 338, ...late));
  await page.keyboard.press('Escape');
  await page.locator('.mix-bar').getByText('Mastering').click();
  const view = page.locator('.mastering');
  await view.getByRole('button', { name: /Use this chain|Replace the chain/ }).click();
  const master = async () => (await song(page)).strips.master?.inserts.map((i) => i.type) ?? [];
  await expect.poll(async () => (await master()).length).toBeGreaterThan(1);
  const done = await mixdown(page);
  expect((await master()).at(-1)).toBe('limiter');
  expect(apart(done, tuned)).toBeGreaterThan(0.01); expect(loud(done, 0.4, 2.8)).toBeGreaterThan(0.05);
  expect(done.reduce((m, x) => Math.max(m, Math.abs(x)), 0)).toBeLessThanOrEqual(1);
  // Every take is still there, whole.
  expect((await clips()).length).toBeGreaterThanOrEqual(3);
  expect(errors).toEqual([]);
});

test('G: the source of a sidechain is deleted, playback goes on, and undo joins them again', async ({ browser }) => {
  const { page, errors } = await studio(browser);
  await empty(page);
  await bring(page, [file('Pad.wav', wav(4, (t) => 0.3 * sine(500, t))), file('Kick.wav', wav(4, (t) => (t % 0.5 < 0.2 ? 0.8 * sine(60, t) : 0)))]);
  await expect.poll(async () => (await song(page)).clips.length).toBe(2);
  await effect(page, 'Pad', 'Compressor');
  await page.getByRole('combobox', { name: /moved by/i }).selectOption({ label: 'Kick' });
  const side = async () => { const s = await song(page), pad = s.tracks.find((t) => t.name === 'Pad'); return (s.strips?.[pad?.id ?? '']?.inserts[0] as { side?: string } | undefined)?.side; };
  await expect.poll(side).toBeTruthy();
  const pumped = await mixdown(page), was = await side();
  await page.keyboard.press('Space');
  await page.waitForTimeout(500);
  await remove(page, 'Kick');
  await page.waitForTimeout(500);
  await page.keyboard.press('Space');
  const free = await mixdown(page);
  expect(tone(free, 60, 0.1, 3)).toBeLessThan(0.001);
  expect(tone(free, 500, 0.1, 3)).toBeGreaterThan(0.05);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => heads(page)).toHaveLength(2);
  expect(await side()).toBe(was);
  expect(apart(pumped, await mixdown(page))).toBeLessThan(1e-4);
  expect(errors).toEqual([]);
});

test('H: a song of version 4 opens, is used, saved, and opens again, and its old version is kept', async ({ browser }) => {
  const { page, errors } = await studio(browser);
  // A new song has players, which version 4 knew nothing of.
  await page.getByRole('button', { name: 'Sound as before version 6' }).click();
  await page.locator('.arr-head').getByRole('button', { name: 'Mute Bass' }).click();
  const version = async () => (await song(page) as unknown as { schemaVersion?: number }).schemaVersion;
  await expect.poll(version).toBe(4);
  const before = await mixdown(page);
  await remove(page, 'Drums');
  await expect.poll(version).toBe(5);
  await page.reload();
  await expect(page.locator('.arr')).toBeVisible();
  expect(await heads(page)).not.toContain('Drums');
  expect(apart(before, await mixdown(page))).toBeGreaterThan(0.01);
  const kept = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('stagewrite3'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const all = await new Promise<{ label: string; project: { schemaVersion: number; band?: string[] } }[]>((ok) => { const r = db.transaction('snapshots').objectStore('snapshots').getAll(); r.onsuccess = () => ok(r.result); });
    db.close();
    return all.filter((s) => /StageWrite 4/.test(s.label)).map((s) => s.project.schemaVersion);
  });
  expect(kept).toEqual([4]);
  expect(errors).toEqual([]);
});

test('I: one song made at all three levels, and nothing is lost on the way up or down', async ({ browser }) => {
  const { page, errors } = await studio(browser);
  const level = (name: string) => page.getByRole('group', { name: 'How much is shown' }).getByRole('button', { name, exact: true }).click();
  const state = async () => { const { updatedAt: _u, ...rest } = await song(page) as unknown as Record<string, unknown>; return rest; };
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).first();

  // Simple: a recording is brought in, next to the band.
  await level('Simple');
  await bring(page, file('hum.wav', wav(4, (t) => 0.3 * sine(330, t))));
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);

  // Studio: an effect. Advanced: another one.
  await level('Studio');
  await page.getByRole('tab', { name: 'Mixer' }).click();
  await effect(page, 'hum', 'Compressor');
  await level('Advanced');
  await effect(page, 'hum', 'Stereo delay');
  await saved(page);
  const made = await state(), before = await mixdown(page);
  expect(tone(before, 330)).toBeGreaterThan(0.01);
  // Browsers do not add channels in the same order each time, so two mixes at one level differ by a few last bits too.
  // A compressor and a delay hand that on, up to 1.1e-5 was measured. Less than 5e-5, 86 dB below full level, counts as the same.
  const same = 5e-5;
  expect(apart(before, await mixdown(page)), 'two mixes at one level').toBeLessThan(same);

  // Down to Simple, a reload there, and up again.
  for (const name of ['Simple', 'Studio', 'Simple']) { await level(name); expect(await state(), name).toEqual(made); }
  expect(apart(before, await mixdown(page)), 'the sound in Simple').toBeLessThan(same);
  await page.reload();
  await expect(page.locator('.arr')).toBeVisible();
  expect(await state(), 'after a reload in Simple').toEqual(made);

  // Work in Simple leaves what it does not show alone, and Undo takes back only that work, also from another level.
  await page.locator('.arr-head').getByRole('button', { name: 'Mute Bass' }).click();
  await expect.poll(state).not.toEqual(made);
  await level('Advanced');
  await undo.click();
  await expect.poll(state).toEqual(made);
  await page.getByRole('tab', { name: 'Mixer' }).click();
  for (const name of ['Compressor', 'Stereo delay']) await expect(page.getByRole('button', { name: new RegExp(`^${name}`) }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
