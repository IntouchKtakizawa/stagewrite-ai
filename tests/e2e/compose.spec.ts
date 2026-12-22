import { expect, test, type Page } from '@playwright/test';

interface Note { id: string; pitch: number; start: number; dur: number; vel: number }
interface Chord { id: string; root: number; quality: string; beats: number; bass?: number; locked?: boolean }
interface Section { id: string; name: string; chords: Chord[]; notes: Record<string, Note[]>; bars: number }
interface Song { sections: Section[]; tonic: number; notes: string; updatedAt: number; tracks: { id: string }[] }

const note = (id: string, start: number, pitch: number, dur = 480): Note => ({ id, start, pitch, dur, vel: 80 });
const LEAD = [note('a', 0, 64), note('b', 480, 67), note('c', 960, 72, 960), note('d', 1920, 71), note('e', 2400, 74), note('f', 2880, 71, 960), note('g', 3840, 69, 1920)];
const CHORDS: Chord[] = [{ id: 'c1', root: 0, quality: '', beats: 4 }, { id: 'c2', root: 7, quality: '', beats: 4 }, { id: 'c3', root: 9, quality: 'm7', beats: 4, locked: true }, { id: 'c4', root: 5, quality: '', beats: 4 }];

async function open(page: Page, workspace: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const now = Date.now();
  const song = {
    schemaVersion: 3, id: 'cmp', name: 'Compose test', tonic: 0, mode: 'major', genre: 'pop', mood: 'uplifting', bpm: 200, timeSig: { num: 4, den: 4 },
    tracks: [{ id: 'lead', name: 'Lead', instrument: 'piano' }],
    sections: [{ id: 's1', name: 'Verse', chords: CHORDS, repeat: 1, bars: 4, notes: { lead: LEAD } }, { id: 's2', name: 'Chorus', chords: [], repeat: 1, bars: 2, notes: {} }],
    activeSection: 0, notes: 'First words\n', createdAt: now - 1000, updatedAt: now, ...extra,
  };
  await page.addInitScript(([s, w]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', JSON.stringify({ project: s }));
    localStorage.setItem('stagewrite3:current', 'cmp');
    localStorage.setItem('sw3:workspace', JSON.stringify(w));
  }, [song, { mode: 'studio', editor: 'chords', pane: 'editor', inspectorOpen: true, inspector: 'compose', ...workspace }] as const);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Undo', exact: true }).first()).toBeVisible();
}

const song = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('stagewrite3:journal')!) as { project: Song }).project);
/** The whole song as text, without the time it was last saved. */
const all = async (page: Page) => { const { updatedAt: _saved, ...rest } = await song(page); return JSON.stringify(rest); };
const chords = async (page: Page) => (await song(page)).sections[0].chords;
const names = async (page: Page) => (await chords(page)).map((c) => `${c.root}${c.quality}${c.bass === undefined ? '' : `/${c.bass}`}:${c.beats}`);
const lead = async (page: Page) => (await song(page)).sections[0].notes.lead ?? [];
/** The journal is written a moment after an edit. Long enough to be sure nothing is on its way. */
const settle = (page: Page) => page.waitForTimeout(500);
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).first();
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true }).first();
const block = (page: Page, id: string) => page.locator(`.chl [data-chord="${id}"]`);
const kind = (page: Page, name: string) => page.getByRole('group', { name: 'What to write' }).getByRole('button', { name }).click();
const write = (page: Page) => page.locator('.cmp-go').getByRole('button').click();
const ideas = (page: Page) => page.getByRole('list', { name: 'Ideas' }).getByRole('listitem');

