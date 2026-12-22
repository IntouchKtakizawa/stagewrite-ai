import { expect, test, type Page } from '@playwright/test';

interface Note { id: string; pitch: number; start: number; dur: number; vel: number }
interface Song { tracks: { id: string; name: string }[]; sections: { id: string; notes: Record<string, Note[]> }[]; activeSection: number; playback: { loop: boolean } }

const BAR = 1920;
const note = (id: string, start: number, pitch: number, dur = 240, vel = 90): Note => ({ id, start, pitch, dur, vel });
const PHRASE = [note('a', 0, 60), note('b', 480, 64), note('c', 960, 67), note('d', 1440, 72)];

/** Open a song by writing it where the app keeps its crash journal, as an ordinary reload leaves it. Runs once, so a reload keeps later edits. */
async function seed(page: Page, notes: Note[], extra: Record<string, unknown> = {}, section: Record<string, unknown> = {}) {
  const now = Date.now();
  const song = {
    schemaVersion: 3, id: 'roll', name: 'Roll test', tonic: 0, mode: 'major', bpm: 120, timeSig: { num: 4, den: 4 },
    tracks: [{ id: 'lead', name: 'Lead', instrument: 'piano' }, { id: 'low', name: 'Low', instrument: 'bass' }],
    sections: [{ id: 's1', name: 'Verse', chords: [0, 5, 7, 0].map((root, i) => ({ id: `c${i}`, root, quality: '', beats: 4 })), repeat: 1, bars: 4, notes: { lead: notes }, ...section },
      { id: 's2', name: 'Chorus', chords: [], repeat: 1, bars: 2, notes: {} }],
    activeSection: 0, playback: { drumsOn: false, humanize: false, swing: 0, loop: true }, createdAt: now - 1000, updatedAt: now, ...extra,
  };
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', JSON.stringify({ project: s, closing: true }));
    localStorage.setItem('stagewrite3:current', s.id);
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', editor: 'piano', pane: 'editor' }));
  }, song);
  await page.goto('/');
}
async function open(...args: Parameters<typeof seed>) {
  await seed(...args);
  await expect(args[0].getByRole('application')).toBeVisible();
}

/** The song as it is kept: the crash journal while an edit is on its way to the database, the database after that. */
const song = (page: Page) => page.evaluate(async () => {
  const key = Object.keys(localStorage).find((k) => k.startsWith('stagewrite3:journal:roll:'));
  if (key) return (JSON.parse(localStorage.getItem(key)!) as { project: Song }).project;
  return new Promise<Song>((resolve, reject) => {
    const open = indexedDB.open('stagewrite3');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const q = open.result.transaction('songs').objectStore('songs').get('roll'); q.onsuccess = () => { open.result.close(); resolve(q.result as Song); }; };
  });
});
const lead = async (page: Page) => (await song(page)).sections[0].notes.lead ?? [];
const starts = async (page: Page) => (await lead(page)).map((n) => [n.start, n.pitch]);

/** Pixel position of a tick and pitch, read from the size and scroll of the grid. `content` is the drawable length. */
async function at(page: Page, tick: number, pitch: number, content = 5 * BAR) {
  const g = await page.locator('.pr-scroll').evaluate((el) => {
    const r = el.getBoundingClientRect(), s = el.querySelector<HTMLElement>('.pr-sizer')!;
    return { x: r.x - el.scrollLeft, y: r.y - el.scrollTop, w: parseFloat(s.style.width), h: parseFloat(s.style.height) };
  });
  return { x: g.x + (tick * g.w) / content, y: g.y + ((127 - pitch + 0.5) * g.h) / 128 };
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, during?: () => Promise<void>) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await during?.();
  await page.mouse.up();
}

