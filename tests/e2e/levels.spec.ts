// Simple, Studio and Advanced: three ways to see one song. None of them may change it.
import { expect, test, type Page } from '@playwright/test';
import { addBand, addTrack, emptyProject, newTrack, startBand, type Project } from '../../src/state/project';
import { seedJournal, storedSong } from './song';
import { axe, openStudio, overflow, weakControls, type Ui } from './studio';
import { apart, bring, exportAs, file, loud, mixdown, saved, sine, wav } from './work';

type Level = NonNullable<Ui['level']>;

/** A song that uses what the lower levels hide: effects, a bus with a send and a key, routing, lines, tempo changes and mastering. */
function rich(): Project {
  const keys = { ...newTrack('piano', 'Keys'), id: 'keys' }, low = { ...newTrack('bass', 'Low'), id: 'low' };
  const p = addTrack(addTrack({ ...addBand(emptyProject(), 'drums'), id: 'rich', name: 'Rich song', bpm: 160 }, keys), low);
  const note = (id: string, pitch: number, start: number) => ({ id, pitch, start, dur: 900, vel: 96 });
  return {
    ...p, playback: { ...p.playback, humanize: false },
    sections: p.sections.map((s, i) => (i ? s : { ...s, bars: 2, repeat: 1, notes: { keys: [note('a', 60, 0), note('b', 67, 960), note('c', 64, 1920)], low: [note('d', 36, 0), note('e', 43, 1920)] } })),
    buses: [{ id: 'room', name: 'Room', colour: 2, volume: 0.9, pan: 0, mute: false, solo: false }],
    strips: {
      keys: { inserts: [{ id: 'i1', type: 'compressor', on: true, params: { threshold: -30, ratio: 4 }, side: 'low' }, { id: 'i2', type: 'chorus', on: true, params: {} }], sends: [{ bus: 'room', level: 0.6, pre: false }], output: 'master' },
      low: { inserts: [], sends: [], output: 'room' },
      room: { inserts: [{ id: 'i3', type: 'delay', on: true, params: {} }], sends: [], output: 'master' },
      master: { inserts: [{ id: 'i4', type: 'limiter', on: true, params: {} }], sends: [], output: 'master' },
    },
    automation: [{ id: 'l1', channel: 'keys', target: 'volume', on: true, points: [{ id: 'p1', tick: 0, value: 0.2, curve: 'linear' }, { id: 'p2', tick: 3000, value: 0.9, curve: 'linear' }] }],
    tempo: [{ id: 't1', tick: 1920, bpm: 120, curve: 'hold' }],
  };
}
async function open(page: Page, project: Project, ui: Ui) {
  await page.addInitScript(([p, id]) => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    if (sessionStorage.getItem('song')) return;
    sessionStorage.setItem('song', '1'); localStorage.setItem('stagewrite3:journal', p); localStorage.setItem('stagewrite3:current', id);
  }, [seedJournal(project), project.id] as const);
  await openStudio(page, { mode: 'studio', editor: 'chords', inspectorOpen: true, ...ui });
}
/** 120 dB below full scale. */
const LAST_BIT = 1e-6;
const seg = (page: Page) => page.locator('.topbar').getByRole('group', { name: 'How much is shown' });
const to = (page: Page, level: string) => seg(page).getByRole('button', { name: level, exact: true }).click();
const tabs = (page: Page) => page.locator('.pane-editor').first().getByRole('tab').allTextContents();
const workspace = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('sw3:workspace')!) as { level: Level; editor: string; side: string | null; inspectorWidth: number; browserWidth: number });
const find = async (page: Page, words: string) => { await page.keyboard.press('ControlOrMeta+k'); await page.getByRole('combobox', { name: /command/i }).fill(words); };

