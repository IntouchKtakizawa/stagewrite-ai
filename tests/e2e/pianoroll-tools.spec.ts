import { devices, expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';

interface Note { id: string; pitch: number; start: number; dur: number; vel: number }
interface Song {
  tracks: { id: string; arp?: { order: string; rate: number; octaves: number; gate: number } }[];
  sections: { chords: { root: number; quality: string; beats: number }[]; notes: Record<string, Note[]> }[];
}

const BAR = 1920;
const note = (id: string, start: number, pitch: number, dur = 480, vel = 90): Note => ({ id, start, pitch, dur, vel });
const CHORDS = [note('a', 0, 60), note('b', 0, 64), note('c', 0, 67), note('d', BAR, 57), note('e', BAR, 60), note('f', BAR, 64)];

async function open(page: Page, notes: Note[], extra: Record<string, unknown> = {}, section: Record<string, unknown> = {}) {
  const now = Date.now();
  const song = {
    schemaVersion: 3, id: 'tools', name: 'Tools test', tonic: 0, mode: 'major', bpm: 120, timeSig: { num: 4, den: 4 },
    tracks: [{ id: 'lead', name: 'Lead', instrument: 'piano' }, { id: 'low', name: 'Low', instrument: 'bass' }],
    sections: [{ id: 's1', name: 'Verse', chords: [], repeat: 1, bars: 4, notes: { lead: notes }, ...section }],
    activeSection: 0, playback: { drumsOn: false, humanize: false, swing: 0, loop: true }, createdAt: now - 1000, updatedAt: now, ...extra,
  };
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', JSON.stringify({ project: s, closing: true }));
    localStorage.setItem('stagewrite3:current', s.id);
    // The offer to an older song takes a line of its own.
    localStorage.setItem('sw6:offered', JSON.stringify([s.id]));
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', editor: 'piano', pane: 'editor' }));
  }, song);
  await page.goto('/');
  await expect(page.getByRole('application')).toBeVisible();
}

const lead = async (page: Page) => (await storedSong<Song>(page)).sections[0].notes.lead ?? [];
const brief = async (page: Page) => (await lead(page)).map((n) => [n.start, n.pitch, n.dur]);
const plain = (list: Note[]) => list.map((n) => [n.start, n.pitch, n.dur]);
const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z');

async function at(page: Page, tick: number, pitch: number, content = 5 * BAR) {
  const g = await page.locator('.pr-scroll').evaluate((el) => {
    const r = el.getBoundingClientRect(), s = el.querySelector<HTMLElement>('.pr-sizer')!;
    return { x: r.x - el.scrollLeft, y: r.y - el.scrollTop, w: parseFloat(s.style.width), h: parseFloat(s.style.height) };
  });
  return { x: g.x + (tick * g.w) / content, y: g.y + ((127 - pitch + 0.5) * g.h) / 128 };
}
async function click(page: Page, tick: number, pitch: number) { const p = await at(page, tick, pitch); await page.mouse.click(p.x, p.y); }
async function drag(page: Page, from: [number, number], to: [number, number], key?: string) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  if (key) await page.keyboard.down(key);
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
}
/** Choose from a menu of the toolbar, through its submenus. */
async function choose(page: Page, menu: string, ...path: (string | RegExp)[]) {
  await page.getByRole('toolbar', { name: 'Piano roll tools' }).getByRole('button', { name: menu, exact: true }).click();
  for (const name of path) await page.getByRole('menu').locator('[data-item]').filter({ hasText: name }).first().click();
}

test('strum is heard in the song while it is set, is one undo step, and can be cancelled', async ({ page }) => {
  await open(page, CHORDS);
  await choose(page, 'Note tools', 'Strum');
  const panel = page.getByRole('dialog', { name: 'Strum' });
  await expect(panel).toContainText('it works on the whole part');
  // 20 ms at 120 bpm are 19.2 ticks.
  await expect.poll(() => brief(page)).toEqual([[0, 60, 480], [19, 64, 461], [38, 67, 442], [BAR, 57, 480], [BAR + 19, 60, 461], [BAR + 38, 64, 442]]);
  // Longer than the pause that parts two undo steps.
  await page.waitForTimeout(1400);
  await panel.getByLabel('Direction').selectOption('down');
  await expect.poll(async () => (await brief(page)).slice(0, 3)).toEqual([[0, 67, 480], [19, 64, 461], [38, 60, 442]]);
  await page.waitForTimeout(1400);
  await panel.getByLabel('Time between notes').focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await brief(page))[1][0]).toBe(20);
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(panel).toHaveCount(0);
  await undo(page);
  await expect.poll(() => brief(page)).toEqual(plain(CHORDS));

  await choose(page, 'Note tools', 'Strum');
  await expect.poll(async () => (await brief(page))[1][0]).toBe(20);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect.poll(() => brief(page)).toEqual(plain(CHORDS));
});