test('draws, moves, resizes, copies and erases with the pointer, one undo step each', async ({ page }) => {
  await open(page, []);
  await page.keyboard.press('b');
  await drag(page, await at(page, 250, 64), await at(page, 730, 64));
  await expect.poll(() => lead(page)).toMatchObject([{ start: 240, dur: 480, pitch: 64 }]);

  await page.keyboard.press('v');
  // A pause longer than the history's typing window must not split the drag into two steps.
  await drag(page, await at(page, 480, 64), await at(page, 960, 67), () => page.waitForTimeout(1400));
  await expect.poll(() => lead(page)).toMatchObject([{ start: 720, dur: 480, pitch: 67 }]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => starts(page)).toEqual([[240, 64]]);

  const end = await at(page, 718, 64);
  await drag(page, { x: end.x - 2, y: end.y }, await at(page, 1200, 64));
  await expect.poll(() => lead(page)).toMatchObject([{ start: 240, dur: 960 }]);

  await page.keyboard.down('Alt');
  await drag(page, await at(page, 600, 64), await at(page, 600, 60));
  await page.keyboard.up('Alt');
  await expect.poll(() => starts(page)).toEqual([[240, 60], [240, 64]]);

  await page.keyboard.press('b');
  const p = await at(page, 700, 66), q = await at(page, 700, 58);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(q.x, q.y);
  await page.mouse.up({ button: 'right' });
  await expect.poll(() => starts(page)).toEqual([]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => starts(page)).toEqual([[240, 60], [240, 64]]);
});

test('Escape cancels a drag, and undo or a track change in the middle of one is safe', async ({ page }) => {
  await open(page, PHRASE);
  const before = await starts(page);
  const undo = page.getByRole('button', { name: /undo/i }).first();
  await drag(page, await at(page, 100, 60), await at(page, 900, 70), () => page.keyboard.press('Escape'));
  await page.waitForTimeout(300);
  expect(await starts(page)).toEqual(before);
  if (await undo.count()) await expect(undo).toBeDisabled();

  const p = await at(page, 100, 60);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => starts(page)).toContainEqual([0, 61]);
  await drag(page, await at(page, 100, 61), await at(page, 900, 70), () => page.keyboard.press('ControlOrMeta+z'));
  await page.waitForTimeout(300);
  expect(await starts(page)).toEqual(before);
});

test('double-click adds and deletes, and a marquee selects', async ({ page }) => {
  await open(page, PHRASE);
  const p = await at(page, 250, 69);
  await page.mouse.dblclick(p.x, p.y);
  await expect.poll(() => starts(page)).toContainEqual([240, 69]);
  await page.waitForTimeout(450);
  await page.mouse.dblclick(p.x, p.y);
  await expect.poll(() => starts(page)).toEqual(PHRASE.map((n) => [n.start, n.pitch]));

  await drag(page, await at(page, 300, 70), await at(page, 1300, 62));
  await expect(page.getByRole('status').filter({ hasText: '2 notes selected' })).toBeAttached();
  await expect(page.getByRole('list', { name: 'Selected notes' }).getByRole('listitem')).toHaveCount(2);
  await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(() => starts(page)).toEqual([[0, 60], [480, 76], [960, 79], [1440, 72]]);
});

test('edits from the keyboard: choose, copy, paste, duplicate, scale steps, split', async ({ page }) => {
  await open(page, PHRASE);
  await page.getByRole('application').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('C4, bar 1 beat 1, length 1/8, velocity 90').first()).toBeAttached();
  await page.keyboard.press('ControlOrMeta+ArrowUp');
  await expect.poll(() => starts(page)).toContainEqual([0, 62]);
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => starts(page)).toContainEqual([600, 64]);

  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(async () => (await lead(page)).length).toBe(8);
  expect((await lead(page))[4]).toMatchObject({ start: BAR, pitch: 62 });
  await page.keyboard.press('Backspace');
  await expect.poll(async () => (await lead(page)).length).toBe(4);

  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+x');
  await expect.poll(async () => (await lead(page)).length).toBe(0);
  await page.keyboard.press('.');
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(async () => (await starts(page))[0]).toEqual([BAR, 62]);
});

test('quantise never makes the section longer, and pasting past the end says so', async ({ page }) => {
  await open(page, [note('late', 4 * BAR - 30, 60, 60), note('off', 130, 62)]);
  await page.getByRole('application').focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('q');
  await expect.poll(() => starts(page)).toEqual([[120, 62], [4 * BAR - 120, 60]]);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(250);
  expect(await starts(page)).toEqual([[120, 62], [4 * BAR - 120, 60]]);
  await page.keyboard.press('ControlOrMeta+d');
  await expect(page.getByText('would start after the end of Verse')).toBeVisible();
});

