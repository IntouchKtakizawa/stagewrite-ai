// Finding things, and the mixer: what a beginner looks for is there, and nothing else happens on the way.
import { expect, test, type Page } from '@playwright/test';
import { addTrack, emptyProject, newTrack, startBand, type Project } from '../../src/state/project';
import { seedJournal, storedSong } from './song';
import { axe, openStudio, type Ui } from './studio';
import { bring, file, loud, mixdown, sine, wav } from './work';

const base = (id: string): Project => {
  const p = addTrack(addTrack(startBand(emptyProject()), { ...newTrack('piano', 'Keys'), id: 'keys' }), { ...newTrack('piano', 'Empty'), id: 'empty' });
  return { ...p, id, name: id, sections: p.sections.map((s, i) => (i ? s : { ...s, bars: 2, repeat: 1, notes: { keys: [{ id: 'a', pitch: 60, start: 0, dur: 1900, vel: 100 }, { id: 'b', pitch: 67, start: 1920, dur: 1900, vel: 100 }] } })) };
};
async function open(page: Page, project: Project, ui: Ui = {}) {
  await page.addInitScript(([p, id]) => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    if (sessionStorage.getItem('song')) return;
    sessionStorage.setItem('song', '1'); localStorage.setItem('stagewrite3:journal', p); localStorage.setItem('stagewrite3:current', id);
  }, [seedJournal(project), project.id] as const);
  await openStudio(page, { mode: 'studio', editor: 'chords', inspectorOpen: true, level: 'simple', ...ui });
}
const song = (page: Page) => storedSong<Project>(page);
const pick = (page: Page, name: string) => page.locator(`.arr-head[aria-label="${name}"] .arr-head-name`).click();
const find = async (page: Page, words: string) => { await page.keyboard.press('ControlOrMeta+k'); await page.getByRole('combobox', { name: /command/i }).fill(words); };
const first = (page: Page) => page.getByRole('listbox').getByRole('option').first();
const level = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('sw3:workspace')!) as { level: string }).level);
const to = (page: Page, name: string) => page.locator('.topbar').getByRole('group', { name: 'How much is shown' }).getByRole('button', { name, exact: true }).click();
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).first();

test('"save" leads to the versions and freezes nothing', async ({ page }) => {
  await open(page, base('save'));
  await pick(page, 'Keys');
  await find(page, 'save');
  await expect(first(page)).toContainText('songs save by themselves');
  await expect(page.getByRole('option', { name: /reeze/ })).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await level(page)).toBe('simple');
  expect((await song(page)).freezes).toEqual({});
});

test('a command that cannot do its work changes no level', async ({ page }) => {
  await open(page, base('cannot'));
  await pick(page, 'Empty');
  await find(page, 'freeze');
  await expect(first(page)).toContainText('Freeze track: Empty');
  await page.keyboard.press('Enter');
  await expect(page.locator('.toast')).toContainText('nothing to freeze');
  expect(await level(page)).toBe('simple');
  // At the start of the song the tempo is the number in the bar at the top.
  await find(page, 'change tempo');
  await expect(first(page)).toContainText('Change tempo at the playhead');
  await page.keyboard.press('Enter');
  await expect(page.locator('.transport').getByRole('spinbutton', { name: 'Tempo' })).toBeFocused();
  expect(await level(page)).toBe('simple');
});

test('"tempo" goes to the number, ready to type', async ({ page }) => {
  await open(page, base('tempo'));
  await find(page, 'tempo');
  await page.keyboard.press('Enter');
  await expect(page.locator('.transport').getByRole('spinbutton', { name: 'Tempo' })).toBeFocused();
  await page.waitForTimeout(200);
  await page.keyboard.type('97');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await song(page)).bpm).toBe(97);
  expect(await level(page)).toBe('simple');
});