test('switching levels changes neither the song, nor its history, nor its sound', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await open(page, rich(), { level: 'advanced', editor: 'mixer' });
  const before = await storedSong<Project>(page);
  // What was put in is still in, so that the comparison is about something.
  expect(before.strips.keys.inserts.map((i) => [i.type, i.side])).toEqual([['compressor', 'low'], ['chorus', undefined]]);
  expect([before.buses.length, before.automation.length, before.tempo.length, before.strips.keys.sends.length]).toEqual([1, 1, 1, 1]);
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).first();
  await expect(undo).toBeDisabled();
  // Twice at one level first: the browser adds channels in any order, which moves the last bit of a 32-bit sample and nothing more.
  const first = await mixdown(page);
  expect(loud(first)).toBeGreaterThan(0.01);
  expect(apart(first, await mixdown(page)), 'two mixes at one level').toBeLessThan(LAST_BIT);
  for (const level of ['Simple', 'Studio', 'Advanced']) {
    await to(page, level);
    await expect(undo).toBeDisabled();
    const mix = await mixdown(page);
    expect(mix.length).toBe(first.length);
    expect(apart(first, mix), `the mix in ${level}`).toBeLessThan(LAST_BIT);
    expect(await storedSong<Project>(page), `the song in ${level}`).toEqual(before);
  }
  // The comparison can tell a difference.
  await page.locator('.arr-head').getByRole('button', { name: 'Mute Keys' }).click();
  expect(apart(first, await mixdown(page))).toBeGreaterThan(0.01);
  expect(errors).toEqual([]);
});

test('each level shows its own controls, and comes back after a reload', async ({ page }) => {
  await open(page, rich(), { level: 'advanced', editor: 'mixer' });
  expect(await tabs(page)).toEqual(['Chords', 'Piano roll', 'Score', 'Drums', 'Mixer', 'Lyrics', 'Audio', 'Sampler', 'Play', 'Mastering', 'Generator']);
  await expect(page.locator('.mix-bar').getByRole('button', { name: 'Mastering' })).toBeVisible();
  await to(page, 'Studio');
  await expect(page.locator('.mix-bar').getByRole('button', { name: 'Mastering' })).toHaveCount(0);
  await expect(page.locator('.mixer')).toBeVisible();
  await to(page, 'Simple');
  expect(await tabs(page)).toEqual(['Chords', 'Piano roll', 'Drums', 'Lyrics', 'Audio', 'Play', 'Generator']);
  await expect(page.locator('.mixer')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Recording settings' })).toHaveCount(0);
  await page.reload();
  await expect(seg(page).getByRole('button', { name: 'Simple' })).toHaveAttribute('aria-pressed', 'true');
  // The editor that was hidden is remembered.
  await to(page, 'Studio');
  await expect(page.locator('.mixer')).toBeVisible();
});

test('Simple names what it hides, and one press shows it at the right level', async ({ page }) => {
  await open(page, rich(), { level: 'simple' });
  const line = page.locator('.hidden-line');
  await expect(line).toContainText('You hear all of it');
  await expect(page.getByRole('button', { name: /tempo varies/ })).toBeVisible();
  await page.getByRole('button', { name: 'Keys has 2 effects. Show them' }).click();
  await expect(page.locator('.fx-panel')).toBeVisible();
  expect((await workspace(page)).level).toBe('studio');
  const toast = page.locator('.toast', { hasText: 'Studio' });
  await toast.getByRole('button', { name: 'Go back' }).click();
  expect((await workspace(page)).level).toBe('simple');
  await expect(page.locator('.fx-panel')).toHaveCount(0);
  // The menu of the track says it too, which is where a phone has it.
  await page.getByRole('button', { name: 'Keys menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'Show the automated volume' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Show 2 effects' })).toBeVisible();
  await page.keyboard.press('Escape');
  // Once for each song.
  await page.reload();
  await expect(page.locator('.arr')).toBeVisible();
  await expect(line.filter({ hasText: 'You hear all of it' })).toHaveCount(0);
});

test('the search finds everything in Simple, says where it lives, and takes you there', async ({ page }) => {
  await open(page, { ...startBand(emptyProject()), id: 'plain' }, { level: 'simple' });
  for (const [words, name, level] of [['reverb', 'Add an effect', 'Studio'], ['mixer', 'Mixer', 'Studio'], ['mastering', 'Mastering', 'Advanced'], ['freeze', 'Freeze', 'Advanced'], ['plugin', 'plugins', 'Advanced']] as const) {
    await find(page, words);
    const row = page.getByRole('option', { name: new RegExp(name) }).first();
    await expect(row, words).toBeVisible();
    await expect(row, words).toContainText(level);
    await page.keyboard.press('Escape');
  }
  await find(page, 'mastering');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: 'Mastering' })).toHaveAttribute('aria-selected', 'true');
  expect((await workspace(page)).level).toBe('advanced');
  await page.locator('.toast').getByRole('button', { name: 'Go back' }).click();
  // A key keeps its meaning at every level.
  await page.locator('.arr-head-name').first().click();
  await page.keyboard.press('3');
  await expect(page.getByRole('tab', { name: 'Score' })).toHaveAttribute('aria-selected', 'true');
});