test('drawing in the faded bar makes the section longer', async ({ page }) => {
  await open(page, []);
  const p = await at(page, 4 * BAR + 10, 64);
  await page.keyboard.press('b');
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => starts(page)).toEqual([[4 * BAR, 64]]);
  // Five bars now, so there is a sixth to draw in, and the same place on screen is unchanged.
  expect(Math.abs((await at(page, 4 * BAR + 10, 64, 6 * BAR)).x - p.x)).toBeLessThan(2);
  // One undo takes back the note and the bar it needed.
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => starts(page)).toEqual([]);
  await expect.poll(async () => Math.abs((await at(page, 4 * BAR + 10, 64, 5 * BAR)).x - p.x)).toBeLessThan(2);
});

test('the grid follows an odd metre', async ({ page }) => {
  await open(page, [], { timeSig: { num: 7, den: 8 } }, { chords: [], bars: 4 });
  await page.getByRole('combobox', { name: 'Grid' }).selectOption('1/4');
  await page.getByRole('button', { name: 'Draw tool' }).click();
  const p = await at(page, 1680 + 500, 64, 5 * 1680);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => starts(page)).toEqual([[1680 + 480, 64]]);
});

test('velocities: drag one, shift a group, draw a ramp, one undo step each', async ({ page }) => {
  await open(page, [note('a', 0, 60, 240, 90), note('b', 480, 64, 240, 70), note('c', 960, 67, 240, 90), note('d', 1440, 72, 240, 90)]);
  const lane = (await page.locator('.pr-velocity').boundingBox())!;
  const y = (vel: number) => lane.y + 12 + (1 - vel / 127) * (lane.height - 14);
  const x = async (t: number) => (await at(page, t, 60)).x + 2;
  const vels = async () => (await lead(page)).map((n) => n.vel);
  const undo = async () => { await page.keyboard.press('ControlOrMeta+z'); await expect.poll(vels).toEqual([90, 70, 90, 90]); };
  await drag(page, { x: await x(480), y: y(70) }, { x: await x(480), y: y(40) });
  await expect.poll(async () => Math.abs((await vels())[1] - 40)).toBeLessThanOrEqual(2);
  await undo();
  // Everything selected: the pulled note sets the distance and the others keep their differences.
  await page.keyboard.press('ControlOrMeta+a');
  await drag(page, { x: await x(480), y: y(70) }, { x: await x(480), y: y(50) });
  await expect.poll(async () => { const v = await vels(); return Math.abs(v[1] - 50) <= 2 && v[0] === v[1] + 20 && v[2] === v[0] && v[3] === v[0]; }).toBe(true);
  await undo();
  await page.keyboard.press('Escape');
  await drag(page, { x: (await x(0)) + 30, y: y(20) }, { x: await x(1500), y: y(120) });
  await expect.poll(async () => { const v = await vels(); return v[0] === 90 && v[1] < v[2] && v[2] < v[3] && v[3] > 105; }).toBe(true);
  await undo();
});

test('a tiny pane at every zoom limit still draws where the pointer is', async ({ page }) => {
  test.slow(); // 320 key presses, one at a time.
  const messages: string[] = [];
  page.on('pageerror', (e) => messages.push(e.message));
  await page.setViewportSize({ width: 1024, height: 420 });
  await open(page, []);
  await page.getByRole('separator', { name: 'Resize arrangement' }).focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowDown');
  const grid = page.getByRole('application');
  await grid.focus();
  await page.keyboard.press('b');
  for (const keys of [['=', ']'], ['=', '['], ['-', ']'], ['-', '[']]) {
    for (const key of keys) for (let i = 0; i < 40; i++) await page.keyboard.press(key);
    const g = await page.locator('.pr-scroll').evaluate((el) => {
      const r = el.getBoundingClientRect(), z = el.querySelector<HTMLElement>('.pr-sizer')!;
      return { x: r.x, y: r.y, w: r.width, h: r.height, left: el.scrollLeft, top: el.scrollTop, sw: parseFloat(z.style.width), sh: parseFloat(z.style.height) };
    });
    expect(g.h).toBeGreaterThan(20);
    expect(g.sw).toBeGreaterThan(0); expect(g.sw).toBeLessThan(1e6);
    expect(g.sh).toBeGreaterThan(0); expect(g.sh).toBeLessThan(1e5);
    const px = g.x + 40, py = g.y + g.h / 2;
    await page.mouse.click(px, py);
    await expect.poll(async () => (await lead(page)).length).toBe(1);
    const [n] = await lead(page);
    const tick = ((px - g.x + g.left) * 5 * BAR) / g.sw;
    expect(n.pitch).toBe(127 - Math.floor(((py - g.y + g.top) * 128) / g.sh));
    // A sixteenth grid is finer than a pixel at some zooms, so allow for either.
    expect(Math.abs(n.start - tick)).toBeLessThanOrEqual(Math.max(120, (3 * 5 * BAR) / g.sw));
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await lead(page)).length).toBe(0);
  }
  expect(messages).toEqual([]);
});

