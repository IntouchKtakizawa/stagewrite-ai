// What the reviewers of the finished app found on the timeline, in recording and in takes, checked in the built app.
import { expect, test, type Page } from '@playwright/test';
import { newClip } from '../../src/state/daw';
import { emptyProject, newTrack, startBand, type Project } from '../../src/state/project';
import { seedJournal, storedSong } from './song';
import { openStudio } from './studio';

test.use({ launchOptions: { args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }, permissions: ['microphone'] });

interface Clip { id: string; name: string; asset: string; trackId: string; start: number; length: number; mute: boolean; takes: string | null; piece?: boolean }
interface Song { clips: Clip[]; sections: { name: string; repeat: number; bars: number }[]; tracks: { id: string; name: string }[] }
const song = (page: Page) => storedSong<Song>(page, { clips: [], sections: [], tracks: [] });
const clips = async (page: Page) => (await song(page)).clips;
const heard = async (page: Page) => (await clips(page)).filter((c) => !c.mute).sort((a, b) => a.start - b.start);
async function record(page: Page, ms: number) {
  const files = async () => new Set((await clips(page)).map((c) => c.asset)).size, before = await files(), button = page.getByRole('button', { name: 'Record audio' });
  await button.click();
  await expect(page.locator('.arr-live')).toBeVisible();
  await page.waitForTimeout(ms);
  await button.click();
  await expect.poll(files).toBe(before + 1);
}

test('singing only the opening again keeps the rest of the first take, and deleting takes them all', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await record(page, 4000);
  const [first] = await clips(page);
  await record(page, 1200);
  const now = await heard(page);
  expect(now).toHaveLength(2);
  expect(now[1].asset).toBe(first.asset);
  expect(now[0].asset).not.toBe(first.asset);
  // The new recording is the one that is chosen.
  await expect(page.locator('.arr-clip.selected')).toHaveCount(1);
  await expect(page.locator('.arr-clip.selected')).toHaveAttribute('data-clip', now[0].id);

  // With a take in focus, the keys of the timeline leave the recording where it is.
  await page.getByRole('button', { name: 'Show 2 takes' }).click();
  await page.locator('.take-clip').first().focus();
  await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Delete');
  expect((await heard(page)).map((c) => c.start)).toEqual(now.map((c) => c.start));

  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace');
  await expect.poll(async () => (await clips(page)).length).toBe(0);
  await page.getByRole('status').filter({ hasText: 'with all of its takes' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await heard(page)).length).toBe(2);
});

test('the recordings of later sections move when an earlier one is repeated or made longer', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await record(page, 900);
  const bar = 1920, starts = async () => (await clips(page)).map((c) => c.start).sort((a, b) => a - b), length = async () => (await song(page)).sections[0].bars * bar;
  await page.locator('.arr-section-name').first().click();
  await page.keyboard.press('Alt+d');
  await expect.poll(async () => (await clips(page)).length).toBe(2);
  const was = await starts(), pass = await length();
  expect(was[1] - was[0]).toBe(pass);
  await page.locator('.arr-section-name').first().click();
  await page.keyboard.press('Alt+r');
  await expect.poll(starts).toEqual([was[0], was[1] + pass]);
  await page.keyboard.press('Alt+Shift+r');
  await expect.poll(starts).toEqual(was);
  // Pulling the edge does the same.
  const pull = (await page.locator('.arr-section-pull').first().boundingBox())!, width = (await page.locator('.arr-section').first().boundingBox())!.width;
  await page.mouse.move(pull.x + pull.width / 2, pull.y + pull.height / 2); await page.mouse.down();
  await page.mouse.move(pull.x + width, pull.y + 8, { steps: 6 }); await page.mouse.up();
  await expect.poll(starts).toEqual([was[0], was[1] + pass]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(starts).toEqual(was);
  // And so does the length in bars.
  await page.locator('.arr-section').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Length, metre and key…' }).click();
  const field = page.getByRole('spinbutton', { name: 'Shortest length in bars' });
  await field.click(); await field.fill(String(pass / bar + 4)); await field.press('Enter');
  await expect.poll(starts).toEqual([was[0], was[1] + 4 * bar]);
});

