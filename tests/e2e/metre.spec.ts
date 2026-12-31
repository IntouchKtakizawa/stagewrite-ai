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

  // On the ruler: 4/4 at the start, 3/4 from bar 3, and 4/4 again from bar 5.
  await expect.poll(() => metres(page)).toEqual(['4/4', '3/4', '4/4']);
  expect(await page.locator('.arr-metre').evaluateAll((l) => l.map((x) => x.getAttribute('title')))).toEqual(['4/4 from bar 1', '3/4 from bar 3', '4/4 from bar 5']);
  // In the score: once more at each change.
  await expect(signs(page)).toHaveCount(once * 3);

  // The transport shows the metre and the beat at the playhead.
  const ruler = (await page.locator('.arr-ruler').boundingBox())!, places = await page.locator('.arr-metre').evaluateAll((l) => l.map((x) => x.parentElement!.getBoundingClientRect().left));
  await page.mouse.click(places[1] + 2, ruler.y + ruler.height - 4);
  await expect(time(page)).toHaveAccessibleName('Time signature, 3/4 in Waltz');
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(/^\s*3\.1\.1$/);
  await page.mouse.click(places[2] + 2, ruler.y + ruler.height - 4);
  await expect(time(page)).toHaveAccessibleName('Time signature, 4/4');
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(/^\s*5\.1\.1$/);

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
