// How a song is played: styles, recordings, writing a performance down, older songs, quality and offline sounds.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { makeNote } from '../../src/music/notes';
import type { Project } from '../../src/state/schema';
import { newPerformance } from '../../src/state/performance';
import { newProject, newTrack } from '../../src/state/project';
import { seedJournal, storedSong } from './song';
import { axe, openStudio, overflow } from './studio';

const CACHE = 'stagewrite-samples-v1', GRAND = 'grand-salamander';
const notes = [0, 480, 960, 1440].map((start, i) => makeNote({ pitch: 60 + i, start, dur: 400, vel: 90 }));
function song(old = false): Project {
  const made = newProject(), p = { ...made, sections: [{ ...made.sections[0], chords: [0, 5, 7, 0].map((root, i) => ({ ...made.sections[0].chords[i], root })) }] };
  return { ...p, id: 'played', updatedAt: Date.now(), name: 'Played', tracks: [{ ...newTrack('piano', 'Keys'), id: 'keys' }], sections: [{ ...p.sections[0], notes: { keys: notes } }], performance: old ? undefined : newPerformance(7) };
}
async function open(page: Page, p: Project, ui: Parameters<typeof openStudio>[1] = {}, theme?: 'light' | 'dark') {
  await page.addInitScript(([j, id]) => { if (!sessionStorage.getItem('songs')) { sessionStorage.setItem('songs', '1'); localStorage.setItem('stagewrite3:journal', j); localStorage.setItem('stagewrite3:current', id); } }, [seedJournal(p), p.id] as const);
  await openStudio(page, { level: 'studio', mode: 'studio', editor: 'piano', inspectorOpen: true, trackId: 'keys', ...ui } as never, theme);
}
const stored = (page: Page) => storedSong<Project>(page);
const playing = (page: Page) => page.locator('.insp-group').filter({ has: page.getByRole('button', { name: /^Playing/ }) });
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
/** Without the service worker, so that what the page itself asks for can be counted. */
test.use({ serviceWorkers: 'block' });
const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z');

test('a style and single settings are chosen for a track, and can be undone', async ({ page }) => {
  await open(page, song());
  const g = playing(page);
  await g.getByLabel('Style', { exact: true }).selectOption('live');
  await expect(g.getByText('Wider timing and dynamics')).toBeVisible();
  await expect(g.getByLabel('Human touch')).toHaveValue('150');
  await expect.poll(async () => (await stored(page)).performance?.channels.keys).toEqual({ preset: 'live' });
  // Three steps of the arrow keys are one step back.
  await g.getByLabel('Human touch').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await stored(page)).performance?.channels.keys.params).toEqual({ human: 135 });
  await undo(page);
  await expect(g.getByLabel('Human touch')).toHaveValue('150');
  await undo(page);
  await expect(g.getByLabel('Style', { exact: true })).toHaveValue('');
    await g.getByRole('button', { name: 'New take' }).click();
  await expect.poll(async () => (await stored(page)).performance?.seed).not.toBe(7);
  await page.getByLabel('Human touch in this section').fill('50');
  await expect.poll(async () => Object.values((await stored(page)).performance!.sections)).toEqual([0.5]);
});

test('recordings are chosen for a track and for a part of the band, and playback asks for them', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/samples/')) asked.push(r.url()); });
  await open(page, song());
  const box = playing(page).getByLabel('Recordings');
  await box.selectOption('old');
  await expect.poll(async () => (await stored(page)).performance?.channels.keys).toEqual({ set: 'old' });
  await box.selectOption(GRAND);
  await expect.poll(async () => { const t = (await stored(page)).tracks[0].patch; return t?.type === 'samples' && t.set; }).toBe(GRAND);
  asked.length = 0;
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect.poll(() => asked.filter((u) => u.includes(`/lib/${GRAND}@`)).length).toBeGreaterThan(0);
  await page.keyboard.press('Space');

  // The same from the browser, for the chords of the band.
  await page.locator('.head-row, [data-channel]').filter({ hasText: 'Chords' }).first().click();
  await page.getByRole('button', { name: 'Browser', exact: true }).click();
  await page.getByRole('tab', { name: 'Instruments' }).click();
  await page.getByLabel('Search instruments').fill('concert grand');
  await page.getByRole('button', { name: 'Concert grand', exact: true }).click();
  await expect(page.getByLabel('About Concert grand')).toContainText('198');
  await shot(page, 'browser');
  await page.getByRole('button', { name: 'Use for Chords' }).click();
  await expect.poll(async () => (await stored(page)).performance?.channels.chords?.set).toBe(GRAND);
});