// ---------- keys and menus ----------
const BAR = 1920;
/** A song with chords and a bass from its sections, notes, and two tracks to record on. */
const band = () => { const p = startBand(emptyProject()); return { ...p, id: 'fix', name: 'Fix', tracks: [{ ...newTrack('piano', 'Voice'), id: 'v', kind: 'audio' as const }, { ...newTrack('piano', 'Guitar'), id: 'g', kind: 'audio' as const }], clips: [0, 2].map((bar) => newClip({ id: `c${bar}`, trackId: 'v', name: `c${bar}`, asset: 'gone', start: bar * BAR, length: 1 })) }; };
async function openBand(page: Page, level = 'studio') {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(([j, l]) => {
    if (sessionStorage.getItem('begun')) return;
    sessionStorage.setItem('begun', '1');
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', level: l, split: 0.6, editor: 'piano' }));
    localStorage.setItem('stagewrite3:journal', j); localStorage.setItem('stagewrite3:current', 'fix');
  }, [seedJournal(band()), level]);
  await page.goto('/');
  await expect(page.locator('.arr-clip').first()).toBeVisible();
}
const whole = (page: Page) => storedSong<Project>(page);
const cellOf = (page: Page, name: string) => page.getByRole('row', { name, exact: true }).locator('[data-section]').first();
const focused = (page: Page) => page.evaluate(() => { const e = document.activeElement!; return e.getAttribute('aria-label') ?? e.textContent ?? ''; });

test('what a section plays has a menu, and an edit that cannot work there says why and changes no notes', async ({ page }) => {
  await openBand(page);
  const before = await whole(page), bass = cellOf(page, 'Bass');
  await bass.click();
  await page.locator('.arr-lanes').focus();
  for (const key of ['ControlOrMeta+d', 'Delete', 'ControlOrMeta+x']) {
    await page.keyboard.press(key);
    await expect(page.getByRole('status').filter({ hasText: 'Bass follows the section. Duplicate the section to copy it.' }).first()).toBeVisible();
  }
  const after = await whole(page);
  expect(after.sections).toEqual(before.sections);
  expect(after.clips).toHaveLength(2);

  await bass.click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Region' });
  await expect(menu.getByRole('menuitem', { name: 'Open the editor' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Duplicate section' }).click();
  await expect.poll(async () => (await whole(page)).sections.length).toBe(before.sections.length + 1);
  const names = (await whole(page)).sections.map((s) => s.name);
  expect(new Set(names).size).toBe(names.length);

  await page.locator('.arr-ruler').click({ button: 'right', position: { x: 60, y: 24 } });
  await page.getByRole('menuitem', { name: 'Add marker here' }).click();
  await expect.poll(async () => (await whole(page)).markers.length).toBe(1);
});

test('dragging what a section plays says why it stays', async ({ page }) => {
  await openBand(page);
  const r = (await cellOf(page, 'Bass').boundingBox())!, why = page.getByRole('status').filter({ hasText: 'Bass follows the section.' });
  const drag = async () => { await page.mouse.move(r.x + 20, r.y + r.height / 2); await page.mouse.down(); await page.mouse.move(r.x + 60, r.y + r.height / 2, { steps: 4 }); };
  // Escape ends the drag, and there is nothing to explain.
  await drag(); await page.keyboard.press('Escape'); await page.mouse.up();
  await page.waitForTimeout(400);
  await expect(why).toHaveCount(0);
  await drag(); await page.mouse.up();
  await expect(why.first()).toBeVisible();
});

test('the heads of all tracks are one stop of Tab, arrows reach every control, and F6 goes from part to part', async ({ page }) => {
  await openBand(page);
  const heads = page.locator('.arr-heads');
  await expect(heads.locator('.arr-head')).toHaveCount(5);
  expect(await heads.locator('button, select, [role=slider], [tabindex]').evaluateAll((a) => a.filter((e) => (e as HTMLElement).tabIndex >= 0).length)).toBe(1);
  // Right through one head, down to the next and back again.
  const voice = heads.locator('.arr-head').filter({ hasText: 'Voice' }), controls = voice.locator('button:visible, select:visible, [role=slider]:visible'), n = await controls.count();
  expect(n).toBeGreaterThan(4);
  await controls.first().focus();
  const seen = new Set([await focused(page)]);
  for (let i = 1; i < n; i++) { await page.keyboard.press('ArrowRight'); seen.add(await focused(page)); }
  expect(seen.size).toBe(n);
  await expect(controls.last()).toBeFocused();
  await controls.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(heads.locator('.arr-head').filter({ hasText: 'Guitar' }).locator('button').first()).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement!.closest('.arr-heads'))).toBe(false);

  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('F6');
  await expect(page.locator('.arr-lanes')).toBeFocused();
  await page.keyboard.press('F6');
  expect(await page.evaluate(() => !!document.activeElement!.closest('.pane-editor'))).toBe(true);
  await page.keyboard.press('Shift+F6');
  await expect(page.locator('.arr-lanes')).toBeFocused();
  // Enter goes on into the editor.
  await cellOf(page, 'Bass').click(); await page.locator('.arr-lanes').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => !!document.activeElement!.closest('.pane-editor'))).toBe(true);
});

