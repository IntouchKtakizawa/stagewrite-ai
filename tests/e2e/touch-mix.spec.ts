// Sections, takes, levels and the sampler with fingers on a phone.
import { expect, test, type Page } from '@playwright/test';
import { newClip } from '../../src/state/daw';
import { emptyProject, emptySection, newTrack, type Project } from '../../src/state/project';
import { hand, SIZES, tooSmall, touchPage } from './fingers';
import { seedJournal, storedSong } from './song';
import { overflow } from './studio';

const take = (id: string, over: object) => newClip({ id, trackId: 'v', name: id, asset: 'gone', start: 0, length: 8, takes: 'g', ...over });
const song = (over: Partial<Project> = {}): Project => ({
  ...emptyProject(), id: 'mix', name: 'Mix', bpm: 120, sections: ['Verse', 'Chorus', 'Bridge'].map((name) => ({ ...emptySection(name, 4), id: name })),
  tracks: ['Voice', 'Guitar', 'Bass', 'Organ', 'Choir', 'Bells'].map((name, i) => ({ ...newTrack('piano', name), id: 'vgboce'[i], ...(i ? {} : { kind: 'audio' as const }) })),
  clips: [take('one', { mute: true }), take('two', { mute: true }), take('three', {})], ...over,
});
async function open(page: Page, ui: object, p = song()) {
  await page.addInitScript(([j, u]) => {
    if (sessionStorage.getItem('begun')) return;
    sessionStorage.setItem('begun', '1');
    localStorage.setItem('sw3:workspace', u); localStorage.setItem('stagewrite3:journal', j); localStorage.setItem('stagewrite3:current', 'mix'); localStorage.setItem('sw3:arrange-snap', 'bar');
  }, [seedJournal(p), JSON.stringify({ mode: 'studio', inspectorOpen: false, ...ui })]);
  await page.goto('/');
  if (p.clips.length) await page.getByRole('button', { name: 'Not now' }).tap();
}
const read = (page: Page) => storedSong<Project>(page);
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' }).first().tap();

/** A second of A3. */
function tone() {
  const n = 44100, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(n, 24); b.writeUInt32LE(n * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * 220 * i) / n)), 44 + i * 2);
  return b;
}

for (const size of ['phone', 'tablet'] as const) test(`the open section moves with a finger, and the others scroll (${size})`, async ({ browser }) => {
  const { page, context } = await touchPage(browser, size), h = await hand(page);
  await open(page, { pane: 'arrange' });
  const names = async () => (await read(page)).sections.map((s) => s.name), name = (i: number) => page.locator(`[data-section="${i}"] .arr-section-name`);
  const second = (await name(1).boundingBox())!;
  await h.drag({ x: second.x + 30, y: second.y + 20 }, -80);
  await expect.poll(() => page.getByTestId('arrange-scroll').evaluate((e) => e.scrollLeft)).toBeGreaterThan(30);
  expect(await names()).toEqual(['Verse', 'Chorus', 'Bridge']);
  for (let calm = 0; calm < 4; calm++) { await page.evaluate(() => { document.querySelector<HTMLElement>('.arr-scroll')!.scrollLeft = 0; }); await page.waitForTimeout(80); }
  await expect(name(0)).toHaveAttribute('aria-pressed', 'true');
  const r = (await name(0).boundingBox())!, wide = (await page.locator('.arr-section[data-section="0"]').boundingBox())!.width;
  await h.drag({ x: r.x + 30, y: r.y + 20 }, wide * 1.7);
  await expect.poll(names).toEqual(['Chorus', 'Verse', 'Bridge']);
  // What was recorded over it goes along.
  expect((await read(page)).clips.map((c) => c.start)).toEqual([7680, 7680, 7680]);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await undo(page);
  await expect.poll(names).toEqual(['Verse', 'Chorus', 'Bridge']);
  // One finger on the open section and one below it zoom.
  const q = (await name(0).boundingBox())!, low = q.y + 200;
  await h.press({ x: q.x + 40, y: q.y + 20 }, 0); await h.move({ x: q.x + 60, y: q.y + 20 }, 0); await h.press({ x: q.x + 90, y: low }, 1);
  for (let i = 1; i <= 8; i++) { await h.move({ x: q.x + 60 + (wide * 1.6 * i) / 8, y: q.y + 20 }, 0); await h.move({ x: q.x + 90 - i * 4, y: low }, 1); }
  await h.lift(1); await h.lift(0);
  await page.waitForTimeout(500);
  expect(await names()).toEqual(['Verse', 'Chorus', 'Bridge']);
  await context.close();
});

test('takes are shown, chosen as a whole and swiped together on a phone', async ({ browser }) => {
  const { page, context, errors } = await touchPage(browser, 'phone'), h = await hand(page);
  await open(page, { pane: 'arrange' });
  await page.getByRole('button', { name: 'Show 3 takes' }).tap();
  await expect(page.locator('.take-clip')).toHaveCount(3);
  const heard = async () => (await read(page)).clips.filter((c) => !c.mute).sort((a, b) => a.start - b.start).map((c) => c.name);
  const r = (await page.locator('.take-clip').first().boundingBox())!;
  expect(r.height).toBeGreaterThanOrEqual(36);
  await h.drag({ x: r.x + r.width * 0.25, y: r.y + r.height / 2 }, r.width * 0.5);
  await expect.poll(async () => (await heard()).length).toBe(3);
  expect((await heard())[1]).toBe('one');
  expect((await read(page)).clips.filter((c) => ['one', 'two', 'three'].includes(c.id))).toHaveLength(3);
  await undo(page);
  await expect.poll(heard).toEqual(['three']);
  // The header of a take row opens what can be done with the take.
  await page.locator('.take-name').nth(1).tap();
  await page.getByRole('menuitem', { name: /Use the whole take/ }).or(page.getByRole('menuitemcheckbox', { name: /Use the whole take/ })).tap();
  await expect.poll(heard).toEqual(['two']);
  expect(await overflow(page)).toBe(0);
  expect(errors).toEqual([]);
  await context.close();
});