test('the chords of the band are strummed as the player is told', async ({ page }) => {
  const p = song();
  await open(page, { ...p, playback: { ...p.playback, instrument: 'guitar-clean' } });
  await page.locator('.arr-head-name').filter({ hasText: 'Chords' }).click();
  const g = playing(page);
  await g.getByLabel('Style', { exact: true }).selectOption({ label: 'Folk strumming' });
  await g.getByLabel('Picking pattern').selectOption({ index: 1 });
  await g.getByLabel('Strum time').fill('70');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await stored(page)).performance?.channels.chords).toEqual({ preset: 'folk', params: { pattern: 1, strum: 70 } });
  await shot(page, 'strum');
  await g.getByRole('button', { name: 'Reset' }).click();
  await expect.poll(async () => (await stored(page)).performance?.channels).toEqual({});
});

test('a performance is written into the notes as one step', async ({ page }) => {
  await open(page, song());
  const g = playing(page), was = notes;
  await g.getByRole('button', { name: 'Write performance into the notes…' }).click();
  await expect(g.getByRole('group', { name: 'Write performance into the notes' })).toContainText('You can undo this');
  await shot(page, 'write');
  await g.getByRole('button', { name: 'Write into the notes', exact: true }).click();
  await expect.poll(async () => (await stored(page)).performance?.channels.keys?.params?.human).toBe(0);
  const now = (await stored(page)).sections[0].notes.keys;
  expect(now).toHaveLength(was.length);
  expect(now.map((n) => [n.start, n.vel])).not.toEqual(was.map((n) => [n.start, n.vel]));
  await undo(page);
  await expect.poll(async () => { const s = await stored(page); return [s.sections[0].notes.keys, s.performance?.channels]; }).toEqual([was, {}]);
});

test('an older song is offered the recorded instruments, takes them, and goes back', async ({ page }) => {
  await open(page, song(true));
  const offer = page.getByRole('button', { name: 'Play this song with the recorded instruments' });
  await expect(offer).toBeVisible();
  await shot(page, 'offer');
  await offer.click();
  await expect(offer).toBeHidden();
  await expect.poll(async () => !!(await stored(page)).performance).toBe(true);
  expect((await stored(page)).sections[0].notes.keys).toEqual(notes);
  await undo(page);
  await expect.poll(async () => (await stored(page)).performance).toBeUndefined();
  await page.getByRole('button', { name: 'Play with the recorded instruments' }).click();
  await page.getByRole('button', { name: 'Sound as before version 6' }).click();
  await expect.poll(async () => (await stored(page)).performance).toBeUndefined();
  await expect(offer).toBeHidden();
});

test('single notes say how they are played', async ({ page }) => {
  await open(page, song());
  await page.locator('.pr-scroll').focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Note tools' }).click();
  await page.getByRole('menuitem', { name: /^How they are played/ }).click();
  const panel = page.getByRole('dialog', { name: 'How these notes are played' }), field = panel.getByLabel('Human touch of these notes');
  await shot(page, 'notes');
  await field.focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await stored(page)).sections[0].notes.keys.map((n) => n.human)).toEqual([0.95, 0.95, 0.95, 0.95]);
});

test('the notes of a guitar get another way of playing, and the field says in full what is left to the player', async ({ page }) => {
  const p = song();
  await open(page, { ...p, tracks: [{ ...newTrack('guitar-clean', 'Keys'), id: 'keys' }] });
  await page.locator('.pr-scroll').focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Note tools' }).click();
  await page.getByRole('menuitem', { name: /^How they are played/ }).click();
  const panel = page.getByRole('dialog', { name: 'How these notes are played' });
  expect(await panel.locator('select').count()).toBeGreaterThan(1);
  // What is chosen can be read in full.
  expect(await panel.locator('select').evaluateAll((l) => l.every((el) => { const s = el as HTMLSelectElement, c = document.createElement('canvas').getContext('2d')!, of = getComputedStyle(s); c.font = of.font; return c.measureText(s.selectedOptions[0].text).width <= s.clientWidth - parseFloat(of.paddingLeft) - parseFloat(of.paddingRight); }))).toBe(true);
  await panel.getByLabel('Played').selectOption({ index: 2 });
  const art = await panel.getByLabel('Played').inputValue();
  expect(art).not.toBe('');
  await expect.poll(async () => (await stored(page)).sections[0].notes.keys.map((n) => n.art)).toEqual(Array(4).fill(art));
  await shot(page, 'guitar-notes');
});