test('chop, flam, arpeggiate and humanise change only the selected notes and are kept', async ({ page }) => {
  await open(page, [note('a', 480, 60), note('b', BAR, 64)]);
  await click(page, 600, 60);
  const other = [BAR, 64, 480];
  const run = async (name: string) => { await choose(page, 'Note tools', name); await expect(page.getByRole('dialog', { name })).toContainText('Works on 1 selected note'); await page.getByRole('dialog', { name }).getByRole('button', { name: 'Done' }).click(); };
  const back = async () => { await undo(page); await expect.poll(() => brief(page)).toEqual([[480, 60, 480], other]); await click(page, 600, 60); };
  await run('Chop');
  await expect.poll(() => brief(page)).toEqual([[480, 60, 120], [600, 60, 120], [720, 60, 120], [840, 60, 120], other]);
  await back();
  await run('Flam');
  // 30 ms are 28.8 ticks. A stroke is as long as the shortest note that can be kept.
  await expect.poll(() => brief(page)).toEqual([[451, 60, 30], [480, 60, 480], other]);
  expect((await lead(page)).map((n) => n.vel)).toEqual([41, 90, 90]);
  await back();
  await run('Arpeggiate');
  await expect.poll(() => brief(page)).toEqual([[480, 60, 192], [720, 60, 192], other]);
  await page.waitForTimeout(600);
  await page.reload();
  await expect.poll(() => brief(page)).toEqual([[480, 60, 192], [720, 60, 192], other]);
  await page.getByRole('application').focus();
  await page.keyboard.press('ControlOrMeta+a');
  await choose(page, 'Note tools', 'Humanise');
  await expect.poll(async () => (await brief(page)).filter(([s]) => [480, 720, BAR].includes(s)).length).toBeLessThan(3);
  const first = await brief(page);
  await page.getByRole('button', { name: 'Try another' }).click();
  await expect.poll(() => brief(page)).not.toEqual(first);
  expect((await brief(page)).every(([s], i) => Math.abs(s - [480, 720, BAR][i]) <= 12)).toBe(true);
});

test('notes stay in the scale while they are drawn and dragged, unless the free key is held', async ({ page }) => {
  await open(page, []);
  await choose(page, 'Scale', 'Stay in the scale');
  await page.keyboard.press('b');
  await click(page, 10, 61);
  await expect.poll(() => brief(page)).toEqual([[0, 60, 120]]);
  await page.keyboard.press('v');
  const free = await page.evaluate(() => (/Mac/.test(navigator.platform) ? 'Meta' : 'Control'));
  await drag(page, [60, 60], [60, 66]);
  await expect.poll(() => brief(page)).toEqual([[0, 65, 120]]);
  await drag(page, [60, 65], [60, 66], free);
  await expect.poll(() => brief(page)).toEqual([[0, 66, 120]]);
  // The arrow keys follow the scale too.
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => brief(page)).toEqual([[0, 65, 120]]);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => brief(page)).toEqual([[0, 64, 120]]);
  await page.keyboard.press('ControlOrMeta+ArrowDown');
  await expect.poll(() => brief(page)).toEqual([[0, 63, 120]]);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ControlOrMeta+ArrowUp');
  await expect.poll(() => brief(page)).toEqual([[0, 66, 120]]);
  // Sideways, a note from outside keeps its pitch.
  await drag(page, [60, 66], [540, 66]);
  await expect.poll(() => brief(page)).toEqual([[480, 66, 120]]);
  await choose(page, 'Scale', /into the scale/);
  await expect.poll(() => brief(page)).toEqual([[480, 65, 120]]);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Scale', exact: true })).toHaveAttribute('title', 'Notes stay in C major');
});

test('the scale is that of the section', async ({ page }) => {
  await open(page, [], {}, { key: { tonic: 4, mode: 'major' } });
  await choose(page, 'Scale', 'Stay in the scale');
  await expect(page.getByRole('button', { name: 'Scale', exact: true })).toHaveAttribute('title', 'Notes stay in E major');
  await page.keyboard.press('b');
  await click(page, 10, 60);
  await expect.poll(() => brief(page)).toEqual([[0, 59, 120]]);
});

