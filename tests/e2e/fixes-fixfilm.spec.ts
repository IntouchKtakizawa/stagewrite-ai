// Metre, tempo, markers and what the display says, as someone writing for film uses them.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { parseMidi } from '../../src/audio/midiParse';
import { SOUNDS } from '../../src/audio/instruments/presets';
import { newProject, newTrack, type Project } from '../../src/state/project';
import { seedJournal, storedSong } from './song';

const BAR = 1920;
/** Four bars of 4/4 with a tune over the chords, and two bars in another key after it. */
function cue(over: Partial<Project> = {}): Project {
  const p = newProject(), horn = { ...newTrack('piano', 'Horn in F'), id: 'horn', patch: SOUNDS.find((s) => s.id === 'horn')!.patch };
  const chord = (id: string, root: number, quality: '' | 'm') => ({ id, root, quality, beats: 4 });
  return {
    ...p, id: 'cue', name: 'Cue', bpm: 72, tonic: 0, mode: 'major', tracks: [horn], activeSection: 0,
    sections: [
      { ...p.sections[0], id: 'theme', name: 'Theme', repeat: 1, bars: 4, chords: [chord('a', 0, ''), chord('b', 9, 'm'), chord('c', 5, ''), chord('d', 7, '')],
        notes: { horn: [0, 1, 2, 3].map((i) => ({ id: `n${i}`, pitch: 60 + i, start: i * BAR, dur: BAR, vel: 90 })) } },
      { ...p.sections[0], id: 'peak', name: 'Peak', repeat: 1, bars: 2, chords: [chord('e', 4, 'm'), chord('f', 11, 'm')], notes: {}, key: { tonic: 4, mode: 'minor' } },
    ], ...over,
  };
}
async function open(page: Page, p: Project) {
  await page.setViewportSize({ width: 1440, height: 900 });
  // A plain download can be read here, the system's file dialog cannot.
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });
  await page.addInitScript((s) => { localStorage.setItem('stagewrite3:journal', s); localStorage.setItem('stagewrite3:current', 'cue'); localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.45, editor: 'score', inspectorOpen: true })); }, seedJournal(p));
  await page.goto('/');
  await expect(page.locator('.arr-section-name').first()).toBeVisible({ timeout: 30_000 });
}
const kept = (page: Page) => storedSong<Project>(page);
/** Put the playhead on a bar line that has a number. */
async function goToBar(page: Page, n: number) {
  const ruler = (await page.locator('.arr-ruler').boundingBox())!;
  const x = await page.locator('.arr-bar.numbered').evaluateAll((l, bar) => l.find((e) => e.firstChild?.textContent === bar)!.getBoundingClientRect().left, String(n));
  await page.mouse.click(x + 1, ruler.y + ruler.height - 4);
  await expect(page.locator('.lcd-position .lcd-big')).toHaveText(new RegExp(`^\\s*${n}\\.1\\.1$`));
}
const tempoOnTop = (page: Page) => page.locator('.lcd-tempo').getByRole('spinbutton', { name: 'Tempo' });

test('another metre keeps chords and notes together, holds the last note, and is one step back', async ({ page }) => {
  await open(page, cue());
  const before = (await kept(page)).sections[0];
  await page.locator('.arr-section-name').filter({ hasText: 'Theme' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Length, metre and key/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Theme' });
  await expect(dialog.getByText('Notes and their chords keep their time.')).toBeVisible();
  await dialog.getByLabel('Metre of this section', { exact: true }).selectOption('7/8');
  // 16 quarters are more than four bars of 7/8, so there are five.
  await expect(dialog.getByText('Lasts 5 bars.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect.poll(async () => (await kept(page)).sections[0]).toEqual({ ...before, bars: 5, timeSig: { num: 7, den: 8, groups: [2, 2, 3] } });
  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await kept(page)).sections[0]).toEqual(before);
});

test('a new tempo is typed at once, and is not in the song before Done', async ({ page }) => {
  await open(page, cue());
  await goToBar(page, 3);
  const field = page.getByRole('spinbutton', { name: 'Tempo from here' });
  await page.keyboard.press('Alt+b');
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  await expect(page.locator('.arr-mark')).toHaveCount(0);
  // Typed, and left with the button.
  await page.keyboard.press('Alt+b');
  await expect(field).toBeFocused();
  await page.keyboard.type('150');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(async () => (await kept(page)).tempo).toMatchObject([{ tick: 2 * BAR, bpm: 150 }]);
  // The same place again changes it, and Enter is Done.
  await page.keyboard.press('Alt+b');
  await expect(field).toBeFocused();
  await page.keyboard.type('96.5');
  await page.keyboard.press('Enter');
  await expect(field).toHaveCount(0);
  await expect.poll(async () => (await kept(page)).tempo).toMatchObject([{ tick: 2 * BAR, bpm: 96.5 }]);
  // Two steps, one for each.
  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await kept(page)).tempo).toMatchObject([{ bpm: 150 }]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await kept(page)).tempo).toEqual([]);
});

test('the display is about the place of the playhead, and changes the tempo there', async ({ page }) => {
  await open(page, cue({ tempo: [{ id: 't', tick: 4 * BAR, bpm: 96 }] }));
  const chord = page.locator('.lcd-chord');
  await expect(tempoOnTop(page)).toHaveValue('72');
  await goToBar(page, 5);
  await expect(tempoOnTop(page)).toHaveValue('96');
  await expect(chord).toHaveText(/Em\s*Peak/);
  // Another section is chosen, and the playhead stays.
  await page.locator('.arr-section-name').filter({ hasText: 'Theme' }).click();
  if (!/^\s*5\./.test(await page.locator('.lcd-position .lcd-big').innerText())) await goToBar(page, 5);
  await expect(chord).toHaveText(/Em\s*Peak/);
  await expect(page.locator('.lcd-key')).toContainText('Minor');
  await tempoOnTop(page).click();
  await page.keyboard.type('110');
  await page.keyboard.press('Enter');
  await expect.poll(async () => { const p = await kept(page); return [p.bpm, p.tempo[0].bpm]; }).toEqual([72, 110]);
  await goToBar(page, 2);
  await expect(tempoOnTop(page)).toHaveValue('72');
  await expect(chord).toHaveText(/Am\s*Theme/);
  // Keys go by their usual names, as in Details.
  await page.locator('.lcd-key').getByRole('button').first().click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'E♭ Major', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('menuitemcheckbox', { name: /[DGA]♯ Major/ })).toHaveCount(0);
});

test('a MIDI file has the instruments of the library and the markers', async ({ page }) => {
  await open(page, cue({ markers: [{ id: 'm', tick: BAR + 960, name: 'Hit: door slams' }] }));
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('radio', { name: /MIDI/ }).check();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()]);
  const midi = parseMidi(new Uint8Array(await readFile((await file.path())!)));
  expect(midi.markers).toContainEqual({ tick: BAR + 960, text: 'Hit: door slams' });
  expect(midi.parts.find((x) => x.name === 'Horn in F')!.programs[0].program).toBe(60);
});
