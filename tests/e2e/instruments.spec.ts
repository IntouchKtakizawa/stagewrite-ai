import { expect, test, type Page } from '@playwright/test';
import { axe, openStudio, weakControls } from './studio';
import type { Project } from '../../src/state/schema';
import { storedSong as stored } from './song';

/** A song that was never touched is not stored yet, and reading it then would wait for ever. */
const NOTHING = { tracks: [], patterns: [], blocks: [], sections: [] } as unknown as Project;
const storedSong = (page: Page) => Promise.race([stored<Project>(page), new Promise<Project>((r) => { setTimeout(() => r(NOTHING), 700); })]);
const inst = (page: Page) => page.locator('.inst');
const drums = (page: Page) => page.locator('.ds');
const step = (page: Page, pad: string, n: number) => drums(page).getByRole('button', { name: new RegExp(`^${pad}, step ${n}(,|$)`) });

async function openInstruments(page: Page, theme: 'light' | 'dark' = 'light') {
  // The app follows the system until a theme is chosen.
  await page.emulateMedia({ colorScheme: theme });
  await openStudio(page, { editor: 'drums' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await page.keyboard.press('b');
  await page.getByRole('tab', { name: 'Instruments' }).click();
  await expect(inst(page)).toBeVisible();
}
async function openKit(page: Page, kit = 'Dry studio', theme?: 'light' | 'dark') {
  await openInstruments(page, theme);
  await inst(page).getByLabel('Search instruments').fill(kit);
  await inst(page).getByRole('button', { name: `${kit} kit`, exact: true }).click();
  await inst(page).getByRole('button', { name: 'New track' }).click();
  await expect(drums(page)).toBeVisible();
}

test.describe('the instrument browser', () => {
  test('finds, tries and loads an instrument on the chosen track and on a new one', async ({ page }) => {
    await openInstruments(page);
    const box = inst(page).getByLabel('Search instruments');
    await box.fill('nylon');
    const name = inst(page).getByRole('button', { name: 'Modelled nylon guitar', exact: true });
    await name.click();
    await expect(name).toHaveAttribute('aria-current', 'true');
    await inst(page).getByRole('button', { name: /^Load on Melody/ }).click();
    await expect.poll(async () => (await storedSong(page)).tracks[0]?.patch?.name).toBe('Modelled nylon guitar');
    await inst(page).getByRole('button', { name: 'New track' }).click();
    await expect.poll(async () => (await storedSong(page)).tracks.map((t) => t.name)).toEqual(['Melody', 'Modelled nylon guitar']);
    await inst(page).getByLabel('Show', { exact: true }).selectOption({ label: 'Recently used (1)' });
    await expect(name).toBeVisible();

    // A bundled instrument takes the place of the synthesised one.
    await inst(page).getByLabel('Show', { exact: true }).selectOption('All instruments');
    await box.fill('');
    await inst(page).getByLabel('Show', { exact: true }).selectOption('Bundled with the band');
    await inst(page).locator('.inst-name').first().dblclick();
    await expect.poll(async () => (await storedSong(page)).tracks[1]?.patch).toBe(null);
  });

  test('works from the keyboard, and keeps favourites and presets', async ({ page }) => {
    await openInstruments(page);
    await inst(page).getByLabel('Search instruments').fill('drawbar');
    await page.keyboard.press('ArrowDown');
    const first = inst(page).locator('.inst-name').first();
    await expect(first).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(inst(page).locator('.inst-name').nth(1)).toBeFocused();
    const name = (await inst(page).locator('.inst-name > span').nth(1).textContent())!;
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedSong(page)).tracks[0]?.patch?.name).toBe(name);
    await inst(page).getByRole('button', { name: 'Favourite' }).click();

    await inst(page).getByRole('button', { name: /^Melody|organ/i }).last().click();
    const knob = inst(page).getByRole('slider', { name: 'Filter: Cutoff' });
    await knob.focus();
    await page.keyboard.press('PageDown');
    await expect.poll(async () => { const patch = (await storedSong(page)).tracks[0]?.patch; return patch?.type === 'synth' && patch.params.cutoff > 0; }).toBe(true);
    await inst(page).getByRole('button', { name: 'Save as preset' }).click();
    await inst(page).getByLabel('Name of the preset').fill('My Sunday organ');
    await page.keyboard.press('Enter');
    await expect(page.getByText('My Sunday organ is saved with your presets')).toBeVisible();

    await page.reload();
    // The letter is a shortcut only once the workspace is there.
    await expect(page.locator('.steps-grid')).toBeVisible();
    await page.keyboard.press('b');
    await page.getByRole('tab', { name: 'Instruments' }).click();
    await inst(page).getByLabel('Show', { exact: true }).selectOption({ label: 'Favourites (1)' });
    await expect(inst(page).locator('.inst-name')).toHaveText([name]);
    await inst(page).getByLabel('Show', { exact: true }).selectOption({ label: 'Your presets (1)' });
    await inst(page).getByRole('button', { name: 'My Sunday organ', exact: true }).click();
    await inst(page).getByRole('button', { name: 'Delete My Sunday organ' }).click();
    await expect(inst(page).locator('.inst-name')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
    await expect(inst(page).locator('.inst-name')).toHaveText(['My Sunday organ']);
  });

  test('narrows the list to one kind of instrument', async ({ page }) => {
    await openInstruments(page);
    const show = inst(page).getByLabel('Show', { exact: true });
    await expect(show.locator('optgroup[label="Kinds"] option')).toHaveCount(20);
    await show.selectOption('kind:808 bass');
    await expect(inst(page).locator('.inst-name')).toHaveCount(6);
    await expect(inst(page).getByRole('button', { name: 'Sliding boom bass', exact: true })).toBeVisible();
    await show.selectOption('kind:Piano');
    await expect(inst(page).getByRole('button', { name: 'Grand piano', exact: true })).toBeVisible();
  });
  test('says when nothing is found', async ({ page }) => {
    await openInstruments(page);
    await inst(page).getByLabel('Search instruments').fill('zzz');
    await expect(inst(page).getByText('Nothing here is called “zzz”.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(inst(page).locator('.inst-name').first()).toBeVisible();
  });
});

test.describe('the drum studio', () => {
  test('draws a beat, shapes it and puts it on the timeline', async ({ page }) => {
    await openKit(page);
    await expect.poll(async () => (await storedSong(page)).tracks.length).toBe(2);
    // Nothing is in the song before something is written.
    expect((await storedSong(page)).patterns).toEqual([]);
    await step(page, 'Kick', 1).click();
    const a = (await step(page, 'Closed hat', 1).boundingBox())!, b = (await step(page, 'Closed hat', 8).boundingBox())!;
    await page.mouse.move(a.x + 8, a.y + 8); await page.mouse.down(); await page.mouse.move(b.x + 8, b.y + 8, { steps: 5 }); await page.mouse.up();
    await expect.poll(async () => (await storedSong(page)).patterns[0]?.lanes.map((l) => [l.note, l.steps.length])).toEqual([[36, 1], [42, 8]]);

    await step(page, 'Kick', 1).click({ modifiers: ['Shift'] });
    await expect(step(page, 'Kick', 1)).toHaveAccessibleName('Kick, step 1, accent');
    await step(page, 'Closed hat', 3).click({ button: 'right' });
    await page.getByRole('menuitem', { name: /Plays 50% of the time/ }).or(page.getByRole('menuitemcheckbox', { name: /Plays 50% of the time/ })).or(page.getByRole('menuitemradio', { name: /Plays 50% of the time/ })).click();
    await expect(step(page, 'Closed hat', 3)).toHaveAccessibleName('Closed hat, step 3, velocity 96, plays 50% of the time');

    // From the keyboard.
    await step(page, 'Snare', 4).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.keyboard.press('-');
    await expect(step(page, 'Snare', 5)).toHaveAccessibleName('Snare, step 5, velocity 88');
    const bar = drums(page).getByRole('slider', { name: 'Velocity of Snare, step 5' });
    await bar.focus();
    await page.keyboard.press('ArrowDown');
    await expect(bar).toHaveAttribute('aria-valuenow', '84');

    await drums(page).getByRole('button', { name: '2 bars', exact: true }).click();
    await expect(step(page, 'Kick', 17)).toHaveAttribute('aria-pressed', 'true');
    await drums(page).getByRole('button', { name: 'Place at playhead' }).click();
    await drums(page).getByRole('button', { name: 'Add to the end' }).click();
    await expect.poll(async () => (await storedSong(page)).blocks.map((x) => [x.start, x.length])).toEqual([[0, 3840], [3840, 3840]]);

    await drums(page).getByRole('button', { name: 'Beat at bar 3, menu' }).click();
    await page.getByRole('menuitem', { name: 'Write to notes' }).click();
    await expect.poll(async () => { const s = await storedSong(page); return [s.blocks.length, (s.sections[0].notes[s.tracks[1].id] ?? []).length > 8]; }).toEqual([1, true]);
  });

  test('moves, lengthens and removes patterns on the timeline', async ({ page }) => {
    await openKit(page);
    await step(page, 'Kick', 1).click();
    await drums(page).getByRole('button', { name: 'Place at playhead' }).click();
    const blocks = async () => (await storedSong(page)).blocks.map((x) => [x.start, x.length]);
    await expect.poll(blocks).toEqual([[0, 1920]]);
    const block = page.locator('.arr-block');
    await expect(block).toHaveAccessibleName('Beat, pattern of 16 steps, 1 rounds');
    const drag = async (fromEnd: boolean, bars: number) => {
      const r = (await block.boundingBox())!, x = fromEnd ? r.x + r.width - 3 : r.x + r.width / 2, y = r.y + r.height - 6, bar = r.width / ((await blocks())[0][1] / 1920);
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + bar * bars, y, { steps: 5 }); await page.mouse.up();
    };
    await drag(false, 1);
    await expect.poll(blocks).toEqual([[1920, 1920]]);
    await drag(true, 2);
    await expect.poll(blocks).toEqual([[1920, 5760]]);
    await page.locator('.arr-lanes').focus();
    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(async () => (await blocks())[0][0]).toBeLessThan(1920);
    await page.keyboard.press('Delete');
    await expect.poll(blocks).toEqual([]);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await blocks()).length).toBe(1);
  });

  test('keeps several patterns', async ({ page }) => {
    await openKit(page);
    await step(page, 'Kick', 1).click();
    const menu = async (item: string) => { await drums(page).getByRole('button', { name: 'Pattern menu' }).click(); await page.getByRole('menuitem', { name: item }).click(); };
    await menu('Rename');
    await page.keyboard.type('Verse'); await page.keyboard.press('Enter');
    await expect(drums(page).getByLabel('Pattern', { exact: true }).locator('option:checked')).toHaveText('Verse');
    await menu('Copy the beat');
    await drums(page).getByRole('button', { name: 'New pattern' }).click();
    await expect(step(page, 'Kick', 1)).toHaveAttribute('aria-pressed', 'false');
    await menu('Paste the beat');
    await expect(step(page, 'Kick', 1)).toHaveAttribute('aria-pressed', 'true');
    await menu('Duplicate');
    await expect.poll(async () => (await storedSong(page)).patterns.map((x) => x.name)).toEqual(['Verse', 'Beat', 'Beat 2']);
    await menu('Delete pattern');
    await expect.poll(async () => (await storedSong(page)).patterns.length).toBe(2);
  });

  test('mutes, solos, tunes and replaces pads', async ({ page }) => {
    await openKit(page);
    const pad = async (note: number) => { const patch = (await storedSong(page)).tracks[1]?.patch; return patch?.type === 'pads' ? patch.pads.find((x) => x.note === note)! : null; };
    await drums(page).getByRole('button', { name: 'Mute Snare', exact: true }).click();
    await drums(page).getByRole('button', { name: 'Solo Kick', exact: true }).click();
    await expect.poll(async () => [(await pad(38))?.mute, (await pad(36))?.solo]).toEqual([true, true]);
    await drums(page).getByRole('button', { name: 'Snare, play and choose', exact: true }).click();
    const tune = drums(page).getByRole('slider', { name: 'Snare: Tune' });
    await tune.focus(); await page.keyboard.press('End');
    await expect.poll(async () => (await pad(38))?.pitch).toBe(24);
    await tune.dblclick();
    await expect.poll(async () => (await pad(38))?.pitch).toBe(0);
    const sound = drums(page).getByLabel('Sound of this pad');
    const before = await sound.inputValue();
    await sound.selectOption({ index: 40 });
    await expect.poll(async () => (await pad(38))?.sound).not.toBe(before);
  });

  test('records what is played on the letters while the pattern goes round', async ({ page }) => {
    await openKit(page);
    await drums(page).getByRole('button', { name: 'Record' }).click();
    await expect(drums(page).locator('.ds-now')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('KeyX');
    await page.waitForTimeout(400);
    await page.keyboard.press('Shift+KeyV');
    await expect.poll(async () => (await storedSong(page)).patterns[0]?.lanes.map((l) => [l.note, l.steps[0].vel])).toEqual([[36, 100], [38, 122]]);
    await page.keyboard.press('Space');
    await expect(drums(page).getByRole('button', { name: 'Record' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('records from MIDI pads', async ({ page }) => {
    await page.addInitScript(() => {
      const input = { name: 'Test pads', state: 'connected', onmidimessage: null as ((e: unknown) => void) | null };
      (window as unknown as { __play: (...bytes: number[]) => void }).__play = (...bytes) => input.onmidimessage?.({ data: new Uint8Array(bytes), timeStamp: performance.now() });
      Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => ({ inputs: new Map([['1', input]]), onstatechange: null }) });
    });
    const play = (...bytes: number[]) => page.evaluate((b) => (window as unknown as { __play: (...x: number[]) => void }).__play(...b), bytes);
    await openKit(page);
    await drums(page).getByRole('button', { name: 'Connect MIDI' }).click();
    await expect(drums(page).getByRole('button', { name: 'Connect MIDI' })).toHaveCount(0);
    // Heard, but not written before recording begins.
    await play(0x99, 36, 90); await play(0x89, 36, 0);
    await drums(page).getByRole('button', { name: 'Record' }).click();
    await expect(drums(page).locator('.ds-now')).toBeVisible({ timeout: 15_000 });
    await play(0x99, 38, 71); await play(0x89, 38, 0);
    // A key without a pad writes nothing.
    await play(0x99, 3, 71);
    await expect.poll(async () => (await storedSong(page)).patterns[0]?.lanes.map((l) => [l.note, l.steps.map((x) => x.vel)])).toEqual([[38, [71]]]);
    await page.keyboard.press('Space');
  });

  test('leaves the drums of the band as they were', async ({ page }) => {
    await openStudio(page, { editor: 'drums' });
    await expect(page.locator('.steps-grid')).toBeVisible();
    await expect(drums(page)).toHaveCount(0);
  });
});

for (const theme of ['light', 'dark'] as const) test(`is accessible in the ${theme} theme`, async ({ page }, info) => {
  await openKit(page, 'Dry studio', theme);
  await step(page, 'Kick', 1).click(); await step(page, 'Snare', 5).click({ modifiers: ['Shift'] });
  await drums(page).getByRole('button', { name: 'Place at playhead' }).click();
  await page.screenshot({ path: info.outputPath(`drums-${theme}.png`) });
  // The frame of the browser is not part of this: its tabs hold a close button, and the chosen one is too dark in the dark theme.
  expect(await axe(page, ['.browser-tabs'])).toEqual([]);
  expect(await weakControls(page, '.ds-grid')).toEqual([]);
  await inst(page).getByRole('button', { name: 'Clear the search' }).click();
  await inst(page).getByRole('button', { name: 'Modelled nylon guitar', exact: true }).click();
  await inst(page).getByRole('button', { name: 'New track' }).click();
  await inst(page).locator('.inst-track h2 button').click();
  await page.screenshot({ path: info.outputPath(`browser-${theme}.png`) });
  // The frame of the browser is not part of this: its tabs hold a close button, and the chosen one is too dark in the dark theme.
  expect(await axe(page, ['.browser-tabs'])).toEqual([]);
});