test('listening to an idea changes neither the song nor its history', async ({ page }) => {
  await open(page);
  await settle(page);
  const before = await all(page);
  await kind(page, 'Melody');
  await write(page);
  await expect(ideas(page)).toHaveCount(4);

  // Park the playhead in bar 2 of the song, so that going back there differs from going back to the start.
  const place = page.locator('.lcd-position .lcd-big');
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect(place).toHaveText(/^\s*2\./, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Stop', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Play', exact: true }).first()).toBeVisible();
  const home = (await place.textContent())!;
  expect(home).toMatch(/^\s*[23]\./);

  const first = ideas(page).first();
  const listen = async () => {
    await first.getByRole('button', { name: /^Listen to/ }).click();
    // "Stop" is written on the button only once it sounds; until then it says "Loading".
    await expect(first.getByRole('button', { name: /^Stop/ })).toHaveText('Stop', { timeout: 15_000 });
    await expect(place).toHaveText(/^\s*1\.[2-4]\./);
  };
  await listen();
  await first.getByRole('button', { name: /^Stop/ }).click();
  await expect(page.getByText('Audition', { exact: true })).toBeHidden();
  await expect(place).toHaveText(home);

  // Reaching the end of the idea, and going to another section and back.
  await listen();
  await expect(first.getByRole('button', { name: /^Listen to/ })).toBeVisible({ timeout: 15_000 });
  await expect(place).toHaveText(home);

  // Closing the panel, and changing the song, end it as well.
  await first.getByRole('button', { name: /^Listen to/ }).click();
  await expect(page.getByText('Audition', { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('tab', { name: 'Details' }).click();
  await expect(page.getByText('Audition', { exact: true })).toBeHidden();
  await settle(page);
  expect(await all(page)).toBe(before);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();

  // The ideas are still there, and playing the song plays the song.
  await expect(place).toHaveText(home);
  await page.getByRole('tab', { name: 'Compose' }).click();
  await expect(ideas(page)).toHaveCount(4);
  await listen();
  await page.getByLabel('Section to edit').selectOption('Chorus');
  await expect(page.getByText('Audition', { exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Play', exact: true }).first()).toBeVisible();
  await page.getByLabel('Section to edit').selectOption('Verse');
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect(page.getByRole('button', { name: /^(Pause|Stop)/ }).first()).toBeVisible();
  await expect(page.getByText('Audition', { exact: true })).toBeHidden();
});

test('apply is one step, undo restores the song exactly, and favourites and stale ideas are marked', async ({ page }) => {
  await open(page);
  // One edit and its undo, so the song on record is the app's own copy and not the one this test wrote.
  await block(page, 'c1').click();
  await page.keyboard.press('Alt+k');
  await expect.poll(async () => (await chords(page))[0].locked).toBe(true);
  await undo(page).click();
  await expect.poll(async () => !!(await chords(page))[0].locked).toBe(false);
  const before = await all(page);
  await kind(page, 'Melody');
  await write(page);
  const kept = await ideas(page).nth(1).locator('strong').textContent();
  await ideas(page).nth(1).getByRole('button', { name: /^Keep/ }).click();
  await write(page);
  await expect(ideas(page).locator('strong').filter({ hasText: new RegExp(`^${kept}$`) })).toHaveCount(1);

  await ideas(page).first().getByRole('button', { name: /^Apply/ }).click();
  await expect.poll(() => all(page)).not.toBe(before);
  const after = await all(page);
  await undo(page).click();
  await expect.poll(() => all(page)).toBe(before);
  await expect(undo(page)).toBeDisabled();
  await redo(page).click();
  await expect.poll(() => all(page)).toBe(after);
  await undo(page).click();
  await expect.poll(() => all(page)).toBe(before);

  // Another chord underneath makes every melody idea out of date.
  await block(page, 'c1').click();
  await block(page, 'c1').press('ArrowUp');
  await expect(ideas(page).first().getByText('The song has changed since this was written.')).toBeVisible();
  await expect(ideas(page).first().getByRole('button', { name: /^Listen to/ })).toBeDisabled();
  await ideas(page).first().getByRole('button', { name: 'Write it again' }).click();
  await expect(ideas(page).first().getByRole('button', { name: /^Apply/ })).toBeEnabled();
});

test('writing the chosen notes again leaves every other note alone', async ({ page }) => {
  await open(page, { editor: 'piano' });
  await expect(page.getByRole('application')).toBeVisible();
  const g = await page.locator('.pr-scroll').evaluate((el) => { const r = el.getBoundingClientRect(), s = el.querySelector<HTMLElement>('.pr-sizer')!; return { x: r.x - el.scrollLeft, y: r.y - el.scrollTop, w: parseFloat(s.style.width), h: parseFloat(s.style.height) }; });
  const at = (tick: number, pitch: number) => ({ x: g.x + (tick * g.w) / (5 * 1920), y: g.y + ((127 - pitch + 0.5) * g.h) / 128 });
  const [d, e] = [at(2100, 71), at(2600, 74)];
  await page.mouse.click(d.x, d.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(e.x, e.y);
  await page.keyboard.up('Shift');
  await kind(page, 'Melody');
  await page.getByRole('combobox', { name: 'Where' }).selectOption({ label: 'Selected notes (2)' });
  await write(page);
  await ideas(page).last().getByRole('button', { name: /^Apply/ }).click();
  await expect.poll(async () => (await lead(page)).some((n) => n.id === 'd')).toBe(false);
  const now = await lead(page), rest = LEAD.filter((n) => n.id !== 'd' && n.id !== 'e');
  for (const n of rest) expect(now.find((x) => x.id === n.id)).toMatchObject(n);
  for (const n of now.filter((x) => !rest.some((r) => r.id === x.id))) { expect(n.start).toBeGreaterThanOrEqual(1920); expect(n.start + n.dur).toBeLessThanOrEqual(2880); }
  await undo(page).click();
  await expect.poll(async () => (await lead(page)).map((n) => n.id)).toEqual(LEAD.map((n) => n.id));
});

test('locked chords stay where they are when chords are written', async ({ page }) => {
  await open(page);
  await block(page, 'c1').click();
  await page.keyboard.press('Alt+k');
  await expect.poll(async () => (await chords(page)).filter((c) => c.locked).map((c) => c.id)).toEqual(['c1', 'c3']);
  await page.getByRole('button', { name: 'Write ideas' }).first().click();
  await kind(page, 'Chords');
  await write(page);
  for (let i = 0; i < 4; i++) {
    await ideas(page).nth(i).getByRole('button', { name: /^Apply/ }).click();
    await expect.poll(async () => (await chords(page)).some((c) => c.id === 'c2')).toBe(false);
    const now = await chords(page);
    const start = (id: string) => now.slice(0, now.findIndex((c) => c.id === id)).reduce((n, c) => n + c.beats, 0);
    expect(now.find((c) => c.id === 'c1')).toMatchObject({ ...CHORDS[0], locked: true });
    expect(now.find((c) => c.id === 'c3')).toMatchObject(CHORDS[2]);
    expect([start('c1'), start('c3'), now.reduce((n, c) => n + c.beats, 0)]).toEqual([0, 8, 16]);
    await undo(page).click();
    await expect.poll(async () => (await chords(page)).some((c) => c.id === 'c2')).toBe(true);
  }
});

test('chords are typed, changed and arranged from the keyboard and the pointer', async ({ page }) => {
  await open(page, { inspectorOpen: false });
  const field = page.getByRole('textbox', { name: 'Add chords' });
  await field.fill('F#m7b5 Hm Bbmaj9');
  await field.press('Enter');
  await expect(page.getByRole('alert')).toContainText('"Hm" is not a chord name');
  expect(await names(page)).toHaveLength(4);
  await field.fill('Am7 F#m7b5 C/E Bbmaj9');
  await field.press('Enter');
  await expect.poll(() => names(page)).toEqual(['0:4', '7:4', '9m7:4', '5:4', '9m7:4', '6m7b5:4', '0/4:4', '10maj9:4']);
  await undo(page).click();
  await expect.poll(() => names(page)).toHaveLength(4);

  const c2 = block(page, 'c2');
  await c2.click();
  await c2.press('Shift+ArrowLeft');
  await expect.poll(() => names(page)).toEqual(['0:4', '7:3', '9m7:4', '5:4']);
  await c2.press('ControlOrMeta+ArrowLeft');
  await expect.poll(() => names(page)).toEqual(['7:3', '0:4', '9m7:4', '5:4']);
  await expect(c2).toBeFocused();
  await c2.press('ArrowUp');
  await expect.poll(() => names(page)).toEqual(['8:3', '0:4', '9m7:4', '5:4']);
  await page.keyboard.press('ControlOrMeta+c');
  await c2.press('ArrowRight');
  await expect(block(page, 'c1')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(() => names(page)).toEqual(['8:3', '0:4', '8:3', '9m7:4', '5:4']);
  await page.keyboard.press('Delete');
  await expect.poll(() => names(page)).toHaveLength(4);
  await block(page, 'c1').click();
  await page.keyboard.press('Shift+S');
  await expect.poll(() => names(page)).toEqual(['8:3', '0:2', '0:2', '9m7:4', '5:4']);

  // Drag the last chord to the front, then make it a beat shorter by its edge.
  const last = (await block(page, 'c4').boundingBox())!, first = (await c2.boundingBox())!;
  await page.mouse.move(last.x + 20, last.y + 20);
  await page.mouse.down();
  await page.mouse.move(first.x + 60, first.y + 20, { steps: 4 });
  await page.mouse.move(first.x + 12, first.y + 20, { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => names(page)).toEqual(['5:4', '8:3', '0:2', '0:2', '9m7:4']);
  const box = (await block(page, 'c4').boundingBox())!;
  await page.mouse.move(box.x + box.width - 3, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 3 - box.width / 4, box.y + 20, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => names(page)).toEqual(['5:3', '8:3', '0:2', '0:2', '9m7:4']);

  await page.getByLabel('Bass note').selectOption({ index: 1 });
  await expect.poll(() => names(page)).toEqual(['5/9:3', '8:3', '0:2', '0:2', '9m7:4']);
  const instead = page.getByRole('button', { name: /^Replace with .*\. / }).first();
  await instead.click();
  await expect.poll(async () => (await names(page))[0]).not.toBe('5/9:3');
  expect((await chords(page))[0].beats).toBe(3);
});

test('lyrics are undone in their own steps and a chord undo never takes them', async ({ page }) => {
  await open(page, { editor: 'lyrics', inspectorOpen: false });
  const text = page.getByRole('textbox', { name: 'Lyrics and notes' });
  const words = async () => (await song(page)).notes;
  await page.getByRole('tab', { name: 'Chords' }).click();
  await block(page, 'c1').click();
  await block(page, 'c1').press('ArrowUp');
  await expect.poll(async () => (await chords(page))[0].root).toBe(1);

  await page.getByRole('tab', { name: 'Lyrics' }).click();
  await text.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('Second line here');
  await expect.poll(words).toBe('First words\nSecond line here');
  await page.getByRole('button', { name: 'Insert a heading for Chorus' }).click();
  await expect.poll(words).toBe('First words\nSecond line here\n\n[Chorus]\n');
  await page.keyboard.type('Sing');
  await expect.poll(words).toBe('First words\nSecond line here\n\n[Chorus]\nSing');

  await page.keyboard.press('ControlOrMeta+z');
  await expect(text).toHaveValue('First words\nSecond line here\n\n[Chorus]\n');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(text).toHaveValue('First words\nSecond line here');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(text).toHaveValue('First words\nSecond line here\n\n[Chorus]\n');

  // A chord edit after the words, then its undo.
  await page.getByRole('tab', { name: 'Chords' }).click();
  await block(page, 'c2').click();
  await block(page, 'c2').press('ArrowUp');
  await expect.poll(async () => (await chords(page))[1].root).toBe(8);
  await undo(page).click();
  await expect.poll(async () => (await chords(page))[1].root).toBe(7);
  expect(await words()).toBe('First words\nSecond line here\n\n[Chorus]\n');
  await page.getByRole('tab', { name: 'Lyrics' }).click();
  await page.getByText('Read with chords').click();
  await expect(page.getByRole('heading', { name: 'Chorus' })).toBeVisible();
});

test('a drag on a mixed value moves every note alike and is one undo step', async ({ page }) => {
  const mixed = LEAD.map((n, i) => ({ ...n, vel: 50 + i * 5 }));
  await open(page, { editor: 'piano', inspector: 'details' }, { sections: [{ id: 's1', name: 'Verse', chords: CHORDS, repeat: 1, bars: 4, notes: { lead: mixed } }] });
  await expect(page.getByRole('application')).toBeVisible();
  await page.getByRole('application').focus();
  await page.keyboard.press('ControlOrMeta+a');
  const field = page.getByLabel('Velocity', { exact: true }).last();
  const box = (await field.boundingBox())!, y = box.y + box.height / 2;
  await page.mouse.move(box.x + 30, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, y - 10, { steps: 3 });
  // Longer than the history joins edits for: the drag must still be one step.
  await page.waitForTimeout(1500);
  await page.mouse.move(box.x + 30, y - 24, { steps: 3 });
  await page.mouse.up();
  await expect.poll(async () => (await lead(page))[0].vel).toBeGreaterThan(50);
  const now = await lead(page), by = now[0].vel - 50;
  expect(now.map((n) => n.vel)).toEqual(mixed.map((n) => n.vel + by));
  await undo(page).click();
  await expect.poll(async () => (await lead(page)).map((n) => n.vel)).toEqual(mixed.map((n) => n.vel));
  await expect(undo(page)).toBeDisabled();
});

test('a new key asks what should happen to the music', async ({ page }) => {
  await open(page, { inspector: 'details' });
  const key = page.getByRole('combobox', { name: 'Key', exact: true });
  await key.selectOption('2');
  await page.getByRole('button', { name: 'Only change the key' }).click();
  await expect.poll(async () => (await song(page)).tonic).toBe(2);
  expect((await lead(page))[0].pitch).toBe(64);
  await undo(page).click();
  await expect.poll(async () => (await song(page)).tonic).toBe(0);
  await key.selectOption('2');
  await page.getByRole('button', { name: 'Move it up 2 semitones' }).click();
  await expect.poll(async () => (await lead(page))[0].pitch).toBe(66);
  expect((await chords(page))[0].root).toBe(2);
  await undo(page).click();
  await expect.poll(async () => [(await song(page)).tonic, (await lead(page))[0].pitch]).toEqual([0, 64]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('ideas can be written and applied, and nothing is wider than the screen', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Write ideas' }).first().click();
    await write(page);
    await expect(ideas(page)).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await ideas(page).first().getByRole('button', { name: /^Apply/ }).click();
    await expect.poll(async () => (await chords(page)).some((c) => c.id === 'c2')).toBe(false);
    expect((await chords(page)).find((c) => c.id === 'c3')).toMatchObject(CHORDS[2]);
  });
});