test('a first visit begins in Simple with ways to begin, and each of them works', async ({ browser }) => {
  test.setTimeout(90_000);
  const visit = async () => { const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'] })).newPage(); await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; }); await page.goto('./'); await expect(page.getByRole('heading', { name: 'What do you want to begin with?' })).toBeVisible(); return page; };
  const start = async (label: string) => { const page = await visit(); await page.getByRole('button', { name: label }).click(); return page; };
  const heads = (page: Page) => page.locator('.arr-head').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')));

  const first = await visit();
  await expect(first.getByText('kept in this browser')).toBeVisible();
  expect(await axe(first)).toEqual([]); expect(await weakControls(first)).toEqual([]); expect(await overflow(first)).toBe(0);
  if (process.env.SHOTS) await first.screenshot({ path: `${process.env.SHOTS}/first.png` });
  expect((await workspace(first)).level).toBe('simple');
  await first.getByRole('button', { name: 'Import' }).click();
  await expect(first.getByLabel('File to import')).toBeAttached();
  await first.context().close();

  const empty = await start('Empty project');
  await expect(empty.locator('.arr')).toBeVisible();
  expect(await heads(empty)).toEqual([]);
  // Nothing was done to it, so it was not kept. An empty song opens again, and not one with chords.
  await empty.reload();
  await expect(empty.locator('.arr')).toBeVisible();
  expect(await heads(empty)).toEqual([]);
  await empty.context().close();

  const beat = await start('Make a beat');
  await expect(beat.getByRole('tab', { name: 'Drums' })).toHaveAttribute('aria-selected', 'true');
  expect(await heads(beat)).toEqual(['Drums']);
  const { data } = await exportAs(beat, /Audio/);
  let peak = 0; for (let i = 44; i + 3 < data.length; i += 3) peak = Math.max(peak, Math.abs(data.readIntLE(i, 3)));
  expect(peak / 2 ** 23, 'the beat is heard').toBeGreaterThan(0.05);
  await beat.context().close();

  const chords = await start('Chords played for me');
  await expect(chords.getByRole('tab', { name: 'Chords' })).toHaveAttribute('aria-selected', 'true');
  expect(await heads(chords)).toEqual(expect.arrayContaining(['Chords', 'Bass', 'Drums']));
  await expect.poll(async () => (await storedSong<Project>(chords)).sections.some((s) => s.chords.length > 0)).toBe(true);
  // It is still there after a reload, and is a recent song.
  await chords.reload();
  await expect(chords.locator('.arr')).toBeVisible();
  expect(await heads(chords)).toEqual(expect.arrayContaining(['Chords', 'Bass', 'Drums']));
  await chords.keyboard.press('ControlOrMeta+k');
  await chords.getByRole('combobox', { name: /command/i }).fill('start page');
  await chords.keyboard.press('Enter');
  await expect(chords.getByRole('region', { name: 'Recent songs' }).getByRole('button')).toHaveCount(1);
  await chords.getByRole('region', { name: 'Recent songs' }).getByRole('button').click();
  await expect(chords.locator('.arr')).toBeVisible();
  await chords.context().close();
});

test('the big button records onto the track that is waiting for it', async ({ browser }) => {
  const own = await browser.browserType().launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-audio-output'] });
  try {
    const page = await (await own.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'], baseURL: test.info().project.use.baseURL })).newPage();
    await page.goto('./');
    await page.getByRole('button', { name: 'Record something' }).click();
    const button = page.getByRole('button', { name: 'Record audio on Audio' });
    await expect(button).toBeVisible();
    await expect(button).toContainText('Record');
    await button.click();
    await expect(page.locator('.arr-live')).toBeVisible();
    // A bar is counted in first.
    await page.waitForTimeout(4000);
    await button.click();
    await expect(page.locator('.arr-live')).toHaveCount(0);
    await expect.poll(async () => { const s = await storedSong<Project>(page); return [s.tracks.map((t) => t.name), s.clips.map((c) => c.trackId === s.tracks[0].id)]; }).toEqual([['Audio'], [true]]);
  } finally { await own.close(); }
});

test('people who already have songs keep everything they had', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.addInitScript(([p]) => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1'); localStorage.setItem('stagewrite3:journal', p); localStorage.setItem('stagewrite3:current', 'rich'); } }, [seedJournal(rich())] as const);
  await page.goto('./');
  await expect(page.locator('.arr')).toBeVisible();
  await expect(seg(page).getByRole('button', { name: 'Advanced' })).toHaveAttribute('aria-pressed', 'true');
  await page.context().close();
});

test('panels change size with the pointer and the keys, close, and remember', async ({ page }) => {
  await open(page, rich(), { level: 'studio', browser: 'sounds' });
  const inspector = page.locator('.pane-inspector'), browserPane = page.locator('.pane-browser');
  const width = async (l: typeof inspector) => (await l.boundingBox())!.width;
  const wide = await width(inspector), edge = (await page.getByRole('separator', { name: 'Resize inspector' }).boundingBox())!;
  await page.mouse.move(edge.x + edge.width / 2, 400); await page.mouse.down(); await page.mouse.move(edge.x - 80, 400, { steps: 4 }); await page.mouse.up();
  expect(await width(inspector)).toBeGreaterThan(wide + 60);
  const narrow = await width(browserPane);
  await page.getByRole('separator', { name: 'Resize browser' }).focus();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  expect(await width(browserPane)).toBeCloseTo(narrow + 32, 0);
  const kept = await workspace(page);
  await page.reload();
  expect(await width(inspector)).toBeCloseTo(kept.inspectorWidth, 0);
  expect(await width(browserPane)).toBeCloseTo(kept.browserWidth, 0);
  await page.locator('[data-inspector-toggle]').first().click();
  await expect(inspector).toHaveCount(0);
  await page.locator('.topbar').getByRole('button', { name: 'Browser' }).click();
  await expect(browserPane).toHaveCount(0);
});

test('two editors stand side by side in Advanced, and keys go to the one in use', async ({ page }) => {
  await open(page, rich(), { level: 'advanced', editor: 'piano' });
  await page.locator('.arr-head[aria-label="Keys"] .arr-head-name').click();
  await page.keyboard.press('Shift+D');
  const side = page.getByRole('region', { name: 'Second editor' });
  await expect(side).toBeVisible();
  await side.getByRole('combobox', { name: 'Second editor' }).selectOption('mixer');
  await expect(side.locator('.mixer')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Editor', exact: true }).locator('.mixer')).toHaveCount(0);
  const ids = await page.evaluate(() => { const all = [...document.querySelectorAll('[id]')].map((e) => e.id); return all.filter((x, i) => all.indexOf(x) !== i); });
  expect(ids).toEqual([]);
  expect(await axe(page)).toEqual([]);
  expect(await overflow(page)).toBe(0);
  await to(page, 'Studio');
  await expect(side).toHaveCount(0);
  await to(page, 'Advanced');
  await expect(side.locator('.mixer')).toBeVisible();
  await side.getByRole('button', { name: 'Close second editor' }).click();
  await expect(side).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) for (const level of ['simple', 'studio'] as const) test(`${level} can be read and reached in ${theme}`, async ({ page }) => {
  await page.addInitScript((t) => localStorage.setItem('sw2:theme', t), theme);
  await open(page, rich(), { level, browser: 'effects' });
  await page.locator('.arr-head[aria-label="Keys"] .arr-head-name').click();
  expect(await axe(page)).toEqual([]);
  expect(await weakControls(page)).toEqual([]);
  for (const w of [1440, 1240, 1150, 1024, 820]) { await page.setViewportSize({ width: w, height: 900 }); await expect.poll(() => overflow(page), { message: `${w}` }).toBe(0); }
  await page.setViewportSize({ width: 1440, height: 900 });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${level}-${theme}.png` });
});

test('Simple shapes a sound with a few knobs, finishes the song with one choice, and exports three ways', async ({ page }) => {
  await open(page, { ...addTrack(emptyProject(), { ...newTrack('piano', 'Keys'), id: 'keys' }), id: 'knobs' }, { level: 'simple', browser: 'effects' });
  const inspector = page.locator('.pane-inspector'), strips = async () => (await storedSong<Project>(page)).strips;
  await page.locator('.arr-head[aria-label="Keys"] .arr-head-name').click();
  await page.locator('.pane-browser').getByRole('button', { name: /^Indie Clean/ }).first().click();
  await expect.poll(async () => (await strips()).keys?.inserts.length ?? 0).toBeGreaterThan(1);
  const knob = inspector.getByRole('list', { name: 'Sound of Keys' }).getByRole('slider').first();
  await expect(knob).toBeVisible();
  const was = await knob.getAttribute('aria-valuenow'), params = JSON.stringify((await strips()).keys.inserts);
  await knob.focus(); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
  await expect(knob).not.toHaveAttribute('aria-valuenow', was!);
  await expect.poll(async () => JSON.stringify((await strips()).keys.inserts)).not.toBe(params);
  const finish = inspector.getByRole('combobox', { name: 'Finish of the song' });
  await finish.selectOption({ label: 'Balanced Master' });
  await expect.poll(async () => (await strips()).master?.inserts.length ?? 0).toBeGreaterThan(1);
  await expect(finish).toHaveValue('balanced');
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(finish).toHaveValue('none');
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.getByRole('radiogroup', { name: 'Format' }).getByRole('radio')).toHaveCount(3);
  await page.getByRole('dialog').getByRole('button', { name: 'More formats' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Format' }).getByRole('radio')).toHaveCount(9);
});

test('the key can be corrected in the transport without moving the music', async ({ page }) => {
  await open(page, { ...rich(), id: 'key' }, { level: 'simple' });
  const pitches = async () => { const s = await storedSong<Project>(page); return [s.tonic, s.sections[0].notes.keys.map((n) => n.pitch)]; };
  await page.locator('.lcd-key').getByRole('button').first().click();
  await page.getByRole('menuitem', { name: 'Only change the key' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'D Major' }).click();
  await expect.poll(pitches).toEqual([2, [60, 67, 64]]);
});

test('Compose comes up while an effect is open', async ({ page }) => {
  await open(page, rich(), { level: 'studio' });
  await page.locator('.arr-head[aria-label="Keys"] .arr-head-name').click();
  await page.keyboard.press('5');
  await page.locator('.strip').filter({ hasText: 'Keys' }).first().locator('.slot-name').first().click();
  await expect(page.locator('.fx-panel')).toBeVisible();
  await find(page, 'compose');
  await page.keyboard.press('Enter');
  await expect(page.locator('.fx-panel')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Compose' })).toHaveAttribute('aria-selected', 'true');
});

test('the playhead, the selection, the zoom and the playing itself stay when the level changes', async ({ page }) => {
  await open(page, rich(), { level: 'advanced' });
  await page.locator('.arr-head[aria-label="Low"] .arr-head-name').click();
  await page.getByRole('button', { name: 'Zoom in' }).first().click();
  const lane = async () => (await page.locator('.arr-section').first().boundingBox())!.width;
  const wide = await lane();
  await page.getByRole('button', { name: 'Loop', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const stop = page.getByRole('button', { name: 'Stop', exact: true });
  await expect(stop).toBeVisible();
  // Counted by the page itself, so that a stop between two looks is not missed.
  await page.evaluate(() => {
    const w = window as unknown as { stops: number }; w.stops = 0;
    new MutationObserver(() => { if (!document.querySelector('.transport [aria-label="Stop"]')) w.stops += 1; }).observe(document.querySelector('.transport')!, { subtree: true, childList: true, attributes: true });
  });
  for (const level of ['Simple', 'Studio', 'Advanced', 'Simple']) {
    const place = page.locator('.lcd-position'), was = await place.textContent();
    await to(page, level);
    await expect(place, level).not.toHaveText(was!);
    await expect(stop, level).toBeVisible();
    await expect(page.locator('.arr-head.selected'), level).toHaveAttribute('aria-label', 'Low');
    expect(await lane(), level).toBeCloseTo(wide, 0);
  }
  expect(await page.evaluate(() => (window as unknown as { stops: number }).stops)).toBe(0);
});

test('on an instrument the big button records the notes of a keyboard', async ({ page }) => {
  await page.addInitScript(() => {
    const input = { name: 'Test keys', state: 'connected', onmidimessage: null as ((e: unknown) => void) | null };
    Object.assign(window, { __key: (bytes: number[]) => input.onmidimessage?.({ data: new Uint8Array(bytes), timeStamp: performance.now() }) });
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => ({ inputs: new Map([['0', input]]), onstatechange: null }) });
  });
  await open(page, { ...addTrack(emptyProject(), { ...newTrack('piano', 'Keys'), id: 'keys' }), id: 'midi' }, { level: 'simple' });
  await page.locator('.arr-head[aria-label="Keys"] .arr-head-name').click();
  const button = page.getByRole('button', { name: 'Record notes on Keys' }), key = (b: number[]) => page.evaluate((x) => (window as unknown as { __key: (b: number[]) => void }).__key(x), b);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lcd-position')).toContainText('1.2.');
  await key([0x90, 60, 100]); await page.waitForTimeout(250); await key([0x80, 60, 0]);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect.poll(async () => (await storedSong<Project>(page)).sections.flatMap((s) => s.notes.keys ?? []).map((n) => n.pitch)).toEqual([60]);
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect.poll(async () => (await storedSong<Project>(page)).sections.flatMap((s) => s.notes.keys ?? []).length).toBe(0);
});

test('each panel shows what its level asks for', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, rich(), { level: 'advanced', editor: 'audio', browser: 'effects' });
  await bring(page, file('Take.wav', wav(1, (t) => 0.4 * sine(220, t))));
  const audio = page.getByRole('region', { name: 'Audio editor' }), effects = page.locator('.pane-browser');
  const key = (n: number) => async () => { await page.locator('.arr-head[aria-label="Keys"] .arr-head-name').click(); await page.keyboard.press(String(n)); };
  const pickClip = async () => { await page.locator('.arr-clip').click(); await page.keyboard.press('7'); };
  const menu = async () => { await page.getByRole('button', { name: 'Keys menu' }).click(); };
  const openEffect = async () => { await key(5)(); await page.locator('.strip').filter({ hasText: 'Keys' }).first().locator('.slot-name').first().click(); };
  type Row = [what: string, before: () => Promise<void>, it: () => ReturnType<Page['locator']>, levels: string[]];
  const ALL = ['Simple', 'Studio', 'Advanced'], ABOVE = ['Studio', 'Advanced'], TOP = ['Advanced'], none = async () => {};
  const rows: Row[] = [
    ['level of a recording', pickClip, () => audio.getByRole('slider', { name: 'Level' }), ALL],
    ['timing', none, () => audio.getByRole('heading', { name: 'Timing' }), ABOVE],
    ['silence', none, () => audio.getByRole('heading', { name: 'Silence' }), ABOVE],
    ['clear markers', none, () => audio.getByRole('button', { name: 'Clear markers' }), ABOVE],
    ['notes of a recording', none, () => audio.getByRole('group', { name: 'View' }), TOP],
    ['ready-made sounds', none, () => effects.getByRole('button', { name: /^Indie Clean/ }), ALL],
    ['single effects', none, () => effects.getByRole('region', { name: 'Dynamics' }), ABOVE],
    ['note tools', key(2), () => page.getByRole('button', { name: 'Note tools' }), ABOVE],
    ['quantise', none, () => page.getByRole('button', { name: 'Quantise', exact: true }), ALL],
    ['metre of a section', none, () => page.locator('.pane-inspector').getByLabel('Metre of this section', { exact: true }), ABOVE],
    ['clef', none, () => page.locator('.pane-inspector').getByText('Clef', { exact: true }), ABOVE],
    ['meter', none, () => page.locator('.transport .meter'), ABOVE],
    ['freeze', menu, () => page.getByRole('menuitem', { name: /^Freeze/ }), TOP],
    ['strip to the mixer', none, () => page.getByRole('menuitem', { name: 'Show in the mixer' }), ABOVE],
  ];
  const mixing: Row[] = [
    ['two settings of an effect', openEffect, () => page.getByRole('group', { name: 'Compare two settings' }), TOP],
    ['new bus', none, () => page.locator('.mixer').getByRole('button', { name: 'Bus', exact: true }), TOP],
    ['mastering', none, () => page.locator('.mix-bar').getByRole('button', { name: 'Mastering' }), TOP],
  ];
  for (const level of ALL) {
    await to(page, level);
    for (const [what, before, it, levels] of level === 'Simple' ? rows : [...rows, ...mixing]) {
      if (what === 'two settings of an effect') await page.keyboard.press('Escape');
      await before();
      await expect(it().first(), `${what} in ${level}`).toBeVisible({ visible: levels.includes(level) });
    }
    await page.keyboard.press('Escape');
    // An open effect fills the inspector. After a reload none is open.
    await saved(page); await page.reload(); await expect(page.locator('.arr')).toBeVisible();
  }
});