/** Accessible name, text or tag of what has the focus. */
const focused = (page: Page) => page.evaluate(() => { const e = document.activeElement!; return e === document.body ? 'body' : e.getAttribute('aria-label') ?? e.textContent?.trim() ?? e.tagName; });

test('the focus stays where the work is when controls take each other\'s place', async ({ page }) => {
  await open(page, song());
  const g = playing(page), opener = g.getByRole('button', { name: 'Write performance into the notes…' }), asked = g.getByRole('group', { name: 'Write performance into the notes' });
  await opener.press('Enter');
  await expect.poll(() => focused(page)).toBe('Write into the notes');
  await page.keyboard.press('Escape');
  await expect(asked).toBeHidden();
  await expect.poll(() => focused(page)).toBe('Write performance into the notes…');
  await page.keyboard.press('Enter');
  await asked.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect.poll(() => focused(page)).toBe('Write performance into the notes…');
  await page.keyboard.press('Enter');
  await asked.getByRole('button', { name: 'Write into the notes' }).press('Enter');
  await expect.poll(() => focused(page)).toBe('Write performance into the notes…');
  await g.getByLabel('Style', { exact: true }).selectOption('live');
  await g.getByRole('button', { name: 'Reset' }).press('Enter');
  await expect.poll(() => focused(page)).toBe('Style');
});

test('Escape answers the question first, and only then closes the panel on a tablet', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 1000 });
  await open(page, song());
  await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  const g = playing(page), asked = g.getByRole('group', { name: 'Write performance into the notes' });
  await g.getByRole('button', { name: 'Write performance into the notes…' }).press('Enter');
  await expect(asked).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(asked).toBeHidden();
  await expect(g).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(g).toHaveCount(0);
});

test('turning the player on moves the focus to what can be set now', async ({ page }) => {
  const p = song();
  await open(page, { ...p, playback: { ...p.playback, humanize: false } });
  await playing(page).getByRole('button', { name: 'Turn it on' }).press('Enter');
  await expect.poll(() => focused(page)).toBe('Style');
});

test('a style says when it belongs to another kind of instrument', async ({ page }) => {
  const p = song();
  await open(page, { ...p, performance: { ...p.performance!, channels: { keys: { preset: 'folk' } } } });
  const g = playing(page);
  await expect(g.getByLabel('Style', { exact: true }).locator('option:checked')).toHaveText('Folk strumming, not for this instrument');
  await expect(g.getByText('Folk strumming is a style of another kind of instrument')).toBeVisible();
  // A kit is for drum tracks, and a drum track has its kits in its own place.
  await expect(g.getByLabel('Recordings').locator('option', { hasText: 'Studio kit' })).toHaveCount(0);
});

test('a drum track is offered no instruments, and a song that plays as before is still offered the rest', async ({ page }) => {
  const p = song();
  await open(page, { ...p, tracks: [...p.tracks, { ...newTrack('piano', 'Hits'), id: 'hits', kind: 'drum' }], performance: { ...p.performance!, song: { set: 'old', params: { human: 0 } }, channels: { keys: { set: GRAND } } } });
  await page.locator('.arr-head-name').filter({ hasText: 'Hits' }).click();
  await expect(page.getByLabel('Style of the song')).toBeVisible();
  await expect(page.getByLabel('Recordings')).toHaveCount(0);
  await page.getByRole('button', { name: 'Play with the recorded instruments' }).press('Enter');
  await expect.poll(async () => { const s = (await stored(page)).performance!; return [s.song.set, s.channels.keys.set]; }).toEqual([undefined, GRAND]);
  await expect.poll(() => focused(page)).toBe('Style of the song');
});

