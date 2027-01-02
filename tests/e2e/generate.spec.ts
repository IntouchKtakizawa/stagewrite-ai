// The beat generator: a request in words becomes a song of ordinary tracks, and one part can be written anew.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { returning } from './studio';

const ASK = 'Generate a dark melodic trap instrumental at 145 BPM with atmospheric piano, deep 808s, fast hi-hat rolls and a cinematic introduction.';
const panel = (page: Page) => page.locator('.generate');
/** The open song, as the browser keeps it. */
const song = (page: Page) => storedSong<any>(page);
async function start(page: Page) {
  await returning(page);
  await page.goto('/');
  await page.getByRole('tab', { name: 'Generator' }).click();
  await expect(panel(page)).toBeVisible();
}

test('a sentence becomes a song with a track for each part, and one part can be written anew', async ({ page }, info) => {
  const wrong: string[] = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  await start(page);
  await page.screenshot({ path: info.outputPath('empty.png') });
  await panel(page).getByRole('textbox', { name: 'Describe a beat' }).fill(ASK);
  await panel(page).getByRole('button', { name: 'Generate new song' }).click();
  await expect(panel(page).getByRole('button', { name: 'New take of Drums' })).toBeEnabled();
  await expect(panel(page).getByLabel('Tempo')).toHaveValue('145');
  await expect(panel(page).getByLabel('Style')).toHaveValue('trap');
  await expect(panel(page).getByLabel('Mood')).toHaveValue('dark');
  await expect(panel(page).locator('.gn-read')).toContainText('145');
  await page.screenshot({ path: info.outputPath('made.png') });

  await expect.poll(async () => (await song(page))?.bpm).toBe(145);
  const before = await song(page), track = (role: string, s = before) => s.recipe.parts.find((x: any) => x.role === role)?.trackId;
  expect(before.recipe.sections[before.sections[0].id]).toBe('intro');
  for (const role of ['drums', 'bass', 'chords']) expect(before.tracks.some((t: any) => t.id === track(role)), role).toBe(true);
  const held = (s: any, id: string) => JSON.stringify([s.patterns.filter((x: any) => s.blocks.some((b: any) => b.trackId === id && b.patternId === x.id)), s.sections.map((x: any) => x.notes?.[id])]);

  await panel(page).getByRole('button', { name: 'New take of Bass' }).click();
  await expect(page.getByText('Bass written anew')).toBeVisible();
  await expect.poll(async () => held(await song(page), track('bass'))).not.toBe(held(before, track('bass')));
  const after = await song(page);
  expect(held(after, track('drums'))).toBe(held(before, track('drums')));
  expect(held(after, track('chords'))).toBe(held(before, track('chords')));
  expect(after.strips).toEqual(before.strips);

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => held(await song(page), track('bass'))).toBe(held(before, track('bass')));
  expect(wrong).toEqual([]);
});

test('each song that is generated is kept, and another take asks before it replaces notes written by hand', async ({ page }) => {
  await start(page);
  const go = panel(page).getByRole('button', { name: 'Generate new song' });
  await go.click();
  await expect(panel(page).getByRole('button', { name: 'New take of Lead' })).toBeEnabled();
  const first = await song(page);
  await go.click();
  await expect.poll(async () => (await song(page)).id).not.toBe(first.id);
  const kept = await page.evaluate(() => new Promise<string[]>((done) => { const open = indexedDB.open('stagewrite3'); open.onsuccess = () => { const q = open.result.transaction('songs').objectStore('songs').getAllKeys(); q.onsuccess = () => done(q.result.map(String)); }; }));
  expect(kept).toContain(first.id);

  // A take that was undone does not come back, and Undo in the message takes back nothing else.
  const lead = async () => { const s = await song(page), t = s.recipe.parts.find((x: any) => x.role === 'lead'); return t.seed as number; };
  const before = await lead(), again = panel(page).getByRole('button', { name: 'New take of Lead' });
  await again.click();
  await expect.poll(lead).not.toBe(before);
  const refused = await lead();
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).or(page.locator('.toasts').getByRole('button', { name: 'Undo' })).first().click();
  await expect.poll(lead).toBe(before);
  await again.click();
  await expect.poll(lead).not.toBe(before);
  expect(await lead()).not.toBe(refused);

  // Take the chords of the intro away by hand.
  const chords = (await song(page)).recipe.parts.find((x: any) => x.role === 'chords').trackId;
  const now = await song(page), name = now.tracks.find((t: any) => t.id === chords).name;
  await page.getByRole('button', { name: new RegExp(`^(Select )?${name}`) }).first().click();
  await page.getByRole('tab', { name: 'Piano roll' }).click();
  await page.getByRole('application').focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.getByRole('tab', { name: 'Generator' }).click();
  await panel(page).getByRole('button', { name: 'New take of Chords' }).click();
  await expect(page.getByRole('dialog')).toContainText('Replace your changes to chords?');
  await page.getByRole('button', { name: 'Write a new take' }).click();
  await expect(page.getByText('Chords written anew')).toBeVisible();
});

