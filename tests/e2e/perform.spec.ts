// Playing by hand: recording, keeping what was played, the choice of a keyboard, and pedals and wheels.
import { expect, test, type Page } from '@playwright/test';
import { seedJournal, storedSong } from './song';

interface Note { pitch: number; start: number; dur: number; vel: number }
interface Point { tick: number; control: number; value: number }
interface Song { sections: { name: string; bars: number; notes: Record<string, Note[]>; controls?: Record<string, Point[]> }[]; tracks: { id: string }[]; schemaVersion: number }

const BAR = 1920;
const song = (page: Page) => storedSong<Song>(page);
const notes = async (page: Page, section = 0) => (await song(page)).sections[section].notes.lead ?? [];
const points = async (page: Page, section = 0) => (await song(page)).sections[section].controls?.lead ?? [];

/** Two keyboards that the test plays, or none. */
async function keyboards(page: Page, names = ['Test keys', 'Other keys']) {
  await page.addInitScript((list) => {
    const inputs = list.map((name) => ({ name, state: 'connected', onmidimessage: null as ((e: unknown) => void) | null }));
    Object.assign(window, { __play: (bytes: number[], k = 0) => inputs[k].onmidimessage?.({ data: new Uint8Array(bytes), timeStamp: performance.now() }) });
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => ({ inputs: new Map(inputs.map((x, i) => [String(i), x])), onstatechange: null }) });
  }, names);
}
const send = (page: Page, bytes: number[], k = 0) => page.evaluate(([b, i]) => (window as unknown as { __play: (b: number[], k: number) => void }).__play(b as number[], i as number), [bytes, k] as const);

async function open(page: Page, extra: Record<string, unknown> = {}, bars = [16, 4]) {
  const now = Date.now();
  await page.addInitScript(([journal]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', journal);
    localStorage.setItem('stagewrite3:current', 'perform');
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', editor: 'piano', pane: 'editor' }));
  }, [seedJournal({
    schemaVersion: 4, id: 'perform', name: 'Perform', tonic: 0, mode: 'major', bpm: 120, timeSig: { num: 4, den: 4 },
    tracks: [{ id: 'lead', name: 'Lead', instrument: 'piano' }, { id: 'low', name: 'Low', instrument: 'bass' }],
    sections: bars.map((b, i) => ({ id: `s${i}`, name: `Part ${i + 1}`, chords: [], repeat: 1, bars: b, notes: {} })),
    activeSection: 0, playback: { drumsOn: false, humanize: false, swing: 0, loop: false }, createdAt: now - 1000, updatedAt: now, ...extra,
  })]);
  await page.goto('/');
  await expect(page.getByRole('application')).toBeVisible();
}
const record = (page: Page) => page.getByRole('button', { name: 'Record', exact: true });
const until = (page: Page, place: RegExp) => expect(page.locator('.lcd-position .lcd-big')).toHaveText(place, { timeout: 15_000 });

test('a take goes on while another editor is open, with its pedal and wheels, in one undo step', async ({ page }) => {
  await keyboards(page);
  await open(page);
  await record(page).click();
  await page.keyboard.press('Space');
  await until(page, /1\.2\./);
  await send(page, [0xb0, 64, 127]);
  await send(page, [0x90, 60, 100]);
  await page.waitForTimeout(150);
  await send(page, [0x80, 60, 0]);
  await page.getByRole('tab', { name: 'Mixer' }).click();
  await send(page, [0x90, 64, 90]);
  await send(page, [0xe0, 0, 127]);
  await page.waitForTimeout(250);
  await send(page, [0xe0, 0, 64]);
  await send(page, [0x80, 64, 0]);
  await send(page, [0xb0, 64, 0]);
  await page.getByRole('tab', { name: 'Piano roll' }).click();
  await expect(record(page)).toHaveAttribute('aria-pressed', 'true');
  await send(page, [0x90, 67, 80]); await page.waitForTimeout(100); await send(page, [0x80, 67, 0]);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await notes(page)).map((n) => n.pitch)).toEqual([60, 64, 67]);
  // As long as the key was down: the pedal is kept as a pedal.
  expect((await notes(page))[0].dur).toBeLessThan(480);
  const moves = await points(page);
  expect(moves.filter((x) => x.control === 64).map((x) => x.value)).toEqual([1, 0]);
  expect(moves.filter((x) => x.control === 128).map((x) => x.value)).toEqual([127 / 128, 0.5]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => [(await notes(page)).length, (await points(page)).length]).toEqual([0, 0]);
});

test('notes land where they were heard after the tempo has changed, and in the section that was playing', async ({ page }) => {
  await keyboards(page);
  // Half as fast from the second bar on. The first section ends after two bars.
  await open(page, { bpm: 240, tempo: [{ id: 't', tick: BAR, bpm: 60 }] }, [2, 4]);
  await record(page).click();
  await page.keyboard.press('Space');
  const press = async (pitch: number, at: number) => {
    const heard = await page.evaluate(async ([p, tick]) => {
      const read = () => { const [bar, beat, step] = document.querySelector('.lcd-position .lcd-big')!.textContent!.trim().split('.').map((x) => parseInt(x, 10)); return (bar - 1) * 1920 + (beat - 1) * 480 + ((step || 1) - 1) * 120; };
      while (read() < tick) await new Promise((ok) => { requestAnimationFrame(ok); });
      const play = (window as unknown as { __play: (b: number[]) => void }).__play, now = read();
      play([0x90, p, 100]);
      await new Promise((ok) => { setTimeout(ok, 500); });
      play([0x80, p, 0]);
      return now;
    }, [pitch, at] as const);
    return heard;
  };
  const one = await press(60, BAR + 480), two = await press(62, BAR * 2 + 480);
  await page.keyboard.press('Space');
  await expect.poll(async () => [(await notes(page)).length, (await notes(page, 1)).length]).toEqual([1, 1]);
  const [a] = await notes(page), [b] = await notes(page, 1);
  // The display counts in sixteenths, so a note lies less than two of them after what it said.
  for (const off of [a.start - one, b.start + BAR * 2 - two]) { expect(off).toBeGreaterThan(-60); expect(off).toBeLessThan(240); }
  // Half a second at 60 is a quarter of a beat times two: 240 ticks. At the first tempo it would be 960.
  for (const n of [a, b]) { expect(n.dur).toBeGreaterThan(220); expect(n.dur).toBeLessThan(420); }
});

