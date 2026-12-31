// The playing surface with several fingers: a scale, a piano, the chords of the song and pads, and what is recorded from them.
import { expect, test, type Page } from '@playwright/test';
import { emptyProject, emptySection, newTrack, type Project } from '../../src/state/project';
import { hand, SIZES, tooSmall, touchPage, type Spot } from './fingers';
import { seedJournal, storedSong } from './song';
import { axe, overflow, weakControls } from './studio';

const chord = (id: string, root: number, quality: '' | 'm' = '') => ({ id, root, quality, beats: 4 });
const song = (over: Partial<Project> = {}): Project => ({
  ...emptyProject(), id: 'play', name: 'Play', bpm: 120, tonic: 0, mode: 'major',
  sections: [{ ...emptySection('Verse', 8), id: 'S', chords: [chord('1', 0), chord('2', 9, 'm'), chord('3', 0), chord('4', 7)] }, { ...emptySection('Coda', 2), id: 'T' }],
  tracks: [{ ...newTrack('piano', 'Keys'), id: 'k' }, { ...newTrack('piano', 'Voice'), id: 'v', kind: 'audio' },
    { ...newTrack('piano', 'Hits'), id: 'h', patch: { type: 'pads', pads: [36, 37, 38, 39, 40].map((note, i) => ({ note, sound: 'lib:none', name: `Hit ${i + 1}`, start: 0, end: 1, gain: 1, pan: 0, tune: 0, attack: 0, release: 0.05, reverse: false, choke: 0, loop: false })) } as unknown as Project['tracks'][0]['patch'] }],
  ...over,
});
async function open(page: Page, p = song()) {
  await page.addInitScript((j) => {
    if (sessionStorage.getItem('begun')) return;
    sessionStorage.setItem('begun', '1');
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', editor: 'play', pane: 'editor', inspectorOpen: false }));
    localStorage.setItem('stagewrite3:journal', j); localStorage.setItem('stagewrite3:current', 'play');
  }, seedJournal(p));
  await page.goto('/');
  await expect(board(page)).toBeVisible();
}
const board = (page: Page) => page.locator('.pl-board');
const key = (page: Page, name: string) => board(page).getByRole('button', { name, exact: true }).first();
/** A place on a key, `y` from its top to its foot. */
const on = async (page: Page, name: string, y = 0.5): Promise<Spot> => { const r = (await key(page, name).boundingBox())!; return { x: r.x + r.width / 2, y: r.y + r.height * y }; };
const lit = (page: Page) => page.locator('.pl-cell.lit').evaluateAll((l) => [...new Set(l.map((e) => e.getAttribute('aria-label')))].sort());
const notes = async (page: Page, track = 'k') => (await storedSong<Project>(page)).sections.flatMap((s) => s.notes[track] ?? []);
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' }).first().tap();

for (const size of ['phone', 'small', 'tablet', 'landscape', 'sideways'] as const) test(`keys, chords and piano fit, are large enough and can be told apart (${size})`, async ({ browser }) => {
  const { page, context, errors } = await touchPage(browser, size);
  await open(page);
  const scale = await board(page).getByRole('button').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')!));
  expect(scale.length).toBeGreaterThanOrEqual(8);
  expect(scale.filter((n) => /[♯♭]/.test(n))).toEqual([]);
  const check = async (what: string) => {
    expect(await overflow(page), what).toBe(0);
    const b = (await board(page).boundingBox())!, cells = await page.locator('.pl-cell').evaluateAll((l) => l.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right, r.top, r.bottom]));
    for (const [l, r, t, bottom] of cells) { expect(l).toBeGreaterThanOrEqual(b.x - 1); expect(r).toBeLessThanOrEqual(b.x + b.width + 1); expect(t).toBeGreaterThanOrEqual(b.y - 1); expect(bottom).toBeLessThanOrEqual(b.y + b.height + 1); }
    expect(b.y + b.height).toBeLessThanOrEqual(SIZES[size].height);
    await page.screenshot({ path: test.info().outputPath(`${what}.png`) });
    expect(await axe(page, ['.pane-arrange']), what).toEqual([]);
    expect(await weakControls(page), what).toEqual([]);
  };
  await check('scale');
  expect(await tooSmall(page, '.pl')).toEqual([]);
  await page.getByRole('button', { name: 'Chords', exact: true }).tap();
  await expect(page.locator('.pl-chord')).toHaveCount(3);
  await check('chords');
  expect(await tooSmall(page, '.pl')).toEqual([]);
  await page.getByRole('button', { name: 'Keys', exact: true }).tap();
  await page.getByRole('button', { name: 'In scale' }).tap();
  await expect(page.locator('.pl-piano').first()).toBeVisible();
  await check('piano');
  // The black keys are as narrow as on any piano. The white ones are not.
  const white = await page.locator('.pl-cell.white').evaluateAll((l) => Math.min(...l.map((e) => e.getBoundingClientRect().width)));
  expect(white).toBeGreaterThanOrEqual(43.5);
  expect(errors).toEqual([]);
  await context.close();
});

