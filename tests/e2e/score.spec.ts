import { expect, test, type Locator, type Page } from '@playwright/test';
import { encodeShare } from '../../src/state/schema';
import { newProject, newTrack, type Project } from '../../src/state/project';
import type { NoteEvent } from '../../src/music/notes';

let id = 0;
const line = (pitches: number[], dur = 480, from = 0): NoteEvent[] => pitches.map((pitch, i) => ({ id: `t${id++}`, pitch, start: from + i * dur, dur, vel: 90 }));

function song(): Project {
  const p = newProject();
  const bass = { ...newTrack('bass', 'Bass'), clef: 'bass' as const };
  p.name = 'Test piece';
  p.tracks = [p.tracks[0], bass];
  const [melody] = p.tracks;
  p.sections = [
    { ...p.sections[0], notes: { [melody.id]: line([72, 74, 76, 77, 79, 77, 76, 74]), [bass.id]: line([36, 43, 41, 43], 1920) } },
    { ...p.sections[0], id: 'second', name: 'Chorus', repeat: 3, notes: { [melody.id]: line([67, 69, 71, 72]) } },
  ];
  return p;
}

async function open(page: Page, p: Project) {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', pane: 'editor', editor: 'score', split: 0.15 })); });
  await page.goto(`#s=${encodeShare(p)}`);
  await expect(page.locator('.score-system svg').first()).toBeVisible({ timeout: 20_000 });
  return problems;
}
const status = (page: Page) => page.locator('#score-status');
const heads = (page: Page) => page.locator('.score-head');
/** Middle of a notehead. Its box is that of a line of text in the music font, so much taller than the ink. */
async function middle(at: Locator) {
  const b = (await at.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function press(page: Page, at: Locator) {
  const m = await middle(at);
  await page.mouse.click(m.x, m.y);
}
const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z');

test('music glyphs come from our own origin under the production policy', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (r) => { if (!r.url().startsWith('http://localhost') && !r.url().startsWith('blob:')) outside.push(r.url()); });
  const font = page.waitForResponse((r) => /Bravura.*\.woff2/.test(r.url()));
  const problems = await open(page, song());
  expect((await font).status()).toBe(200);
  expect(await page.evaluate(() => [...document.fonts].some((f) => f.family.includes('Bravura') && f.status === 'loaded'))).toBe(true);
  expect(problems).toEqual([]);
  expect(outside).toEqual([]);
  // Two staves, each with its notes; section names and the repeat count are printed.
  await expect(heads(page)).toHaveCount(16);
  await expect(page.locator('.score-mark')).toHaveText(['Verse', 'Chorus']);
  await expect(page.locator('.score-times')).toHaveText('×3');
});

test('a new song shows its harmony on a chord staff', async ({ page }) => {
  await open(page, newProject());
  await expect(page.locator('.score-chord')).toHaveCount(4);
  await expect(page.locator('.score-slash')).toHaveCount(16);
});

test('clicking selects, and keys change the selected note in single undo steps', async ({ page }) => {
  await open(page, song());
  await press(page, heads(page).first());
  await expect(status(page)).toHaveText('C 5, quarter note, bar 1, beat 1, Melody.');
  await page.keyboard.press('ArrowUp');
  await expect(status(page)).toContainText('D 5');
  // An edit has now switched Undo on. The score must still win its keys from the app's own shortcuts.
  await page.keyboard.press('4');
  await expect(status(page)).toContainText('eighth note');
  await page.keyboard.press('.');
  await expect(status(page)).toContainText('dotted eighth note');
  await expect(page.getByRole('tab', { name: 'Score' })).toHaveAttribute('aria-selected', 'true');
  await undo(page);
  await undo(page);
  await expect(status(page)).toContainText('D 5, quarter note');
  await undo(page);
  await expect(status(page)).toContainText('C 5, quarter note');
  await page.keyboard.press('ArrowRight');
  await expect(status(page)).toContainText('D 5, quarter note, bar 1, beat 2');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(status(page)).toContainText('2 notes selected');
  await page.keyboard.press('Delete');
  await expect(heads(page)).toHaveCount(14);
  await undo(page);
  await expect(heads(page)).toHaveCount(16);
});

test('each press is its own undo step, and a triplet keeps the length it had', async ({ page }) => {
  await open(page, song());
  await press(page, heads(page).first());
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(status(page)).toContainText('E 5');
  await undo(page);
  await expect(status(page)).toContainText('D 5, quarter note, bar 1, beat 1');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  await expect(status(page)).toContainText('E 5, quarter note, bar 1, beat 2');
  await undo(page);
  await expect(status(page)).toContainText('D 5, quarter note, bar 1, beat 2');
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toContainText('D 5, quarter note, bar 1, beat 1');
  await page.keyboard.press('4');
  await page.keyboard.press('Shift+T');
  await expect(status(page)).toContainText('triplet eighth note');
});

