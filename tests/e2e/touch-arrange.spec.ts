// The timeline with fingers: regions, sections and track names, at the sizes of phones and tablets.
import { expect, test, type Page } from '@playwright/test';
import { newClip } from '../../src/state/daw';
import { emptyProject, emptySection, newTrack, type Project } from '../../src/state/project';
import { hand, touchPage, type Spot } from './fingers';
import { seedJournal, storedSong } from './song';
import { overflow } from './studio';

const BAR = 1920;
// At 120 a bar is two seconds. The recordings have no files here: nothing below listens to them.
const song = (over: Partial<Project> = {}): Project => ({
  ...emptyProject(), id: 'touch', name: 'Touch', bpm: 120, sections: [{ ...emptySection('Verse', 4), id: 'S' }, { ...emptySection('Chorus', 4), id: 'T' }, { ...emptySection('Bridge', 8), id: 'U' }],
  tracks: [{ ...newTrack('piano', 'Voice'), id: 'v', kind: 'audio' }, { ...newTrack('piano', 'Guitar'), id: 'g', kind: 'audio' }, { ...newTrack('piano', 'Kit'), id: 'k', kind: 'drum' }],
  clips: [newClip({ id: 'a', trackId: 'v', name: 'a', asset: 'gone', start: 0, length: 4 }), newClip({ id: 'c', trackId: 'g', name: 'c', asset: 'gone', start: BAR, length: 2 })],
  patterns: [{ id: 'x', name: 'Beat', steps: 16, swing: 0, humanize: 0, lanes: [{ note: 36, steps: [{ at: 0, vel: 100, prob: 1 }] }] }],
  blocks: [{ id: 'd', trackId: 'k', patternId: 'x', start: 0, length: BAR }], ...over,
});
async function open(page: Page, p = song()) {
  await page.addInitScript((j) => {
    if (sessionStorage.getItem('begun')) return;
    sessionStorage.setItem('begun', '1');
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.6, editor: 'mixer', pane: 'arrange' }));
    // At the first zoom of a phone, Smart would go by two bars.
    localStorage.setItem('sw3:arrange-snap', 'bar');
    localStorage.setItem('stagewrite3:journal', j); localStorage.setItem('stagewrite3:current', 'touch');
  }, seedJournal(p));
  await page.goto('/');
  await expect(page.locator('.arr-clip').first()).toBeVisible();
  // The notice about the missing file pushes the timeline down.
  await page.getByRole('button', { name: 'Not now' }).tap();
}
const read = (page: Page) => storedSong<Project>(page);
const clip = async (page: Page, id: string) => { const c = (await read(page)).clips.find((x) => x.id === id)!; return { bar: +(c.start / BAR).toFixed(3), track: c.trackId, length: +c.length.toFixed(2), offset: +c.offset.toFixed(2), fadeIn: +c.fadeIn.toFixed(2) }; };
const box = async (page: Page, id: string) => (await page.locator(`[data-clip="${id}"], [data-block="${id}"]`).boundingBox())!;
const middle = async (page: Page, id: string): Promise<Spot> => { const r = await box(page, id); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
const left = (page: Page) => page.getByTestId('arrange-scroll').evaluate((e) => e.scrollLeft);
/** Back to the start of the song, once the view has come to rest. */
const home = async (page: Page) => { for (let calm = 0; calm < 4;) { calm = (await left(page)) === 0 ? calm + 1 : 0; await page.evaluate(() => { document.querySelector<HTMLElement>('.arr-scroll')!.scrollLeft = 0; }); await page.waitForTimeout(80); } };
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' }).first().tap();

for (const size of ['phone', 'small', 'tablet', 'landscape'] as const) test(`a finger scrolls over a recording, chooses it with a tap, then moves and trims it (${size})`, async ({ browser }) => {
  const { page, context, errors } = await touchPage(browser, size), h = await hand(page);
  await open(page);
  const bar = (await box(page, 'a')).width / 2, from = await middle(page, 'a');
  await h.drag(from, -90);
  await expect.poll(() => left(page)).toBeGreaterThan(40);
  await expect(page.locator('.arr-clip.selected')).toHaveCount(0);
  expect(await clip(page, 'a')).toMatchObject({ bar: 0, length: 4 });
  await home(page);

  await h.tap(await middle(page, 'a'));
  await expect(page.locator('[data-clip="a"]')).toHaveAttribute('aria-selected', 'true');
  const tools = page.getByRole('group', { name: 'Chosen regions' });
  await expect(tools).toContainText('a');
  for (const b of await tools.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);

  // Along, with the place said above the finger.
  const at = await middle(page, 'a');
  await h.press(at);
  for (let i = 1; i <= 8; i++) await h.move({ x: at.x + (bar * i) / 8, y: at.y });
  await expect(page.locator('.arr-bubble')).toHaveText('Bar 2, beat 1');
  await page.screenshot({ path: test.info().outputPath('moving.png') });
  await h.lift();
  await expect(page.locator('.arr-bubble')).toHaveCount(0);
  await expect.poll(() => clip(page, 'a')).toMatchObject({ bar: 1, track: 'v', length: 4 });
  expect(await left(page)).toBe(0);

  // Its start, held at the side and not at the corner, where the fade is.
  const r = await box(page, 'a');
  await h.drag({ x: r.x + 10, y: r.y + r.height - 10 }, bar);
  await expect.poll(() => clip(page, 'a')).toMatchObject({ bar: 2, length: 2, offset: 2, fadeIn: 0 });
  await undo(page);
  await expect.poll(() => clip(page, 'a')).toMatchObject({ bar: 1, length: 4, offset: 0 });
  await h.drag({ x: r.x + 10, y: r.y + 8 }, bar / 2);
  await expect.poll(async () => (await clip(page, 'a')).fadeIn).toBeGreaterThan(0.8);
  await undo(page); await undo(page);
  await expect.poll(() => clip(page, 'a')).toMatchObject({ bar: 0, length: 4, fadeIn: 0 });
  expect(await overflow(page)).toBe(0);
  expect(errors).toEqual([]);
  await context.close();
});

test('two fingers on a chosen recording zoom and do not move it', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone'), h = await hand(page);
  await open(page);
  await h.tap(await middle(page, 'a'));
  await expect(page.locator('.arr-clip.selected')).toHaveCount(1);
  const m = await middle(page, 'a'), was = (await box(page, 'a')).width;
  await h.press({ x: m.x - 20, y: m.y }, 0); await h.press({ x: m.x + 20, y: m.y }, 1);
  for (let i = 1; i <= 6; i++) { await h.move({ x: m.x - 20 - i * 6, y: m.y }, 0); await h.move({ x: m.x + 20 + i * 6, y: m.y }, 1); }
  await h.lift(1); await h.lift(0);
  await expect.poll(async () => (await box(page, 'a')).width).toBeGreaterThan(was * 1.4);
  expect(await clip(page, 'a')).toMatchObject({ bar: 0, length: 4 });
  await context.close();
});