test('the pencil adds chords, and the keyboard writes them one after another', async ({ page }) => {
  await open(page, [], {}, { chords: [{ id: 'x', root: 7, quality: '7', beats: 4 }, { id: 'y', root: 0, quality: '', beats: 12 }] });
  await choose(page, 'What the pencil adds', /^✓?Chords of C major/);
  await drag(page, [BAR + 10, 62], [BAR + 470, 62]);
  await expect.poll(() => brief(page)).toEqual([[BAR, 62, 480], [BAR, 65, 480], [BAR, 69, 480]]);
  await expect(page.locator('.pr-chord')).toHaveText('Dm');
  await expect(page.getByRole('status').filter({ hasText: '3 notes selected, Dm' })).toBeAttached();
  await undo(page);
  await expect.poll(() => brief(page)).toEqual([]);

  await choose(page, 'What the pencil adds', 'The chord written there');
  await click(page, 10, 60);
  await expect.poll(async () => (await lead(page)).map((n) => n.pitch)).toEqual([55, 59, 62, 65]);
  await undo(page);
  await choose(page, 'What the pencil adds', 'Inversion', 'First inversion');
  await choose(page, 'What the pencil adds', 'Other chords', 'Minor 7th');
  await page.getByRole('application').focus();
  await page.keyboard.press('Escape');
  for (let i = 0; i < 2; i++) await page.keyboard.press('n');
  await expect.poll(() => brief(page)).toEqual([63, 67, 70, 72].flatMap((p) => [[0, p, 120], [120, p, 120]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]));
});

test('finds the chords of a part and writes them only when asked', async ({ page }) => {
  await open(page, CHORDS);
  await choose(page, 'Note tools', 'Find chords');
  const panel = page.getByRole('dialog', { name: 'Find chords' });
  await expect(panel.getByRole('listitem')).toHaveText(['C4', 'Am12']);
  expect((await storedSong<Song>(page)).sections[0].chords).toEqual([]);
  await panel.getByRole('button', { name: 'Add to Verse' }).click();
  await expect.poll(async () => (await storedSong<Song>(page)).sections[0].chords.map((c) => [c.root, c.quality, c.beats])).toEqual([[0, '', 4], [9, 'm', 12]]);
  await undo(page);
  await expect.poll(async () => (await storedSong<Song>(page)).sections[0].chords).toEqual([]);
});

test('chords found in a song without a Chords track bring the track that plays them, in the same step', async ({ page }) => {
  await open(page, CHORDS, { schemaVersion: 5, band: [] });
  const track = page.locator('.arr-head[aria-label="Chords"]');
  await expect(track).toHaveCount(0);
  await choose(page, 'Note tools', 'Find chords');
  await page.getByRole('dialog', { name: 'Find chords' }).getByRole('button', { name: 'Add to Verse' }).click();
  await expect(track).toHaveCount(1);
  await undo(page);
  await expect(track).toHaveCount(0);
  expect((await storedSong<Song>(page)).sections[0].chords).toEqual([]);
});

test('the arpeggiator of a track is set, shown, and written into the notes', async ({ page }) => {
  await open(page, CHORDS);
  const arp = async () => (await storedSong<Song>(page)).tracks[0].arp;
  await choose(page, 'Note tools', 'Arpeggiator of the track');
  const panel = page.getByRole('dialog', { name: 'Arpeggiator' });
  await panel.getByRole('switch').click();
  await expect.poll(arp).toEqual({ order: 'up', rate: 240, octaves: 1, gate: 0.8 });
  await panel.getByLabel('Order').selectOption('down');
  await panel.getByLabel('One note every').selectOption({ label: '1/16' });
  await expect.poll(arp).toMatchObject({ order: 'down', rate: 120 });
  expect(await brief(page)).toEqual(plain(CHORDS));
  await expect(page.getByRole('button', { name: 'Arpeggiator is on' })).toBeVisible();
  await panel.getByRole('button', { name: 'Write into the notes' }).click();
  await expect.poll(async () => (await brief(page)).slice(0, 4)).toEqual([[0, 67, 96], [120, 64, 96], [240, 60, 96], [360, 67, 96]]);
  expect(await arp()).toBeUndefined();
  await expect(page.getByRole('button', { name: 'Arpeggiator is on' })).toHaveCount(0);
  await undo(page);
  await expect.poll(() => brief(page)).toEqual(plain(CHORDS));
  await expect.poll(arp).toMatchObject({ order: 'down', rate: 120 });
});