test('the ruler seeks and sets a loop, and the playhead follows a repeated section', async ({ page }) => {
  await open(page, PHRASE, {}, { repeat: 2 });
  const ruler = (await page.locator('.pr-ruler').boundingBox())!;
  const x = async (t: number) => (await at(page, t, 60)).x;
  const left = () => page.locator('[data-playhead]').evaluate((el) => ({ x: new DOMMatrix(getComputedStyle(el).transform).m41, shown: getComputedStyle(el).visibility }));
  await page.mouse.click((await x(BAR)) + 1, ruler.y + 8);
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(/2\.1\.1/);
  // Bar 6 of the song is bar 2 of the second time through: the same place in the roll.
  const first = await left();
  for (let i = 0; i < 4; i++) await page.keyboard.press('.');
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(/6\.1\.1/);
  await expect.poll(async () => Math.abs((await left()).x - first.x)).toBeLessThan(1);
  for (let i = 0; i < 4; i++) await page.keyboard.press('.');
  await expect.poll(async () => (await left()).shown).toBe('hidden');

  await page.keyboard.press('Home');
  await page.keyboard.down('Shift');
  await drag(page, { x: await x(BAR), y: ruler.y + 8 }, { x: await x(2 * BAR), y: ruler.y + 8 });
  await page.keyboard.up('Shift');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Stop' }).first()).toBeVisible();
  // One bar at 120 bpm lasts two seconds; after more than that the playhead is still inside the loop.
  await page.waitForTimeout(4600);
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(/\s2\./);
  await page.keyboard.press('Space');
});

async function fakeMidi(page: Page) {
  await page.addInitScript(() => {
    const input = { name: 'Test keys', state: 'connected', onmidimessage: null as ((e: unknown) => void) | null };
    const w = window as unknown as { __play: (...bytes: number[]) => void };
    w.__play = (...bytes) => input.onmidimessage?.({ data: new Uint8Array(bytes), timeStamp: performance.now() });
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => ({ inputs: new Map([['1', input]]), onstatechange: null }) });
  });
}
const play = (page: Page, ...bytes: number[]) => page.evaluate((b) => (window as unknown as { __play: (...x: number[]) => void }).__play(...b), bytes);

test('records from a MIDI keyboard into one undo step', async ({ page }) => {
  await fakeMidi(page);
  // Long enough that a slow machine is still in this section when the last note is played.
  await open(page, [], {}, { chords: [], bars: 32 });
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Record', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // Straight to Space, as anybody would: it starts the song and leaves Record on.
  await page.keyboard.press('Space');
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(/1\.2\./, { timeout: 15_000 });
  const heard = await page.locator('.lcd-position .lcd-big').textContent();
  await play(page, 0x90, 65, 101);
  await page.waitForTimeout(500);
  await play(page, 0x80, 65, 0);
  await page.waitForTimeout(1500);
  await play(page, 0x90, 69, 80);
  await page.waitForTimeout(200);
  await play(page, 0x90, 69, 0);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await lead(page)).length).toBe(2);
  const [one, two] = await lead(page);
  expect(one).toMatchObject({ pitch: 65, vel: 101 });
  expect(two).toMatchObject({ pitch: 69, vel: 80 });
  const [, beat] = heard!.trim().split('.').map(Number);
  expect(one.start).toBeGreaterThanOrEqual((beat - 1) * 480 - 10);
  // Half a second at 120 bpm is one beat. The machine running the test may be late, never early.
  expect(one.dur).toBeGreaterThan(440);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await lead(page)).length).toBe(0);
});

