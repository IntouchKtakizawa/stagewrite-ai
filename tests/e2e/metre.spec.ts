// A section with a metre of its own, set in the inspector and followed through the ruler, the transport and the score.
import { expect, test, type Page } from '@playwright/test';
import { newProject, type Project } from '../../src/state/project';
import { seedJournal, storedSong } from './song';

/** Three sections of two bars of 4/4. */
function song(): Project {
  const p = newProject(), t = p.tracks[0].id;
  const part = (i: number, name: string) => ({
    ...p.sections[0], id: `s${i}`, name, repeat: 1, bars: 2, chords: [0, 1].map((k) => ({ id: `c${i}${k}`, root: 0, quality: '' as const, beats: 4 })),
    notes: { [t]: [0, 480, 960].map((start, k) => ({ id: `n${i}${k}`, pitch: 67 + k, start, dur: 480, vel: 90 })) },
  });
  return { ...p, id: 'metre', name: 'Metre', bpm: 120, sections: [part(0, 'Verse'), part(1, 'Waltz'), part(2, 'Coda')] };
}
async function open(page: Page) {
  await page.addInitScript((p) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', p);
    localStorage.setItem('stagewrite3:current', 'metre');
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.45, editor: 'score', inspectorOpen: true }));
  }, seedJournal(song()));
  await page.goto('/');
  await expect(page.locator('.score-system svg').first()).toBeVisible({ timeout: 20_000 });
}
const metres = (page: Page) => page.locator('.arr-metre').allTextContents();
const signs = (page: Page) => page.locator('.score-system .vf-timesignature');
const time = (page: Page) => page.locator('.lcd-meter button');

test('a section can have its own metre, and the ruler, the transport and the score follow it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  expect(await metres(page)).toEqual([]);
  await expect(time(page)).toHaveAccessibleName('Time signature, 4/4');
  const once = await signs(page).count();
  expect(once).toBeGreaterThan(0);

  await page.locator('.arr-section-name').filter({ hasText: 'Waltz' }).click();
  const choice = page.getByLabel('Metre of this section');
  await expect(choice).toHaveValue('');
  await choice.selectOption('3/4');

  // On the ruler: 4/4 at the start, 3/4 from bar 3, and 4/4 again from bar 6, because three bars of 3/4 hold what is written in two of 4/4.
  await expect.poll(() => metres(page)).toEqual(['4/4', '3/4', '4/4']);
  expect(await page.locator('.arr-metre').evaluateAll((l) => l.map((x) => x.getAttribute('title')))).toEqual(['4/4 from bar 1', '3/4 from bar 3', '4/4 from bar 6']);
  // In the score: once more at each change, and once at the end of the line before it.
  await expect(signs(page)).toHaveCount(once * 5);

  // The transport shows the metre and the beat at the playhead.
  const ruler = (await page.locator('.arr-ruler').boundingBox())!, places = await page.locator('.arr-metre').evaluateAll((l) => l.map((x) => x.parentElement!.getBoundingClientRect().left));
  await page.mouse.click(places[1] + 2, ruler.y + ruler.height - 4);
  await expect(time(page)).toHaveAccessibleName('Time signature, 3/4 in Waltz');
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(/^\s*3\.1\.1$/);
  await page.mouse.click(places[2] + 2, ruler.y + ruler.height - 4);
  await expect(time(page)).toHaveAccessibleName('Time signature, 4/4');
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(/^\s*6\.1\.1$/);

  // It is saved with the song.
  await expect.poll(async () => (await storedSong<Project>(page)).sections.map((s) => s.timeSig ?? null)).toEqual([null, { num: 3, den: 4 }, null]);
  await page.waitForTimeout(1000);
  await page.reload();
  await expect.poll(() => metres(page)).toEqual(['4/4', '3/4', '4/4']);
  await page.locator('.arr-section-name').filter({ hasText: 'Waltz' }).click();
  await expect(choice).toHaveValue('3/4');

  // From the transport the section can be given another metre, or that of the song again. Each is one step back.
  await page.mouse.click(places[1] + 2, ruler.y + ruler.height - 4);
  await time(page).click();
  await page.getByRole('menuitemcheckbox', { name: '6/8' }).click();
  await expect.poll(() => metres(page)).toEqual(['4/4', '6/8', '4/4']);
  await time(page).click();
  await page.getByRole('menuitem', { name: 'Same as the song, 4/4' }).click();
  await expect.poll(() => metres(page)).toEqual([]);
  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => metres(page)).toEqual(['4/4', '6/8', '4/4']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => metres(page)).toEqual(['4/4', '3/4', '4/4']);
  await expect(choice).toHaveValue('3/4');
});

const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