test('takes the groove of one track and gives it to another', async ({ page }) => {
  const low = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => note(`l${i}`, i * 240 + (i % 2 ? 25 : 0), 40, 100, i % 2 ? 50 : 110));
  await open(page, [note('a', 0, 60, 100), note('b', 236, 62, 100), note('c', 490, 64, 100)], {}, { notes: { lead: [note('a', 0, 60, 100), note('b', 236, 62, 100), note('c', 490, 64, 100)], low } });
  await page.getByRole('combobox', { name: 'Grid' }).selectOption('1/8');
  await page.getByRole('button', { name: 'Quantise options' }).click();
  const panel = page.getByRole('dialog', { name: 'Quantise options' });
  await panel.getByLabel('Take a groove from a track').selectOption({ label: 'Low' });
  await expect(panel.getByLabel('Groove', { exact: true }).locator('option:checked')).toHaveText('Low, Verse, 1/8');
  // Nothing is selected, so it is given to every note.
  await panel.getByRole('button', { name: 'Quantise 3 notes to the groove' }).click();
  await expect.poll(async () => (await lead(page)).map((n) => [n.start, n.vel])).toEqual([[0, 100], [265, 70], [480, 100]]);
  await undo(page);
  await expect.poll(async () => (await lead(page)).map((n) => n.start)).toEqual([0, 236, 490]);
  await page.reload();
  await page.getByRole('button', { name: 'Quantise options' }).click();
  await panel.getByRole('button', { name: 'Remove this groove' }).click();
  await panel.getByRole('button', { name: 'Quantise 3 notes to 1/8' }).click();
  await expect.poll(async () => (await lead(page)).map((n) => [n.start, n.vel])).toEqual([[0, 90], [240, 90], [480, 90]]);
});

test('shows the notes and pattern hits of chosen tracks behind the open one', async ({ page }) => {
  const patterns = [{ id: 'beat', name: 'Beat', steps: 16, swing: 0, humanize: 0, lanes: [{ note: 60, steps: [{ at: 0, vel: 100, prob: 1 }] }] }];
  await open(page, [], {
    schemaVersion: 4, patterns, blocks: [{ id: 'k', trackId: 'kit', patternId: 'beat', start: 0, length: 4 * BAR }],
    tracks: [{ id: 'lead', name: 'Lead', instrument: 'piano' }, { id: 'low', name: 'Low', instrument: 'bass' }, { id: 'kit', name: 'Kit', kind: 'drum', instrument: 'piano' }],
  }, { notes: { low: [note('g', 480, 64, 480)] } });
  await page.getByRole('application').focus();
  /** Colour of the grid in the middle of a place. */
  const colour = async (tick: number, pitch: number) => {
    const p = await at(page, tick, pitch), box = (await page.locator('.pr-grid').boundingBox())!;
    return page.locator('.pr-grid').evaluate((c: HTMLCanvasElement, [x, y]) => [...c.getContext('2d')!.getImageData(Math.round(x * devicePixelRatio), Math.round(y * devicePixelRatio), 1, 1).data].join(), [p.x - box.x, p.y - box.y]);
  };
  // The same row, where nothing is.
  const shown = async (tick: number, pitch: number) => (await colour(tick, pitch)) !== (await colour(BAR + 700, pitch));
  await expect.poll(() => shown(650, 64)).toBe(true);
  await expect.poll(() => shown(50, 60)).toBe(true);
  await choose(page, 'Notes of other tracks', 'Low');
  await expect.poll(() => shown(650, 64)).toBe(false);
  expect(await shown(50, 60)).toBe(true);
  await choose(page, 'Notes of other tracks', 'Kit');
  await expect.poll(() => shown(50, 60)).toBe(false);
  await choose(page, 'Notes of other tracks', 'Low');
  await expect.poll(() => shown(650, 64)).toBe(true);
});

test('drum tracks have no scale, chords or arpeggiator', async ({ page }) => {
  await open(page, [], { schemaVersion: 4, tracks: [{ id: 'lead', name: 'Kit', kind: 'drum', instrument: 'piano' }] });
  await page.getByRole('button', { name: 'Note tools' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: /Arpeggiator of the track/ })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'What the pencil adds' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: /Chords of/ }).first()).toBeDisabled();
});