test('quantises while recording when asked, and remembers it', async ({ page }) => {
  await keyboards(page);
  await open(page);
  await page.getByRole('button', { name: 'Recording options' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Quantise while recording' }).click();
  await record(page).click();
  await page.keyboard.press('Space');
  await until(page, /1\.2\./);
  for (const pitch of [60, 62, 64]) { await send(page, [0x90, pitch, 100]); await page.waitForTimeout(170); await send(page, [0x80, pitch, 0]); }
  await page.keyboard.press('Space');
  await expect.poll(async () => (await notes(page)).length).toBe(3);
  expect((await notes(page)).map((n) => n.start % 120)).toEqual([0, 0, 0]);
  await page.reload();
  await page.getByRole('button', { name: 'Recording options' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Quantise while recording' })).toHaveAttribute('aria-checked', 'true');
});

test('keeps what was just played without recording: at the playhead, from the last pause on, in one step', async ({ page }) => {
  await keyboards(page);
  await open(page, {}, [1]);
  await page.keyboard.press('Shift+R');
  await expect(page.getByText('Nothing was played yet.')).toBeVisible();
  await page.getByRole('button', { name: 'MIDI keyboard' }).click();
  await send(page, [0x90, 48, 100]); await send(page, [0x80, 48, 0]);
  await page.waitForTimeout(4300);
  await send(page, [0xb0, 64, 127]);
  await send(page, [0x90, 60, 100]); await page.waitForTimeout(1500); await send(page, [0x80, 60, 0]);
  await send(page, [0x90, 64, 70]); await page.waitForTimeout(1000); await send(page, [0x80, 64, 0]);
  await send(page, [0xb0, 64, 0]);
  expect(await notes(page)).toEqual([]);
  await page.keyboard.press('Shift+R');
  await expect(page.getByText('Kept 2 notes on Lead.')).toBeVisible();
  await expect.poll(async () => (await notes(page)).length).toBe(2);
  const got = await notes(page);
  expect(got.map((n) => [n.pitch, n.vel])).toEqual([[60, 100], [64, 70]]);
  expect(got[0].start).toBe(0);
  // One and a half seconds are three beats at 120. The song was one bar long, so it had to grow.
  expect(got[1].start).toBeGreaterThan(1400); expect(got[1].start).toBeLessThan(1800);
  expect((await song(page)).sections[0].bars).toBe(2);
  expect((await points(page)).filter((x) => x.control === 64).map((x) => x.value)).toEqual([1, 0]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => [(await notes(page)).length, (await song(page)).sections[0].bars]).toEqual([0, 1]);
});

test('keeps what was played along with the song where it was heard', async ({ page }) => {
  await keyboards(page);
  await open(page);
  await page.getByRole('button', { name: 'MIDI keyboard' }).click();
  await page.keyboard.press('Space');
  await until(page, /1\.3\./);
  await send(page, [0x90, 60, 100]); await page.waitForTimeout(250); await send(page, [0x80, 60, 0]);
  await page.waitForTimeout(600);
  await page.keyboard.press('Space');
  expect(await notes(page)).toEqual([]);
  await page.keyboard.press('Shift+R');
  await expect.poll(async () => (await notes(page)).length).toBe(1);
  const [n] = await notes(page);
  expect(n.start).toBeGreaterThanOrEqual(950); expect(n.start).toBeLessThan(1440);
});

test('listens only to the keyboard and the channel that were chosen', async ({ page }) => {
  await keyboards(page);
  await open(page);
  await page.getByRole('button', { name: 'MIDI keyboard' }).click();
  const choose = async (menu: RegExp, item: string) => { await page.getByRole('button', { name: 'Recording options' }).click(); await page.getByRole('menuitem', { name: menu }).click(); await page.getByRole('menuitemcheckbox', { name: item, exact: true }).click(); };
  await choose(/MIDI input/, 'Other keys');
  await choose(/MIDI channel/, 'Channel 3');
  await record(page).click();
  await page.keyboard.press('Space');
  await until(page, /1\.2\./);
  for (const [status, k, pitch] of [[0, 0, 50], [2, 0, 51], [0, 1, 52], [2, 1, 53]]) { await send(page, [0x90 + status, pitch, 100], k); await page.waitForTimeout(120); await send(page, [0x80 + status, pitch, 0], k); }
  await page.keyboard.press('Space');
  await expect.poll(async () => (await notes(page)).map((n) => n.pitch)).toEqual([53]);
});

test('says when there is no keyboard, and when the browser cannot have one', async ({ page }) => {
  await keyboards(page, []);
  await open(page);
  await record(page).click();
  await expect(page.getByText('No MIDI keyboard found.')).toBeVisible();
  await page.evaluate(() => { Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: undefined }); });
  await page.getByRole('button', { name: 'MIDI keyboard' }).click();
  await expect(page.getByText('No MIDI keyboard found.')).toHaveCount(0);
  await record(page).click();
  await expect(page.getByText('This browser cannot connect to MIDI keyboards.')).toBeVisible();
  await expect(record(page)).toHaveAttribute('aria-pressed', 'false');
});