test('a section can have its own key and grouped beats, on screen and on paper', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => { window.print = () => {}; });
  await open(page);
  const keys = page.locator('.score-system .vf-keysignature'), saved = async () => (await storedSong<Project>(page)).sections[1];
  await page.locator('.arr-section-name').filter({ hasText: 'Waltz' }).click();

  // Where the metre is, the groups of its beats and the key are too.
  await page.getByLabel('Metre of this section', { exact: true }).selectOption('7/8');
  await page.getByLabel('Metre of this section, how its beats are grouped').selectOption('3+2+2');
  await expect(page.getByLabel('Metre of this section, how its beats are grouped').locator('option:checked')).toHaveText('3+2+2');
  await expect(time(page)).toHaveAccessibleName('Time signature, 4/4');
  await page.getByLabel('Key of this section').selectOption({ label: 'E♭' });
  const ask = page.getByRole('group', { name: 'Change key of this section to E♭ Major' });
  await shot(page, 'key-ask');
  await ask.getByRole('button', { name: 'Move it up 3 semitones' }).click();
  await expect.poll(saved).toMatchObject({ key: { tonic: 3, mode: 'major' }, timeSig: { num: 7, den: 8, groups: [3, 2, 2] }, chords: [{ root: 3 }, { root: 3 }] });
  expect(Object.values((await saved()).notes)[0].map((n) => n.pitch)).toEqual([70, 71, 72]);

  // Three flats on the line of the section and announced on the line before it, and taken back at the end of its own.
  await expect(page.locator('.score-system').nth(1).locator('.vf-keysignature').first()).toBeVisible();
  expect(await keys.count()).toBeGreaterThan(0);
  await expect(page.locator('.arr-chord[title="Eb"]')).toHaveCount(2);
  await shot(page, 'score-keys');

  // The same on paper, where it is drawn anew.
  const onScreen = [await keys.count(), await signs(page).count()];
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({ media: 'print' });
  const paper = page.locator('.score-print');
  await expect(paper.locator('.score-print-system')).toHaveCount(3);
  expect([await paper.locator('.vf-keysignature').count(), await paper.locator('.vf-timesignature').count()]).toEqual(onScreen);
  // Nothing stands outside the paper.
  expect(await paper.locator('svg').evaluateAll((l) => l.every((s) => { const [, , w] = s.getAttribute('viewBox')!.split(' ').map(Number); const b = (s as SVGSVGElement).getBBox(); return b.x >= -2 && b.x + b.width <= w + 2; }))).toBe(true);
  if (SHOTS) await paper.screenshot({ path: `${SHOTS}/score-print.png` });
  await page.emulateMedia({ media: null });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));

  // Each choice was one step.
  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await saved()).key ?? null).toBeNull();
  expect((await saved()).chords[0].root).toBe(0);
});

test('the metre and key of the song and of a section are side by side on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.addInitScript((p) => { localStorage.setItem('stagewrite3:journal', p); localStorage.setItem('stagewrite3:current', 'metre'); }, seedJournal(song()));
  await page.goto('/');
  await page.getByRole('button', { name: 'Playback options' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('Metre', { exact: true })).toHaveValue('4/4');
  await sheet.getByLabel('Metre of this section', { exact: true }).selectOption('7/8');
  await expect(sheet.getByLabel('Metre of this section, how its beats are grouped')).toHaveValue('2+2+3');
  await expect(sheet.getByLabel('Metre', { exact: true })).toHaveValue('4/4');
  await sheet.getByLabel('Key of this section').selectOption({ label: 'D' });
  await sheet.getByRole('button', { name: 'Only change the key' }).click();
  await expect.poll(async () => (await storedSong<Project>(page)).sections.map((s) => [s.timeSig?.num ?? null, s.key?.tonic ?? null])).toEqual([[7, 2], [null, null], [null, null]]);
  expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await sheet.getByLabel('Key of this section').scrollIntoViewIfNeeded();
  await shot(page, 'phone-sheet');
});

test('the dialog of a section sets its length, metre and key', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await page.locator('.arr-section-name').filter({ hasText: 'Coda' }).click();
  await page.locator('.arr-section-name').filter({ hasText: 'Coda' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Length, metre and key/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Coda' });
  await dialog.getByLabel('Metre of this section', { exact: true }).selectOption('5/4');
  await dialog.getByLabel('Key of this section').selectOption({ label: 'A' });
  await shot(page, 'section-dialog');
  await dialog.getByRole('button', { name: 'Only change the key' }).click();
  await dialog.getByLabel('Scale of this section').selectOption('minor');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect.poll(async () => { const s = (await storedSong<Project>(page)).sections[2]; return [s.timeSig, s.key]; }).toEqual([{ num: 5, den: 4 }, { tonic: 9, mode: 'minor' }]);
});

test('the lyrics screen says where a section has a metre and key of its own', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await page.locator('.arr-section-name').filter({ hasText: 'Waltz' }).click();
  await page.getByLabel('Metre of this section', { exact: true }).selectOption('3/4');
  await page.getByLabel('Key of this section').selectOption({ label: 'E♭' });
  await page.getByRole('button', { name: 'Move it up 3 semitones' }).click();
  await page.getByRole('tab', { name: 'Lyrics' }).click();
  await page.getByRole('button', { name: 'Insert all headings' }).click();
  await page.getByText('Read with chords').click();
  await expect(page.locator('.ly-own')).toHaveCount(1);
  await expect(page.locator('.ly-own')).toContainText('3/4');
  await expect(page.locator('.ly-own')).toContainText('E♭');
  await shot(page, 'lyrics');
});