test('every button of the bar fits at any width', async ({ page }) => {
  test.slow();
  await open(page, CHORDS, { tracks: [{ id: 'lead', name: 'A lead with a long name', instrument: 'piano', arp: { order: 'up', rate: 240, octaves: 1, gate: 0.8 } }, { id: 'low', name: 'Low', instrument: 'bass' }] });
  await click(page, 100, 60);
  const cut: string[] = [];
  for (let width = 360; width <= 1560; width += 30) {
    await page.setViewportSize({ width, height: 820 });
    await page.waitForTimeout(120);
    cut.push(...await page.locator('.pr-bar').evaluate((bar, w) => {
      const r = bar.getBoundingClientRect();
      return [...bar.querySelectorAll('button, select')].map((b) => ({ b: b.getBoundingClientRect(), name: b.getAttribute('aria-label') })).filter(({ b }) => b.right > r.right + 0.5 || b.width < 14).map((x) => `${w}: ${x.name}`);
    }, width));
  }
  expect(cut).toEqual([]);
});

for (const width of [390, 820, 1280]) test(`the tools can be reached and seen whole at ${width} pixels`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 820 });
  await open(page, CHORDS.slice(0, 3));
  await page.getByRole('application').focus();
  await page.keyboard.press('ControlOrMeta+a');
  if (await page.getByRole('button', { name: 'Note tools' }).count()) await choose(page, 'Note tools', 'Strum'); else await choose(page, 'More piano roll commands', 'Note tools', 'Strum');
  await expect(page.getByRole('dialog', { name: 'Strum' })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath(`panel-${width}.png`) });
});

test('the pedal and wheel lane leaves room for the notes and their velocity', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, CHORDS);
  const rows = () => page.locator('.pr-body').evaluate((b) => [b.querySelector('.pr-scroll')!.clientHeight, b.querySelector<HTMLElement>('.pr-velocity')!.clientHeight]);
  await expect.poll(async () => (await rows())[1]).toBeGreaterThan(40);
  await page.getByRole('button', { name: 'Pedal and wheel lane' }).click();
  await expect(page.locator('.pf-lane')).toBeVisible();
  await page.waitForTimeout(300);
  const [grid, velocity] = await rows();
  expect(grid).toBeGreaterThan(80);
  expect(velocity).toBeGreaterThan(40);
});

test('a panel closes for good when another track is opened, and keeps what it did', async ({ page }) => {
  await open(page, CHORDS);
  await choose(page, 'Note tools', 'Strum');
  await expect.poll(async () => (await brief(page))[1][0]).toBe(19);
  const go = async (name: string) => { await page.getByRole('button', { name: 'Choose track and section' }).click(); await page.getByRole('menu').locator('[data-item]').filter({ hasText: name }).first().click(); };
  await go('Low');
  await expect(page.getByRole('dialog', { name: 'Strum' })).toHaveCount(0);
  await go('Lead');
  await expect(page.getByRole('dialog', { name: 'Strum' })).toHaveCount(0);
  expect((await brief(page))[1][0]).toBe(19);
  // Undoing while a panel is open is a step of its own, and closing it then changes nothing more.
  await choose(page, 'Note tools', 'Chop');
  await expect.poll(async () => (await lead(page)).length).toBeGreaterThan(6);
  await page.locator('.pr-options-title').click();
  await undo(page);
  await expect.poll(async () => (await lead(page)).length).toBe(6);
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect((await brief(page))[1][0]).toBe(19);
});

test('on a touch screen every button of the bar is large enough and none is cut off', async ({ browser, baseURL }) => {
  test.slow();
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL }), page = await context.newPage();
  await open(page, CHORDS);
  const wrong: string[] = [];
  // The buttons of a group look 40 pixels high, and take a touch 2 pixels above and below.
  for (const width of [360, 412, 600, 768, 834, 912, 1024, 1112, 1180, 1280, 1366, 1600, 1700]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    wrong.push(...await page.locator('.pr-bar').evaluate((bar, w) => {
      const r = bar.getBoundingClientRect();
      return [...bar.querySelectorAll('button')].map((b) => ({ b: b.getBoundingClientRect(), name: b.getAttribute('aria-label') })).filter(({ b }) => b.right > r.right + 0.5 || b.width < 43.5 || b.height < 39.5).map((x) => `${w}: ${x.name} ${Math.round(x.b.width)}x${Math.round(x.b.height)}`);
    }, width));
  }
  expect(wrong).toEqual([]);
  await context.close();
});