for (const size of ['phone', 'small', 'tablet', 'landscape'] as const) test(`a finger across a fader passes by, and along it sets the level (${size})`, async ({ browser }) => {
  const { page, context, errors } = await touchPage(browser, size), h = await hand(page);
  await open(page, { editor: 'mixer', pane: 'editor' });
  const slider = page.getByRole('slider', { name: 'Voice volume' }), cap = async () => { const r = (await slider.locator('.fader-cap').boundingBox())!; return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  await slider.scrollIntoViewIfNeeded();
  const level = async () => (await read(page)).tracks[0].volume, was = await level(), tall = (await slider.boundingBox())!;
  expect(tall.height).toBeGreaterThan(tall.width);
  await h.drag(await cap(), -70, 5);
  await page.waitForTimeout(500);
  expect(await level()).toBe(was);
  await slider.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await h.drag(await cap(), 0, 24);
  await expect.poll(level).toBeLessThan(was);
  await undo(page);
  await expect.poll(level).toBe(was);
  expect(await overflow(page)).toBe(0);
  expect(await tooSmall(page, '.transport')).toEqual([]);
  expect(await tooSmall(page, '.topbar')).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('mixer.png') });
  expect(errors).toEqual([]);
  await context.close();
});

test('the beginning of the sound and of its loop are held apart in the sampler', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone'), h = await hand(page);
  await open(page, { editor: 'sampler', pane: 'editor' }, song({ clips: [], tracks: [] }));
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a file' }).tap();
  await (await chooser).setFiles([{ name: 'tone.wav', mimeType: 'audio/wav', buffer: tone() }]);
  await page.getByRole('button', { name: 'Play over the keyboard' }).tap();
  const start = page.getByRole('slider', { name: 'Start', exact: true }), loop = page.getByRole('slider', { name: 'Loop start' });
  await expect(start).toBeVisible();
  if (!(await loop.count())) await page.getByRole('button', { name: 'Loop', exact: true }).or(page.getByRole('switch', { name: 'Loop' })).first().tap();
  const wave = (await page.locator('.wv-box').first().boundingBox())!, under = (await page.getByRole('button', { name: 'Record a new sound' }).boundingBox())!;
  expect(under.y).toBeGreaterThanOrEqual(wave.y + wave.height);
  const params = async () => { const x = (await read(page)).tracks.at(-1)?.patch; return x?.type === 'sampler' ? [x.params.start ?? 0, x.params.loopStart ?? 0] : [NaN, NaN]; };
  const back = async () => { const r = (await loop.boundingBox())!; await h.drag({ x: r.x + r.width / 2, y: wave.y + wave.height * 0.8 }, wave.x - r.x - r.width / 2 - 10); await expect.poll(async () => (await params())[1]).toBeLessThan(0.01); };
  await back();
  await h.drag({ x: wave.x + 8, y: wave.y + wave.height * 0.8 }, wave.width * 0.3);
  await expect.poll(async () => (await params())[1]).toBeGreaterThan(0.2);
  expect((await params())[0]).toBeLessThan(0.01);
  await back();
  await h.drag({ x: wave.x + 8, y: wave.y + wave.height * 0.2 }, wave.width * 0.2);
  await expect.poll(async () => (await params())[0]).toBeGreaterThan(0.1);
  await context.close();
});

for (const size of ['phone', 'tablet'] as const) test(`the start of a recording and its fade are held apart (${size})`, async ({ browser }) => {
  const { page, context } = await touchPage(browser, size), h = await hand(page);
  await open(page, { editor: 'audio', pane: 'editor' }, song({ clips: [], tracks: [] }));
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import audio…' }).tap();
  await (await chooser).setFiles([{ name: 'tone.wav', mimeType: 'audio/wav', buffer: tone() }]);
  await expect(page.getByRole('slider', { name: 'Start', exact: true })).toBeVisible();
  const wave = (await page.locator('.wv-box').first().boundingBox())!, clip = async () => { const [c] = (await read(page)).clips; return [c.offset, c.fadeIn]; };
  await h.drag({ x: wave.x + 8, y: wave.y + wave.height * 0.75 }, wave.width * 0.3);
  await expect.poll(async () => (await clip())[0]).toBeGreaterThan(0.15);
  expect((await clip())[1]).toBe(0);
  await undo(page);
  await expect.poll(async () => (await clip())[0]).toBe(0);
  await h.drag({ x: wave.x + 8, y: wave.y + 12 }, wave.width * 0.3);
  await expect.poll(async () => (await clip())[1]).toBeGreaterThan(0.15);
  expect((await clip())[0]).toBe(0);
  await context.close();
});

test('a long section name does not widen the page', async ({ browser }) => {
  for (const size of ['phone', 'small'] as const) {
    const { page, context } = await touchPage(browser, size);
    const p = song({ clips: [], name: 'A very long name for a song that somebody wrote at night' });
    await open(page, { pane: 'arrange' }, { ...p, sections: p.sections.map((s) => ({ ...s, name: 'Instrumental middle eight with choir' })) });
    await expect(page.locator('.arr-lanes')).toBeVisible();
    expect(await overflow(page)).toBe(0);
    expect(await page.evaluate(() => [...document.querySelectorAll('.topbar, .topbar button, [class*=transport] button')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > innerWidth + 0.5).length), size).toBe(0);
    expect(await page.evaluate(() => innerWidth)).toBe(SIZES[size].width);
    await context.close();
  }
});