test('typing letters writes notes at the caret', async ({ page }) => {
  const p = song();
  p.sections[0].notes = {};
  await open(page, p);
  const before = await heads(page).count();
  await page.locator('.score-scroll').focus();
  await page.keyboard.press('n');
  await expect(status(page)).toContainText('Writing on Melody');
  await page.keyboard.press('5');
  for (const k of ['c', 'd', 'e', 'g']) await page.keyboard.press(k);
  await expect(heads(page)).toHaveCount(before + 4);
  await expect(status(page)).toContainText('G 5, sixteenth note, bar 1, beat 1');
  await page.keyboard.press('0');
  await page.keyboard.press('+');
  await page.keyboard.press('f');
  await expect(status(page)).toContainText('F sharp 5');
  // Still in the score: G is a note here, not the Compose panel.
  await expect(page.locator('.score')).toHaveAttribute('data-input', 'true');
  await page.keyboard.press('Shift+A');
  await expect(status(page)).toContainText('2 notes selected');
  await page.keyboard.press('Backspace');
  await expect(heads(page)).toHaveCount(before + 4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(status(page)).toContainText('Nothing selected');
});

test('clicking the staff writes a note where the preview stands', async ({ page }) => {
  const p = song();
  p.sections[0].notes = {};
  await open(page, p);
  const before = await heads(page).count();
  await page.getByRole('button', { name: 'Write notes' }).click();
  const caret = (await page.locator('.score-caret').boundingBox())!;
  await page.mouse.move(caret.x + 6, caret.y + caret.height / 2);
  await expect(page.locator('.score-ghost')).toBeVisible();
  await page.mouse.click(caret.x + 6, caret.y + caret.height / 2);
  await expect(heads(page)).toHaveCount(before + 1);
  await expect(status(page)).toContainText('B 4, quarter note, bar 1, beat 1');
});

test('selecting in another section and track opens both', async ({ page }) => {
  await open(page, song());
  await press(page, heads(page).last());
  await expect(status(page)).toContainText('Melody');
  await expect(status(page)).toContainText('quarter note, bar 5');
  expect(await page.locator('.is-selected').count()).toBe(1);
});

test('dragging a box and shift-clicking select several notes', async ({ page }) => {
  await open(page, song());
  const a = await middle(heads(page).nth(0)), d = await middle(heads(page).nth(3));
  await press(page, heads(page).nth(0));
  await press(page, heads(page).nth(2));
  await page.keyboard.down('Shift');
  await press(page, heads(page).nth(0));
  await page.keyboard.up('Shift');
  await expect(status(page)).toContainText('3 notes selected');
  await page.mouse.move(a.x - 14, d.y - 14);
  await page.mouse.down();
  await page.mouse.move(d.x + 20, a.y + 14, { steps: 5 });
  await page.mouse.up();
  await expect(status(page)).toContainText('4 notes selected');
});

test('clicking an empty place on the staff moves the playhead', async ({ page }) => {
  await open(page, song());
  const before = (await page.locator('.score-playhead').boundingBox())!;
  // Between the staves, under the third beat of the first bar.
  const third = await middle(heads(page).nth(2));
  await page.mouse.click(third.x, third.y + 48);
  await expect.poll(async () => (await page.locator('.score-playhead').boundingBox())!.x).toBeGreaterThan(before.x + 40);
});

test('playing lights up the sounding notes and follows the music', async ({ page }) => {
  const p = song();
  p.bpm = 200;
  p.sections = Array.from({ length: 8 }, (_, i) => ({ ...p.sections[0], id: `s${i}`, notes: { [p.tracks[0].id]: line([72, 74, 76, 77], 960) } }));
  await open(page, p);
  await page.locator('.score-scroll').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.is-sounding').first()).toBeAttached({ timeout: 20_000 });
  await expect.poll(() => page.locator('.score-scroll').evaluate((el) => el.scrollTop), { timeout: 40_000 }).toBeGreaterThan(50);
  await page.keyboard.press('Space');
  await expect(page.locator('.is-sounding')).toHaveCount(0);
});

test('printing shows only the score, in black on white, from the dark theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => { window.print = () => { document.documentElement.dataset.printed = 'yes'; }; });
  await open(page, song());
  await page.locator('.score-scroll').focus();
  await page.keyboard.press('ControlOrMeta+p');
  await expect(page.locator('html')).toHaveAttribute('data-printed', 'yes');
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  const paper = page.locator('.score-print');
  await expect(paper).toBeVisible();
  await expect(page.locator('#root')).toBeHidden();
  await expect(paper.getByRole('heading', { name: 'Test piece' })).toBeVisible();
  await expect(paper).toHaveCSS('color', 'rgb(0, 0, 0)');
  await expect(paper).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  expect(await paper.locator('svg').count()).toBeGreaterThan(0);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(paper).toHaveCount(0);
});

test('two hundred bars of six staves draw only what is near', async ({ page }) => {
  const p = newProject();
  p.tracks = Array.from({ length: 6 }, (_, i) => newTrack('piano', `Part ${i + 1}`));
  p.sections = Array.from({ length: 10 }, (_, s) => ({ ...p.sections[0], id: `s${s}`, name: `Part ${s + 1}`, chords: [], bars: 20, notes: Object.fromEntries(p.tracks.map((t, j) => [t.id, line(Array.from({ length: 40 }, (_, i) => 60 + ((i * 7 + j) % 14)), 960)])) }));
  await open(page, p);
  const drawn = await page.locator('.score-system').count();
  expect(drawn).toBeLessThan(14);
  await page.locator('.score-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(page.locator('.score-number').last()).toHaveText(/19\d|200/);
  expect(await page.locator('.score-system').count()).toBeLessThan(14);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('notes can be written with a thumb', async ({ page }) => {
    const p = song();
    p.sections[0].notes = {};
    await open(page, p);
    await page.getByRole('button', { name: 'Write notes' }).tap();
    await page.getByRole('button', { name: 'Half note' }).tap();
    await page.getByRole('button', { name: 'Write E' }).tap();
    await expect(status(page)).toContainText('E 5, half note, bar 1');
    await page.getByRole('button', { name: 'Up a step' }).tap();
    await expect(status(page)).toContainText('F 5');
    for (const b of await page.locator('.score-pad button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Stop writing' }).tap();
    const first = await middle(heads(page).first());
    await page.touchscreen.tap(first.x, first.y);
    await expect(status(page)).toContainText('F 5, half note');
  });
});