test('several fingers hold several notes, and one can slide', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone'), h = await hand(page);
  await open(page);
  await h.press(await on(page, 'C3'), 0); await h.press(await on(page, 'E3'), 1); await h.press(await on(page, 'G3'), 2);
  await expect.poll(() => lit(page)).toEqual(['C3', 'E3', 'G3']);
  await h.move(await on(page, 'A3'), 2);
  await expect.poll(() => lit(page)).toEqual(['A3', 'C3', 'E3']);
  await h.lift(0);
  await expect.poll(() => lit(page)).toEqual(['A3', 'E3']);
  await h.lift(1); await h.lift(2);
  await expect.poll(() => lit(page)).toEqual([]);
  await page.getByRole('button', { name: 'Sustain' }).tap();
  await h.tap(await on(page, 'D3'));
  await expect.poll(() => lit(page)).toEqual(['D3']);
  await page.getByRole('button', { name: 'Sustain' }).tap();
  await expect.poll(() => lit(page)).toEqual([]);
  await context.close();
});

test('a window that is left lets go of every key', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone'), h = await hand(page);
  await open(page);
  await h.press(await on(page, 'C3'));
  await expect.poll(() => lit(page)).toEqual(['C3']);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => lit(page)).toEqual([]);
  await context.close();
});

test('keys are recorded with the loudness of the place that was hit, as one step to undo', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone'), h = await hand(page);
  await open(page);
  await page.getByRole('button', { name: 'Record', exact: true }).last().tap();
  await expect(page.getByRole('button', { name: 'Recording' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Stop|Pause)/ }).first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700);
  await h.press(await on(page, 'C3', 0.1), 0); await h.press(await on(page, 'E3', 0.95), 1);
  await page.waitForTimeout(400);
  await h.lift(0); await h.lift(1);
  await page.waitForTimeout(200);
  await h.tap(await on(page, 'G3', 0.5));
  await page.getByRole('button', { name: 'Recording' }).tap();
  await expect.poll(async () => (await notes(page)).map((n) => n.pitch).sort()).toEqual([48, 52, 55]);
  const by = Object.fromEntries((await notes(page)).map((n) => [n.pitch, n]));
  expect(by[48].vel).toBeLessThan(55); expect(by[52].vel).toBeGreaterThan(110); expect(by[55].vel).toBeGreaterThan(70); expect(by[55].vel).toBeLessThan(90);
  expect(Math.abs(by[48].start - by[52].start)).toBeLessThan(100);
  expect(by[48].dur).toBeGreaterThan(250);
  await undo(page);
  await expect.poll(async () => (await notes(page)).length).toBe(0);
  await context.close();
});

test('chord pads play and record the chords of the section, and a note that two of them share goes on', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone'), h = await hand(page);
  await open(page);
  await page.getByRole('button', { name: 'Chords', exact: true }).tap();
  expect(await page.locator('.pl-chord .pl-cell:not(.bass)').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')))).toEqual(['C', 'Am', 'G']);
  await page.getByRole('button', { name: 'Record', exact: true }).last().tap();
  await expect(page.getByRole('button', { name: /^(Stop|Pause)/ }).first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700);
  await h.press(await on(page, 'C'), 0);
  await expect.poll(() => lit(page)).toEqual(['C']);
  await page.waitForTimeout(150);
  await h.press(await on(page, 'Am'), 1);
  await h.lift(0);
  // C and E belong to both chords.
  await expect.poll(() => lit(page)).toEqual(['Am']);
  await h.lift(1);
  await h.tap(await on(page, 'Bass G2'));
  await page.getByRole('button', { name: 'Recording' }).tap();
  await expect.poll(async () => (await notes(page)).filter((n) => n.pitch === 43).length).toBe(1);
  const all = await notes(page), first = Math.min(...all.map((n) => n.start)), opening = all.filter((n) => n.start === first);
  expect(new Set(opening.map((n) => n.pitch % 12))).toEqual(new Set([0, 4, 7]));
  expect(new Set(all.filter((n) => n.start > first && n.pitch > 45).map((n) => n.pitch % 12))).toEqual(new Set([9, 0, 4]));
  await undo(page);
  await expect.poll(async () => (await notes(page)).length).toBe(0);
  await context.close();
});

test('pads take several fingers, and a track of recordings offers one that can be played', async ({ browser }) => {
  const { page, context, errors } = await touchPage(browser, 'phone'), h = await hand(page);
  await open(page);
  const choose = async (name: string) => { await page.getByRole('button', { name: /Choose track and section$/ }).tap(); await page.getByRole('menuitemradio', { name }).or(page.getByRole('menuitemcheckbox', { name })).or(page.getByRole('menuitem', { name })).first().tap(); };
  await choose('Hits');
  await expect(page.locator('.pl-pads .pl-cell')).toHaveCount(5);
  await h.press(await on(page, 'Hit 1'), 0); await h.press(await on(page, 'Hit 4'), 1);
  await expect.poll(() => lit(page)).toEqual(['Hit 1', 'Hit 4']);
  await h.lift(0); await h.lift(1);
  await page.screenshot({ path: test.info().outputPath('pads.png') });
  expect(await tooSmall(page, '.pl')).toEqual([]);
  await choose('Coda');
  await choose('Keys');
  await page.getByRole('button', { name: 'Chords', exact: true }).tap();
  // The coda has no chords of its own.
  await expect(page.locator('.pl-chord')).toHaveCount(3);
  await page.getByRole('button', { name: 'Arrange', exact: true }).tap();
  await page.locator('[data-channel="v"] .arr-head-name').tap();
  await page.getByRole('button', { name: 'Write', exact: true }).tap();
  await expect(page.locator('.pl-none')).toContainText('This track holds recordings');
  await page.locator('.pl-none').getByRole('button', { name: 'Keys' }).tap();
  await expect(board(page)).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
});