test('arrows walk the recordings of the track that is shown as chosen, and Escape lets go', async ({ page }) => {
  await openBand(page, 'simple');
  await page.locator('.arr-clip').first().click();
  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.arr-clip.selected')).toHaveAttribute('data-clip', 'c2');
  const target = await page.locator('.arr-lanes').getAttribute('aria-activedescendant');
  await expect(page.locator(`[id="${target}"]`)).toHaveCount(1);
  await page.locator('.arr-clip').nth(1).click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Region' });
  expect(await menu.getByRole('menuitem').or(menu.getByRole('menuitemcheckbox')).count()).toBeLessThan(18);
  await menu.getByRole('menuitemcheckbox', { name: 'Fade in' }).or(menu.getByRole('menuitem', { name: 'Fade in' })).click();
  await expect.poll(async () => (await whole(page)).clips.map((c) => +c.fadeIn.toFixed(2))).toContain(0.5);
  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.arr-clip.selected')).toHaveCount(0);
  for (const b of await page.locator('.arr-head .ms').all()) { const r = await b.boundingBox(); if (r) expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(24); }
});

test('a first recording and the track it made are one step', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  const names = async () => (await song(page)).tracks.map((t) => t.name);
  await record(page, 2000);
  expect(await names()).toContain('Recording');
  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => { const s = await song(page); return [s.clips.length, s.tracks.some((t) => t.name === 'Recording')]; }).toEqual([0, false]);
});

test('without a microphone the message says so and leads to the input, and who starts by recording is counted in', async ({ page }) => {
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('none', 'NotFoundError')); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Record something' }).click();
  await expect.poll(async () => (await whole(page)).playback.countIn).toBe(true);
  await page.getByRole('button', { name: 'Record audio on Recording' }).click();
  const message = page.locator('.toast').filter({ hasText: 'No microphone was found. Connect one and try again.' });
  await expect(message).toBeVisible();
  await message.getByRole('button', { name: 'Choose input' }).click();
  await expect(page.getByRole('dialog', { name: 'Recording', exact: true })).toBeVisible();
});

test('the takes of a second recording are offered, and the name of a recording stays readable', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer', pane: 'editor' });
  await record(page, 4000); await record(page, 1200);
  await page.locator('.toast').filter({ hasText: 'Both takes are kept.' }).getByRole('button', { name: 'Show takes' }).click();
  await expect(page.locator('.take-clip').first()).toBeVisible();
  const clip = page.locator('.arr-clip.selected'), apart = await clip.evaluate((el) => {
    const range = document.createRange(); range.selectNodeContents(el.querySelector('.arr-clip-name')!);
    return range.getBoundingClientRect().left - Math.max(...[...el.querySelectorAll('b[data-grip]')].map((b) => b.getBoundingClientRect()).filter((b) => b.left < el.getBoundingClientRect().left + 20).map((b) => b.right));
  });
  expect(apart).toBeGreaterThanOrEqual(0);
  // The fake microphone is as loud as it can be.
  await page.locator('.toast').getByRole('button', { name: 'Set the level' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Recording', exact: true })).toBeVisible();
});

test('the bar numbers and the search set a loop and move a region', async ({ page }) => {
  await openBand(page);
  await page.locator('.arr-ruler').click({ button: 'right', position: { x: 150, y: 24 } });
  await page.getByRole('menuitem', { name: 'End the loop here' }).click();
  await expect(page.locator('.arr-loop').first()).toBeVisible();
  await page.locator('.arr-clip').nth(1).click();
  await page.locator('.arr-lanes').focus();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).or(page.getByRole('button', { name: 'Edit', exact: true })).first().click();
  await page.getByRole('menuitem', { name: 'Move regions to the playhead' }).click();
  await expect.poll(async () => (await whole(page)).clips.find((c) => c.id === 'c2')!.start).toBe(0);
});

for (const [name, size] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 375, height: 812 }]] as const) test(`the controls of a track head do not cover each other, ${name}`, async ({ page }) => {
  await openBand(page);
  await page.setViewportSize(size);
  if (name === 'phone') await page.getByRole('button', { name: 'Arrange', exact: true }).click();
  await expect(page.locator('.arr-head .ms:visible').first()).toBeVisible();
  const bad = await page.locator('.arr-head').evaluateAll((heads) => heads.flatMap((h) => {
    const r = [...h.querySelectorAll('button, select, [role=slider]')].filter((e) => e.getClientRects().length).map((e) => ({ n: e.getAttribute('aria-label') ?? e.textContent, b: e.getBoundingClientRect(), e })), box = h.getBoundingClientRect(), out: string[] = [];
    r.forEach((a, i) => { if (a.b.bottom > box.bottom + 1 || a.b.top < box.top - 1) out.push(`${a.n} leaves its row`); r.slice(i + 1).forEach((c) => { if (!a.e.contains(c.e) && !c.e.contains(a.e) && Math.min(a.b.right, c.b.right) - Math.max(a.b.left, c.b.left) > 1 && Math.min(a.b.bottom, c.b.bottom) - Math.max(a.b.top, c.b.top) > 1) out.push(`${a.n} / ${c.n}`); }); });
    return out;
  }));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/heads-${name}.png` });
  expect(bad).toEqual([]);
});