test('the first hit is what was meant', async ({ page }) => {
  await open(page, base('hits'), { level: 'studio' });
  await pick(page, 'Keys');
  for (const [words, says] of [['microphone', 'Recording input'], ['eq', 'Add an effect'], ['delete track', 'Delete track: Keys'], ['cut', 'Trim'], ['dark mode', 'heme'], ['record vocal', 'Record']]) {
    await find(page, words);
    await expect(first(page), words).toContainText(says);
    await page.keyboard.press('Escape');
  }
  // It needs a recording, so it is last here, but it is found.
  await find(page, 'normalize');
  await expect(page.getByRole('option', { name: /Normalise/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await find(page, 'delete');
  await expect(first(page)).not.toContainText('Delete section');
});

test('the chosen strip stays clear of Master when a panel takes room', async ({ page }) => {
  await open(page, base('clear'), { level: 'studio', editor: 'mixer', inspectorOpen: false });
  const strip = page.locator('.strip[data-channel="empty"]');
  await strip.locator('.strip-name').click();
  await page.keyboard.press('ControlOrMeta+k'); await page.getByRole('combobox', { name: /command/i }).fill('add an effect'); await page.keyboard.press('Enter');
  await page.locator('.pane-browser').getByRole('button', { name: 'Add Compressor to Empty' }).click();
  await expect(page.locator('.fx-panel')).toBeVisible();
  await expect.poll(async () => { const a = (await strip.boundingBox())!, m = (await page.locator('.strip.master').boundingBox())!; return a.x + a.width - m.x; }).toBeLessThanOrEqual(1);
});

test('a track can be renamed from the search', async ({ page }) => {
  await open(page, base('rename'));
  await pick(page, 'Keys');
  await find(page, 'rename track');
  await expect(first(page)).toContainText('Rename track: Keys');
  await page.keyboard.press('Enter');
  const field = page.getByRole('textbox', { name: 'Track name' });
  await expect(field).toBeFocused();
  await field.fill('Piano'); await page.keyboard.press('Enter');
  await expect.poll(async () => (await song(page)).tracks.map((t) => t.name)).toContain('Piano');
});

test('"reverb" on a piano in Simple offers a reverb, keeps the word, and can be undone', async ({ page }) => {
  await open(page, base('reverb'));
  await pick(page, 'Keys');
  await find(page, 'reverb');
  await expect(first(page)).toContainText('Ready-made sounds');
  await page.keyboard.press('Enter');
  const pane = page.locator('.pane-browser'), sounds = pane.getByRole('region', { name: 'Channel chains' }).locator('.fx-item');
  await expect(pane.getByRole('searchbox', { name: 'Search effects' })).toHaveValue('reverb');
  await expect(sounds.first()).toContainText('Small Room');
  await expect(sounds.filter({ hasText: 'Spoken Voice' })).toHaveCount(0);
  await expect(pane.getByRole('button', { name: /^Reverb and \d+ more effects are in Studio/ })).toBeVisible();
  expect(await level(page)).toBe('simple');
  const dry = await mixdown(page);
  await sounds.first().click();
  await expect.poll(async () => (await song(page)).strips.keys?.inserts.map((i) => i.type)).toEqual(['eq8', 'reverb']);
  expect(loud(await mixdown(page))).toBeGreaterThan(loud(dry) * 0.5);
  await page.locator('.toast', { hasText: 'Small Room' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await song(page)).strips.keys?.inserts.length ?? 0).toBe(0);
  // A drum channel is offered sounds for drums first.
  await pick(page, 'Drums');
  await expect(sounds.first()).toContainText('Drum Room');
  await pane.getByRole('button', { name: /more effects are in Studio/ }).click();
  expect(await level(page)).toBe('studio');
  await expect(pane.getByRole('button', { name: 'Add Reverb to Drums' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('the finish is there at every level, and Master names it', async ({ page }) => {
  await open(page, base('finish'));
  await find(page, 'finish');
  await page.keyboard.press('Enter');
  const field = page.locator('.pane-inspector').getByRole('combobox', { name: 'Finish of the song' });
  await expect(field).toBeFocused();
  await field.selectOption({ label: 'Balanced Master' });
  await to(page, 'Studio');
  await expect(field).toHaveValue('balanced');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Mixer' }).click();
  await page.getByRole('button', { name: 'Finish of the song: Balanced Master' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Nothing added' }).click();
  await expect.poll(async () => (await song(page)).strips.master?.inserts.length ?? 0).toBe(0);
  await expect(field).toHaveValue('none');
  await undo(page).click();
  await expect(page.getByRole('button', { name: 'Finish of the song: Balanced Master' })).toBeVisible();
});

const bus = { id: 'room', name: 'Room', colour: 2, volume: 1, pan: 0, mute: false, solo: false };
for (const [what, change, says, button] of [
  ['a bus on solo', { buses: [{ ...bus, solo: true }] }, 'Only what goes through the bus Room is heard', 'Turn solo off'],
  ['a muted bus', { buses: [{ ...bus, mute: true }], strips: Object.fromEntries(['keys', 'chords', 'bass'].map((id) => [id, { inserts: [], sends: [], output: 'room' }])) }, 'What goes through the bus Room is not heard', 'Unmute it'],
  ['a master at zero', { master: { style: 'clean', volume: 0 } }, 'nothing is heard', 'Turn it up'],
] as const) test(`Simple says why it is silent: ${what}`, async ({ page }) => {
  await open(page, { ...base('silent'), ...(change as Partial<Project>) });
  const line = page.locator('.hidden-line');
  await expect(line).toContainText(says);
  await expect(line).not.toContainText('You hear all of it');
  const before = loud(await mixdown(page));
  await line.getByRole('button', { name: button }).click();
  await expect(line.getByText(says)).toHaveCount(0);
  expect(loud(await mixdown(page))).toBeGreaterThan(before * 1.02);
  // One step back brings it back, and Studio, which shows the mixer, needs no line.
  await undo(page).click();
  await expect(line).toContainText(says);
  await expect(undo(page)).toBeDisabled();
  await to(page, 'Studio');
  await expect(line).toHaveCount(0);
});

test('what a level hides is said when the level is lowered', async ({ page }) => {
  await open(page, { ...base('lower'), strips: { keys: { inserts: [{ id: 'i1', type: 'chorus', on: true, params: {} }], sends: [], output: 'master' } } }, { level: 'studio' });
  await expect(page.locator('.hidden-line', { hasText: 'also uses' })).toHaveCount(0);
  await to(page, 'Simple');
  await expect(page.locator('.hidden-line')).toContainText('This song also uses effects');
  await pick(page, 'Keys');
  await expect(page.locator('.pane-inspector')).toContainText('Keys has effects of its own. A ready-made sound takes their place.');
  // Each button of the switch says what its own level is.
  const titles = await page.locator('.topbar').getByRole('group', { name: 'How much is shown' }).getByRole('button').evaluateAll((l) => l.map((b) => b.title));
  expect(new Set(titles).size).toBe(3); expect(titles.every(Boolean)).toBe(true);
});

test('the message about a level goes when the level does', async ({ page }) => {
  await open(page, base('toast'));
  await find(page, 'mixer'); await page.keyboard.press('Enter');
  await expect(page.locator('.toast', { hasText: 'belongs to' })).toBeVisible();
  await to(page, 'Simple');
  await expect(page.locator('.toast', { hasText: 'belongs to' })).toHaveCount(0, { timeout: 1000 });
});

test('the menu of a recording marks what belongs to Studio', async ({ page }) => {
  await open(page, base('clip'));
  await bring(page, file('Take.wav', wav(1, (t) => 0.4 * sine(220, t))));
  await page.locator('.arr-clip').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'More', exact: true }).click();
  for (const name of [/^Open in sampler/, /^Chop sample/]) await expect(page.getByRole('menuitem', { name })).toContainText('Studio');
});

test('snap can be turned back on in Simple', async ({ page }) => {
  await open(page, base('snap'));
  await expect(page.locator('.arr-snap')).toHaveCount(0);
  await find(page, 'snap'); await page.keyboard.press('Enter');
  await expect(page.locator('.arr-snap')).toHaveText('Off');
  await find(page, 'snap'); await page.keyboard.press('Enter');
  await expect(page.locator('.arr-snap')).toHaveCount(0);
  expect(await level(page)).toBe('simple');
});

test('bass and drums can be panned on their strips, and a send can bring its own reverb', async ({ page }) => {
  await open(page, base('strips'), { level: 'studio', editor: 'mixer' });
  const strip = (id: string) => page.locator(`.strip[data-channel="${id}"]`);
  for (const [id, name] of [['bass', 'Bass'], ['drums', 'Drums'], ['chords', 'Chords']]) {
    const knob = strip(id).getByRole('slider', { name: `${name} pan` });
    await knob.focus(); for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await song(page)).playback.pan?.[id as 'bass'] ?? 0, id).toBeGreaterThan(0);
  }
  if (!(await strip('keys').locator('.rack').count())) await page.locator('.mix-bar').getByRole('button', { name: 'Wide' }).click();
  await expect(strip('keys').locator('.strip-input')).toHaveCount(0);
  await strip('keys').getByRole('button', { name: 'Add an effect to Keys' }).click();
  await expect(page.locator('.fx-picker').getByRole('region').first().locator('.fx-item strong')).toHaveText(['Three-band EQ', 'Compressor', 'Reverb', 'Stereo delay', 'Limiter']);
  await page.keyboard.press('Escape');
  await strip('keys').getByRole('button', { name: 'Add a send to Keys' }).click();
  await page.getByRole('menuitem', { name: 'New reverb' }).click();
  await expect.poll(async () => { const s = await song(page), b = s.buses[0]; return [b?.name, s.strips[b?.id]?.inserts.map((i) => [i.type, i.params.mix]), s.strips.keys?.sends.length]; }).toEqual(['Reverb', [['reverb', 100]], 1]);
  await undo(page).click();
  await expect.poll(async () => (await song(page)).buses.length).toBe(0);
});