test('after a call the song goes on with the next touch, where it was', async ({ browser }) => {
  const { page, context, errors } = await touchPage(browser, 'phone'), h = await hand(page);
  // As on an iPhone: the audio is taken away, and handed back only while a lifted finger is dealt with.
  await page.addInitScript(() => {
    const w = window as unknown as { made: AudioContext[]; strict: boolean; ok: boolean }, Real = AudioContext;
    w.made = []; w.strict = false; w.ok = false;
    addEventListener('pointerup', () => { w.ok = true; setTimeout(() => { w.ok = false; }, 0); }, true);
    window.AudioContext = class extends Real {
      constructor(o?: AudioContextOptions) { super(o); w.made.push(this); }
      override resume() { return w.strict && !w.ok ? Promise.reject(new DOMException('no touch', 'NotAllowedError')) : super.resume(); }
    };
  });
  await open(page);
  await page.getByRole('button', { name: 'Play', exact: true }).tap();
  await expect(page.getByRole('button', { name: /^(Stop|Pause)/ }).first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(600);
  const state = () => page.evaluate(() => { const c = (window as unknown as { made: AudioContext[] }).made.find((x) => x.currentTime > 0)!; return [c.state, c.currentTime] as const; });
  await page.evaluate(async () => { const w = window as unknown as { made: AudioContext[]; strict: boolean }; w.strict = true; await w.made.find((x) => x.currentTime > 0)!.suspend(); });
  await page.waitForTimeout(400);
  const [was, at] = await state();
  expect(was).toBe('suspended');
  await expect(page.getByRole('button', { name: /^(Stop|Pause)/ }).first()).toBeVisible();
  // Anywhere will do. This tab is open already.
  const tab = (await page.getByRole('tab', { name: 'Play' }).boundingBox())!;
  await h.press({ x: tab.x + tab.width / 2, y: tab.y + tab.height / 2 });
  await page.waitForTimeout(100);
  expect((await state())[0]).toBe('suspended');
  await h.lift();
  await expect.poll(async () => (await state())[0]).toBe('running');
  await expect.poll(async () => (await state())[1]).toBeGreaterThan(at + 0.2);
  expect(errors).toEqual([]);
  await context.close();
});

test('the buttons at the foot of a phone go back to the editor that was open', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone');
  await open(page);
  const nav = page.getByRole('navigation', { name: 'Main' }), tab = (name: string) => page.getByRole('tab', { name });
  await nav.getByRole('button', { name: 'Band' }).tap();
  await expect(tab('Mixer')).toHaveAttribute('aria-selected', 'true');
  await tab('Drums').tap();
  await nav.getByRole('button', { name: 'Write' }).tap();
  await expect(tab('Play')).toHaveAttribute('aria-selected', 'true');
  await nav.getByRole('button', { name: 'Band' }).tap();
  await expect(tab('Drums')).toHaveAttribute('aria-selected', 'true');
  await context.close();
});

test('a take ends with the song, and one tap begins the next', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone');
  await open(page);
  const record = page.locator('.pl-record'), stop = page.getByRole('button', { name: /^(Stop|Pause)/ }).first();
  for (let i = 0; i < 2; i++) {
    await record.tap();
    await expect(record).toHaveText('Recording');
    await expect(stop).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(500);
    await stop.tap();
    await expect(record).toHaveText('Record');
    await expect(record).toHaveAttribute('aria-pressed', 'false');
  }
  // Playing alone writes nothing.
  await page.getByRole('button', { name: 'Play', exact: true }).tap();
  await expect(stop).toBeVisible();
  await expect(record).toHaveText('Record');
  await context.close();
});

test('a kit without pads shows every key, and pads without sounds say so', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone'), p = song();
  await open(page, { ...p, tracks: [{ ...p.tracks[0], kind: 'drum' }, { ...p.tracks[2], patch: { type: 'pads', name: 'None', pads: [] } }] });
  await expect(page.locator('.pl-piano').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chords', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'In scale' })).toHaveCount(0);
  await page.getByRole('button', { name: /Choose track and section$/ }).tap();
  await page.getByRole('menu').getByText('Hits').tap();
  await expect(page.locator('.pl-none')).toContainText('No pad of “Hits” has a sound yet');
  await page.getByRole('button', { name: 'Open the sampler' }).tap();
  await expect(page.getByRole('tab', { name: 'Sampler' })).toHaveAttribute('aria-selected', 'true');
  await context.close();
});