test('a finger that rests at the edge takes the view along, and another track takes the recording', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone'), h = await hand(page);
  await open(page);
  await h.tap(await middle(page, 'a'));
  const m = await middle(page, 'a'), row = (await middle(page, 'c')).y - m.y;
  await h.drag(m, 378 - m.x, 0, 900);
  await expect.poll(async () => (await clip(page, 'a')).bar).toBeGreaterThan(2);
  expect(await left(page)).toBeGreaterThan(150);
  await undo(page);
  await expect.poll(async () => (await clip(page, 'a')).bar).toBe(0);
  await home(page);
  await h.drag(await middle(page, 'a'), 0, row);
  await expect.poll(async () => (await clip(page, 'a')).track).toBe('g');
  await context.close();
});

test('the bar of a chosen region adds others by tapping, and its menu trims and moves to the playhead', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone'), h = await hand(page);
  await open(page);
  await h.tap(await middle(page, 'a'));
  const tools = page.getByRole('group', { name: 'Chosen regions' }), menu = () => tools.getByRole('button', { name: 'What to do with the chosen regions' }).tap();
  const r = await box(page, 'a'), ruler = (await page.locator('.arr-ruler').boundingBox())!;
  await h.tap({ x: r.x + r.width / 2 + 1, y: ruler.y + 27 });
  await menu();
  await page.getByRole('menuitem', { name: 'Trim', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'Trim the end to the playhead' }).tap();
  await expect.poll(() => clip(page, 'a')).toMatchObject({ bar: 0, length: 2 });
  await menu();
  await page.getByRole('menuitem', { name: 'Move to the playhead' }).tap();
  await expect.poll(() => clip(page, 'a')).toMatchObject({ bar: 1, length: 2 });
  await tools.getByRole('button', { name: 'Select more' }).tap();
  await h.tap(await middle(page, 'c')); await h.tap(await middle(page, 'd'));
  await expect(tools).toContainText('3 regions');
  await page.screenshot({ path: test.info().outputPath('three.png') });
  await tools.getByRole('button', { name: 'Done' }).tap();
  await expect(tools).toHaveCount(0);
  await context.close();
});

test('a drum block moves and repeats by finger once it is chosen', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'tablet'), h = await hand(page);
  await open(page);
  const block = async () => { const b = (await read(page)).blocks[0]; return [b.start / BAR, b.length / BAR]; }, bar = (await box(page, 'd')).width;
  await h.tap(await middle(page, 'd'));
  await expect(page.locator('.arr-block.selected')).toHaveCount(1);
  await h.drag(await middle(page, 'd'), bar);
  await expect.poll(block).toEqual([1, 1]);
  const r = await box(page, 'd');
  await h.drag({ x: r.x + r.width - 8, y: r.y + r.height / 2 }, bar);
  await expect.poll(block).toEqual([1, 2]);
  await context.close();
});

test('the first tap on a track chooses it, and the second opens its menu', async ({ browser }) => {
  const { page, context } = await touchPage(browser, 'phone');
  await open(page);
  const name = page.locator('[data-channel="g"] .arr-head-name');
  await name.tap();
  await expect(page.locator('[data-channel="g"]')).toHaveClass(/selected/);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await name.tap();
  await expect(page.getByRole('menu')).toBeVisible();
  await context.close();
});