test('settings are filled in before anything is written, words without effect are named, and no instruments is an error', async ({ page }) => {
  await start(page);
  const box = panel(page).getByRole('textbox', { name: 'Describe a beat' });
  await box.fill('chill lofi at 82 bpm zzyzx');
  await panel(page).getByRole('button', { name: 'Fill in settings' }).click();
  await expect(panel(page).getByLabel('Tempo')).toHaveValue('82');
  await expect(panel(page).locator('.gn-ignored')).toContainText('zzyzx');
  await expect(panel(page).getByRole('button', { name: /^New take/ })).toHaveCount(0);
  for (const b of await panel(page).getByRole('checkbox').all()) await b.uncheck();
  await panel(page).getByRole('button', { name: 'Generate new song' }).click();
  await expect(panel(page).getByRole('alert')).toContainText('Choose at least one instrument');
});

test('words keep the length and key that were set by hand, and other words begin from there again', async ({ page }) => {
  await start(page);
  const box = panel(page).getByRole('textbox', { name: 'Describe a beat' }), fill = panel(page).getByRole('button', { name: 'Fill in settings' });
  await panel(page).getByRole('combobox', { name: 'Length' }).selectOption('300');
  await panel(page).getByRole('combobox', { name: 'Key' }).selectOption('6');
  await box.fill('dark trap at 150 BPM');
  await fill.click();
  await expect(panel(page).getByRole('combobox', { name: 'Length' })).toHaveValue('300');
  await expect(panel(page).getByRole('combobox', { name: 'Key' })).toHaveValue('6');
  await expect(panel(page).getByRole('spinbutton', { name: 'Tempo' })).toHaveValue('150');
  await box.fill('dark trap');
  await fill.click();
  await expect(panel(page).getByRole('spinbutton', { name: 'Tempo' })).not.toHaveValue('150');
});

test('on a phone everything fits', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await returning(page);
  await page.goto('/');
  await expect(page.locator('main')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('combobox')).toBeFocused();
  await page.keyboard.type('beat generator');
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  expect(await panel(page).evaluate((d) => [...d.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > 391).map((e) => e.className || e.tagName))).toEqual([]);
  await page.screenshot({ path: info.outputPath('phone.png') });
});

test('another chord progression leaves the drums, and a kind of a style brings its own instruments', async ({ page }, info) => {
  await start(page);
  await panel(page).getByRole('combobox', { name: 'Style' }).selectOption('neosoul');
  await panel(page).getByRole('combobox', { name: 'Kind' }).selectOption('neosoul-guitar');
  await panel(page).getByRole('slider', { name: 'Room for a voice' }).fill('80');
  await panel(page).getByRole('button', { name: 'Generate new song' }).click();
  const chords = panel(page).getByRole('button', { name: 'New take of the chord progression' });
  await expect(chords).toBeEnabled();
  await expect.poll(async () => (await song(page))?.recipe?.settings.palette).toBe('neosoul-guitar');
  const before = await song(page), names = (s: any) => JSON.stringify(s.sections.map((x: any) => x.chords.map((c: any) => `${c.root}${c.quality}`)));
  expect(before.recipe.settings.space).toBe(0.8);
  expect(before.tracks.find((t: any) => t.id === 'gen-chords').patch.set).toMatch(/^guitar-/);
  await chords.click();
  await expect(page.getByText('Chords written anew')).toBeVisible();
  await expect.poll(async () => names(await song(page))).not.toBe(names(before));
  const after = await song(page);
  expect(after.patterns).toEqual(before.patterns); expect(after.blocks).toEqual(before.blocks); expect(after.strips).toEqual(before.strips);
  await page.screenshot({ path: info.outputPath('kinds.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await panel(page).evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath('kinds-phone.png') });
});

test('the kind that one part was given stays with it after a reload', async ({ page }) => {
  await start(page);
  await panel(page).getByRole('combobox', { name: 'Kind' }).selectOption('trap-piano');
  await panel(page).getByRole('button', { name: 'Generate new song' }).click();
  const chords = panel(page).getByRole('button', { name: 'New take of Chords', exact: true }), part = async () => { const s = await song(page); return { seed: s.recipe.parts.find((x: any) => x.role === 'chords').seed as number, set: s.tracks.find((t: any) => t.id === 'gen-chords').patch.set as string }; };
  await expect(chords).toBeEnabled();
  await panel(page).getByRole('combobox', { name: 'Kind' }).selectOption('trap-guitar');
  await chords.click();
  await expect.poll(async () => (await part()).set).toMatch(/^guitar-/);
  const before = await part();
  await page.reload();
  await page.getByRole('tab', { name: 'Generator' }).click();
  await chords.click();
  await expect.poll(async () => (await part()).seed).not.toBe(before.seed);
  expect((await part()).set).toBe(before.set);
});