for (const width of [1440, 390]) test(`accepting the offer leaves the focus at the editor, at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await open(page, song(true), { inspectorOpen: false });
  await page.getByRole('button', { name: 'Play this song with the recorded instruments' }).press('Enter');
  await expect.poll(() => focused(page)).toBe('Piano roll');
});

test('one panel at a time lies over the music on a tablet, and both stay on a desktop', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 1000 });
  await open(page, song());
  const panel = (name: string) => page.locator('.slide-over').filter({ has: page.getByRole('button', { name: `Close ${name}`, exact: true }) });
  await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  await page.getByRole('button', { name: 'Browse instruments' }).click();
  await expect(panel('inspector')).toHaveCount(0);
  await expect(panel('browser')).toBeVisible();
  await expect(panel('browser').getByRole('button', { name: /^Close/ })).toHaveCount(1);
  await page.getByLabel('Search instruments').click();
  await shot(page, 'slide-over');
  await page.keyboard.press('Escape');
  await expect(panel('browser')).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Browse instruments' }).click();
  await expect(page.getByLabel('Search instruments')).toBeVisible();
  await expect(playing(page)).toBeVisible();
});

test('the tabs of the browser are moved through with the arrow keys', async ({ page }) => {
  await open(page, song());
  await page.getByRole('button', { name: 'Browser', exact: true }).click();
  const tab = (name: string) => page.getByRole('tablist', { name: 'Browser' }).getByRole('tab', { name });
  await tab('Instruments').click();
  await page.keyboard.press('ArrowRight');
  await expect(tab('Effects')).toBeFocused();
  await expect(tab('Effects')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(tab('Sounds')).toBeFocused();
  await page.keyboard.press('End');
  await expect(tab('Effects')).toBeFocused();
  await expect(tab('Sounds')).toHaveAttribute('tabindex', '-1');
});

test('the quality of recorded instruments is chosen and remembered', async ({ page }) => {
  await open(page, song());
  await page.getByRole('button', { name: /^Settings/ }).first().click();
  const seg = page.getByLabel('Quality of recorded instruments');
  await seg.getByText('Lightweight').click();
  await expect(page.getByText('Exports always use everything.')).toContainText('fewest recordings');
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('sw4:quality')!) as { sounds: string }).sounds)).toBe('light');
});

test('an instrument is saved for offline and removed, and nothing is fetched before that', async ({ page }) => {
  test.setTimeout(150_000);
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/samples/lib/')) asked.push(r.url()); });
  await open(page, song());
  const kept = () => page.evaluate(async ([c, id]) => (await (await caches.open(c)).keys()).filter((r) => r.url.includes(`/samples/lib/${id}@`)).length, [CACHE, GRAND]);
  await page.getByRole('button', { name: /^Settings/ }).first().click();
  await page.locator('.packs summary').click();
  const row = page.locator('.packs li').filter({ hasText: 'Concert grand' });
  await expect(row).toContainText('Not on this device');
  expect(asked).toEqual([]);
  await row.getByRole('button', { name: 'Save Concert grand for offline' }).press('Enter');
  const stop = row.getByRole('button', { name: /^Stop/ });
  await expect(stop).toBeFocused();
  // The bar can be seen in the dark as well: both of its colours are ours.
  expect(await row.locator('progress').evaluate((el) => getComputedStyle(el).appearance)).toBe('none');
  await expect(row).toContainText('. On this device', { timeout: 90_000 });
  await expect(row.getByRole('button', { name: 'Remove Concert grand from this device' })).toBeFocused();
  expect(await kept()).toBe(199);
  await page.keyboard.press('Enter');
  await expect(row).toContainText('Not on this device');
  expect(await kept()).toBe(0);
  await expect(row.getByRole('button', { name: 'Save Concert grand for offline' })).toBeFocused();
  // Nothing that came is told apart from something that came.
  await page.route('**/samples/lib/**', (r) => r.abort());
  await row.getByRole('button', { name: 'Save Concert grand for offline' }).click();
  await expect(row.getByRole('alert')).toContainText('Nothing of it could be fetched. Check your connection');
  await page.unroute('**/samples/lib/**');
  // A connection that fails says so, and keeps what came.
  await page.route('**/samples/lib/**/*.flac', (r) => r.abort());
  await row.getByRole('button', { name: 'Save Concert grand for offline' }).click();
  await expect(row.getByRole('alert')).toContainText('Check your connection');
});

test('recordings that do not come are named, and can be asked for again', async ({ page }) => {
  await open(page, song());
  await page.route('**/samples/lib/**/*.flac', (r) => r.abort());
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  const told = page.getByText(/Concert grand/).filter({ hasText: 'Check your connection' });
  await expect(told.first()).toBeVisible();
  await expect(told.first()).toContainText('None of the recordings of');
  await page.unroute('**/samples/lib/**/*.flac');
  const again = page.waitForResponse((r) => r.url().includes(`/lib/${GRAND}@`) && r.url().endsWith('.flac') && r.ok());
  await page.getByRole('button', { name: 'Try again' }).click();
  await again;
  await expect(page.getByText('All recordings of this song are here now.')).toBeVisible();
});

test('MIDI is exported as written or as played', async ({ page }) => {
  // The save dialog of the system cannot be driven from a test.
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await open(page, song());
  const save = async (played: boolean) => {
    await page.keyboard.press('ControlOrMeta+e');
    const box = page.locator('dialog[open]');
    await box.getByRole('radio', { name: /MIDI/ }).check();
    if (played) await box.getByRole('switch', { name: /^As played/ }).click();
    await shot(page, `midi-${played}`);
    const file = page.waitForEvent('download');
    await box.getByRole('button', { name: 'Export', exact: true }).click();
    const d = await file;
    return { name: d.suggestedFilename(), data: await readFile(await d.path()) };
  };
  const plain = await save(false), live = await save(true), pedals = (b: Buffer) => b.reduce((n, x, i) => n + ((x & 0xf0) === 0xb0 && b[i + 1] === 64 ? 1 : 0), 0);
  expect([plain.name, live.name]).toEqual(['Played.mid', 'Played.mid']);
  expect(live.data.equals(plain.data)).toBe(false);
  expect(pedals(live.data)).toBeGreaterThan(pedals(plain.data));
});

for (const [width, height] of [[1440, 900], [768, 1024], [390, 844]]) for (const theme of ['light', 'dark'] as const) {
  test(`reads well at ${width} in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme });
    await open(page, song(), width < 768 ? { pane: 'inspector' } : {}, theme);
    const g = playing(page);
    if (width === 768) await page.getByRole('button', { name: 'Inspector', exact: true }).click();
    await g.getByLabel('Style', { exact: true }).scrollIntoViewIfNeeded();
    await expect(g.getByText('Pedals', { exact: true })).toBeVisible();
    await expect(g.getByLabel('Bring out the melody')).toBeVisible();
    await g.getByText('More', { exact: true }).click();
    await g.evaluate((el) => el.scrollIntoView());
    await shot(page, `playing-${width}-${theme}`);
    expect(await overflow(page)).toBe(0);
    expect(await axe(page)).toEqual([]);
    if (width === 768) await page.keyboard.press('Escape');
    if (width < 768) { await page.getByRole('button', { name: 'Menu', exact: true }).click(); await page.getByRole('menuitem', { name: 'Settings' }).click(); } else await page.getByRole('button', { name: /^Settings/ }).first().click();
    await page.locator('.packs summary').click();
    await page.locator('.packs').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await shot(page, `settings-${width}-${theme}`);
    expect(await page.locator('.sheet').evaluateAll((l) => l.flatMap((el) => [el, ...el.querySelectorAll('.set-row, .seg')]).filter((el) => el.scrollWidth > el.clientWidth + 1).length)).toBe(0);
    expect(await overflow(page)).toBe(0);
    expect(await axe(page)).toEqual([]);
  });
  test(`offers, browses and sets notes at ${width} in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await open(page, song(true), { inspectorOpen: false }, theme);
    const look = async (name: string) => { await shot(page, `${name}-${width}-${theme}`); expect(await overflow(page), name).toBe(0); expect(await axe(page), name).toEqual([]); };
    await expect(page.getByRole('button', { name: 'Play this song with the recorded instruments' })).toBeVisible();
    await look('offer');
    await page.getByRole('button', { name: 'Play this song with the recorded instruments' }).click();
    if (width >= 768) {
      await page.locator('.pr-scroll').focus();
      await page.keyboard.press('ControlOrMeta+a');
      await page.getByRole('button', { name: 'Note tools' }).click();
      await page.getByRole('menuitem', { name: /^How they are played/ }).click();
      await expect(page.getByRole('dialog', { name: 'How these notes are played' })).toBeVisible();
      await look('notes');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Browser', exact: true }).click();
      await page.getByRole('tab', { name: 'Instruments' }).click();
      await page.getByLabel('Search instruments').fill('concert grand');
      await page.getByRole('button', { name: 'Concert grand', exact: true }).click();
      await expect(page.getByLabel('About Concert grand')).toBeVisible();
      await look('browser');
    }
  });
}

test('a first song is played by the recorded instruments and is not taken for an older one', async ({ page }) => {
  await openStudio(page, { level: 'studio', mode: 'studio', editor: 'piano', inspectorOpen: true } as never);
  await expect(page.getByLabel('Style of the song')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play this song with the recorded instruments' })).toHaveCount(0);
});