test('recording over a loop keeps every pass, in one undo step', async ({ page }) => {
  await fakeMidi(page);
  // One section of one bar, two seconds long, going round and round.
  await open(page, [], { sections: [{ id: 's1', name: 'Verse', chords: [], repeat: 1, bars: 1, notes: {} }] });
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Record', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // Straight to Space, as anybody would: it starts the song and leaves Record on.
  await page.keyboard.press('Space');
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(/1\.2\./, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Record', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const tap = async (pitch: number, ms: number) => { await play(page, 0x90, pitch, 90); await page.waitForTimeout(ms); await play(page, 0x80, pitch, 0); };
  await tap(60, 200);
  await page.waitForTimeout(2600);
  await tap(64, 200);
  // Held for longer than the whole loop, so it always crosses the end.
  await tap(67, 2300);
  await page.waitForTimeout(500);
  await tap(71, 200);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await lead(page)).map((n) => n.pitch).sort()).toEqual([60, 64, 67, 71]);
  const held = (await lead(page)).find((n) => n.pitch === 67)!;
  expect(held.start + held.dur).toBe(BAR);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await lead(page)).length).toBe(0);
});

/** The one in the empty piano roll; the timeline above has its own. */
const addTrackButton = (page: Page) => page.getByText('Add track', { exact: true });

test('a song without tracks offers one', async ({ page }) => {
  await seed(page, [], { tracks: [] });
  await addTrackButton(page).click();
  await expect(page.getByRole('application')).toBeVisible();
});

test('the selected track can disappear in the middle of a drag', async ({ page }) => {
  const messages: string[] = [];
  page.on('pageerror', (e) => messages.push(e.message));
  await seed(page, [], { tracks: [] });
  await addTrackButton(page).click();
  await expect(page.getByRole('application')).toBeVisible();
  const box = (await page.locator('.pr-scroll').boundingBox())!;
  // Undo takes the new track away again while the button is still down.
  await drag(page, { x: box.x + 60, y: box.y + 60 }, { x: box.x + 300, y: box.y + 120 }, async () => { await page.keyboard.press('ControlOrMeta+z'); });
  await expect(addTrackButton(page)).toBeVisible();
  await expect(page.getByRole('application')).toHaveCount(0);
  expect(messages).toEqual([]);
});

test('switching section in the middle of a drag writes nothing', async ({ page }) => {
  await open(page, PHRASE);
  const messages: string[] = [];
  page.on('pageerror', (e) => messages.push(e.message));
  // The section menu of the toolbar stands in for any edit that arrives while the button is down.
  await drag(page, await at(page, 100, 60), await at(page, 900, 70), async () => {
    await page.getByRole('button', { name: /Choose track and section/ }).evaluate((el: HTMLElement) => el.click());
    await page.getByRole('menuitemcheckbox', { name: 'Chorus' }).evaluate((el: HTMLElement) => el.click());
  });
  await expect(page.getByRole('application', { name: /Chorus, 0 notes/ })).toBeVisible();
  expect(await starts(page)).toEqual(PHRASE.map((n) => [n.start, n.pitch]));
  expect(messages).toEqual([]);
});

test('a small touch screen can add, select, scroll and pinch', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await open(page, PHRASE);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const p = await at(page, 100, 60);
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.getByText('C4, bar 1 beat 1').first()).toBeAttached();

  const cdp = await context.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const box = (await page.locator('.pr-scroll').boundingBox())!;
  const mid = { x: box.x + box.width / 2, y: box.y + box.height - 40 };
  const scroll = () => page.locator('.pr-scroll').evaluate((el) => ({ x: el.scrollLeft, y: el.scrollTop, w: parseFloat((el.firstElementChild as HTMLElement).style.width) }));
  const before = await scroll();
  await touch('touchStart', [mid.x + 100, mid.y]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [mid.x + 100 - i * 20, mid.y]);
  await touch('touchEnd');
  await expect.poll(async () => (await scroll()).x).toBeGreaterThan(before.x + 80);
  expect(await starts(page)).toEqual(PHRASE.map((n) => [n.start, n.pitch]));

  await page.waitForTimeout(800);
  await touch('touchStart', [mid.x - 40, mid.y]);
  await touch('touchStart', [mid.x - 40, mid.y], [mid.x + 40, mid.y]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [mid.x - 40 - i * 10, mid.y], [mid.x + 40 + i * 10, mid.y]);
  await touch('touchEnd');
  await expect.poll(async () => (await scroll()).w / before.w).toBeGreaterThan(1.8);
  await context.close();
});
