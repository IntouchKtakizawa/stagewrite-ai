// Whether everyone can use every screen: the rules of axe on each of them, enough contrast, less movement, 200% zoom,
// the high contrast mode of the system, and a song made with the keyboard alone.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { axe, openStudio, overflow, weakControls, type Ui } from './studio';
import { fixture, song } from './work';

test.use({ launchOptions: { args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }, permissions: ['microphone'] });

const EDITORS = { chords: 'Chords', piano: 'Piano roll', score: 'Score', drums: 'Drums', mixer: 'Mixer', lyrics: 'Lyrics', audio: 'Audio', sampler: 'Sampler' };
const ready = (page: Page) => expect(page.locator('.pane-loading')).toHaveCount(0);
/** Drawn by the browser itself, which has no edge to measure, and the one field of the search, which shows the caret and its line. */
const DRAWN = 'input[type=radio], input[type=checkbox], .palette-input';
async function check(page: Page, where: string) {
  await ready(page);
  expect.soft(await axe(page), where).toEqual([]);
  expect.soft(await weakControls(page, DRAWN), where).toEqual([]);
}
/** Change what the workspace shows, as a visitor who comes back finds it. */
async function go(page: Page, ui: Ui) {
  await page.evaluate((u) => localStorage.setItem('sw3:workspace', JSON.stringify({ ...JSON.parse(localStorage.getItem('sw3:workspace') ?? '{}'), ...u })), ui);
  await page.reload();
  await expect(page.locator('.topbar')).toBeVisible();
  await ready(page);
}
async function command(page: Page, name: string) {
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Command' }).fill(name);
  await page.keyboard.press('Enter');
}
/** A recording on the timeline, so that the editors of sound have something to show. */
async function bring(page: Page) {
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles(fixture('beat.mp3'));
  await page.getByRole('button', { name: 'This song', exact: true }).click();
  await page.getByRole('button', { name: /^Import( \d+ files)?$/ }).click();
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}

for (const theme of ['light', 'dark'] as const) test.describe(`${theme} theme`, () => {
  test.beforeEach(async ({ page }) => { test.setTimeout(240_000); await page.emulateMedia({ reducedMotion: 'reduce' }); });

  test('every page and every editor at every level', async ({ page }) => {
    await openStudio(page, { mode: 'studio', editor: 'audio', level: 'advanced', inspectorOpen: false }, theme);
    await bring(page);
    for (const mode of ['start', 'projects', 'learn', 'tune'] as const) { await go(page, { mode }); await expect.poll(() => page.locator(`.app[data-mode=${mode}] main`).innerText().then((t) => t.length), mode).toBeGreaterThan(40); await check(page, mode); }
    for (const level of ['simple', 'studio', 'advanced'] as const) for (const editor of Object.keys(EDITORS)) {
      if (level === 'simple' && ['score', 'mixer', 'sampler'].includes(editor)) continue;
      await go(page, { mode: 'studio', level, editor, inspectorOpen: false });
      await expect(page.locator(`#tab-${editor}`)).toHaveAttribute('aria-selected', 'true');
      if (editor === 'audio') await page.locator('.arr-clip').click();
      await check(page, `${editor}, ${level}`);
    }
    for (const side of ['mixer', 'piano']) { await go(page, { level: 'advanced', editor: 'chords', side }); await check(page, `chords beside ${side}`); }
  });

  test('every panel, dialog and menu', async ({ page }) => {
    await openStudio(page, { mode: 'studio', editor: 'chords', level: 'advanced', inspectorOpen: true }, theme);
    for (const tab of ['Details', 'Compose']) { await page.getByRole('complementary', { name: 'Inspector' }).getByRole('tab', { name: tab }).click(); await check(page, tab); }
    for (const browser of ['sounds', 'instruments', 'effects']) { await go(page, { browser }); await expect(page.locator(`#browser-${browser}`)).toHaveAttribute('aria-selected', 'true'); await check(page, `browser, ${browser}`); }
    await go(page, { browser: null });
    for (const name of ['Export', 'Import', 'New from template', 'Version history', 'Settings', 'Recording input', 'Keyboard shortcuts']) {
      await command(page, name);
      await expect(page.getByRole('dialog')).toBeVisible();
      await check(page, name);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await page.keyboard.press('ControlOrMeta+k');
    await check(page, 'search');
    // The line under the field is what shows the focus, so it has to stand out.
    const line = await page.locator('.palette-input').evaluate((el) => { const lit = getComputedStyle(el).borderBottomColor; el.blur(); return [lit, getComputedStyle(el).borderBottomColor, getComputedStyle(el).borderBottomWidth]; });
    expect(line[0]).not.toBe(line[1]); expect(parseFloat(line[2])).toBeGreaterThan(0);
    await page.locator('.palette-input').focus();
    await page.keyboard.press('Escape');
    for (const menu of ['File', 'Edit', 'Song', 'Notes', 'Playback', 'View', 'Help']) {
      await page.getByRole('menubar').getByRole('menuitem', { name: menu }).click();
      expect.soft(await axe(page), menu).toEqual([]);
      await page.keyboard.press('Escape');
    }
    await command(page, 'Audio health');
    await expect(page.getByRole('dialog', { name: 'Audio health' })).toBeVisible();
    await check(page, 'audio health');
    await page.keyboard.press('Escape');
    for (const [name, there] of [['Step by step', '.help-topics'], ['How to: Mix with levels', '.help-steps'], ['Mastering', '.mastering'], ['Loudness and spectrum', '.meters'], ['Show automation', '.arr-auto-target']]) { await command(page, name); await expect(page.locator(there).first(), name).toBeVisible(); await check(page, name); }
  });
});

test('nothing is lost at 200% zoom', async ({ page }) => {
  test.setTimeout(120_000);
  // Zooming a 1280 by 800 window to 200% leaves it this much room.
  await page.setViewportSize({ width: 640, height: 400 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStudio(page, { mode: 'start' });
  for (const mode of ['start', 'projects', 'learn', 'tune'] as const) { await go(page, { mode }); expect.soft(await overflow(page), mode).toBeLessThanOrEqual(0); expect.soft(await axe(page), mode).toEqual([]); }
  for (const editor of Object.keys(EDITORS)) {
    await go(page, { mode: 'studio', pane: 'editor', editor });
    expect.soft(await overflow(page), editor).toBeLessThanOrEqual(0);
    // Something of the editor itself has to be in sight between the bars.
    const room = await page.locator('.editor-body').evaluate((el) => { const r = el.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, Math.min(innerHeight, r.bottom) - 20); return el.contains(top) ? Math.min(innerHeight, r.bottom) - r.top : 0; });
    expect.soft(room, editor).toBeGreaterThan(100);
  }
  for (const key of ['?', 'ControlOrMeta+,', 'ControlOrMeta+e', 'ControlOrMeta+i', 'ControlOrMeta+k']) {
    await page.keyboard.press(key);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const box = await dialog.evaluate((d) => { const r = d.getBoundingClientRect(); return { wide: d.scrollWidth - d.clientWidth, top: r.top, under: r.bottom - innerHeight }; });
    expect.soft(box.wide, key).toBeLessThanOrEqual(0); expect.soft(box.top, key).toBeGreaterThanOrEqual(0); expect.soft(box.under, key).toBeLessThanOrEqual(0.5);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('nothing moves by itself when less movement is asked for', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStudio(page, { mode: 'studio', editor: 'chords', level: 'advanced' });
  const moving = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getComputedTiming().duration) > 20).map((a) => { const e = a.effect as KeyframeEffect; return `${(e.target as Element | null)?.className} ${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty}`; }));
  for (const key of ['?', 'ControlOrMeta+,', 'ControlOrMeta+k', 'ControlOrMeta+e']) { await page.keyboard.press(key); expect.soft(await moving(), key).toEqual([]); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); }
  for (const name of Object.values(EDITORS)) { await page.locator('.editor-tabs').getByRole('tab', { name }).click(); expect.soft(await moving(), name).toEqual([]); }
  await command(page, 'How to: Make a drum beat');
  await page.getByRole('button', { name: 'Show me step 1' }).click();
  expect(await moving()).toEqual([]);
  // The switch in Settings does the same where the system does not ask.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => { document.documentElement.dataset.motion = 'reduced'; });
  await page.keyboard.press('ControlOrMeta+,');
  expect(await moving()).toEqual([]);
});

test('high contrast shows edges, what is chosen and where the focus is', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await openStudio(page, { mode: 'studio', editor: 'chords', level: 'advanced', inspectorOpen: true });
  /** What is on or chosen, but drawn just as its neighbour that is not. */
  const alike = () => page.evaluate(() => {
    const look = (el: Element) => { const s = getComputedStyle(el); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.borderColor, s.borderWidth, s.backgroundColor, s.color, s.textDecorationLine, s.boxShadow].join(); };
    const out: string[] = [];
    for (const attr of ['aria-pressed', 'aria-checked', 'aria-selected', 'aria-current']) for (const on of document.querySelectorAll<HTMLElement>(`[${attr}]:not([${attr}=false])`)) {
      if (!on.checkVisibility({ visibilityProperty: true }) || on.matches(':disabled') || !on.matches('button, [role=tab], [role=switch], [role=option], [role=gridcell]')) continue;
      const was = on.getAttribute(attr)!, now = look(on), child = [...on.children].map(look).join();
      const cls = on.className;
      on.setAttribute(attr, 'false'); if (typeof cls === 'string') on.classList.remove('on', 'selected', 'active');
      if (look(on) === now && [...on.children].map(look).join() === child) out.push(`${on.tagName.toLowerCase()}.${cls} ${on.getAttribute('aria-label') ?? on.textContent?.slice(0, 24)}`);
      on.setAttribute(attr, was); if (typeof cls === 'string') on.className = cls;
    }
    return [...new Set(out)];
  });
  for (const name of Object.values(EDITORS)) { await page.locator('.editor-tabs').getByRole('tab', { name }).click(); await ready(page); expect.soft(await alike(), name).toEqual([]); }
  // An empty step has a line around it, and a hit is filled.
  await page.locator('.editor-tabs').getByRole('tab', { name: 'Drums' }).click();
  const steps = (selector: string, hit: '::before' | null) => page.locator(selector).evaluateAll((all, part) => all.map((el) => { const s = getComputedStyle(el), empty = getComputedStyle(document.body).backgroundColor; return el.classList.contains('on') ? getComputedStyle(el, part).backgroundColor !== empty : s.borderColor !== empty && parseFloat(s.borderWidth) > 0; }), hit);
  const beat = await steps('.step', null);
  expect(beat.length).toBeGreaterThan(10); expect(beat).not.toContain(false);
  await page.keyboard.press('b');
  await page.getByRole('tab', { name: 'Instruments' }).click();
  await page.getByLabel('Search instruments').fill('Dry studio');
  await page.getByRole('button', { name: 'Dry studio kit', exact: true }).click();
  await page.getByRole('button', { name: 'New track' }).click();
  await page.locator('.ds-step').first().click();
  await expect(page.locator('.ds-step.on').first()).toBeVisible();
  const kit = await steps('.ds-step', '::before');
  expect(kit.length).toBeGreaterThan(10); expect(kit).not.toContain(false);
  for (const mode of ['start', 'projects', 'learn', 'tune'] as const) { await go(page, { mode }); expect.soft(await alike(), mode).toEqual([]); }
  await go(page, { mode: 'studio', editor: 'chords' });
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).not.toBe('none');
});

/** Press Tab until the focus is on a control with this name. */
async function reach(page: Page, name: RegExp, key = 'Tab', most = 150) {
  for (let i = 0; i < most; i++) {
    const at = await page.evaluate(() => { const el = document.activeElement as HTMLInputElement | null; return el ? `${el.getAttribute('aria-label') ?? el.labels?.[0]?.textContent ?? el.textContent ?? ''}`.trim() : ''; });
    if (name.test(at)) return;
    await page.keyboard.press(key);
  }
  throw new Error(`${name} cannot be reached with ${key}`);
}

test('record, edit and export with the keyboard alone', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await openStudio(page, { mode: 'studio', editor: 'chords', level: 'advanced' });
  await page.keyboard.press('Alt+Shift+N');
  await expect(page.locator('.arr-head')).toHaveCount(0);

  // Record, with the button that Tab leads to and then with its key.
  await reach(page, /^Record audio$/);
  await page.keyboard.press('Enter');
  await expect(page.locator('.arr-live')).toBeVisible();
  await page.waitForTimeout(2500);
  await page.keyboard.press('r');
  await expect(page.locator('.arr-live')).toHaveCount(0);
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);
  const whole = (await song(page)).clips[0].length;

  // Edit: choose the region on the timeline, split it in the middle, and delete the second half.
  await page.keyboard.press('Home');
  await reach(page, /^Regions/);
  await page.keyboard.press('Alt+Shift+W');
  await expect(page.locator('.arr-clip[aria-selected=true]')).toHaveCount(1);
  await page.keyboard.press('.');
  await page.keyboard.press('Alt+P');
  await expect.poll(async () => (await song(page)).clips.length).toBe(2);
  await page.keyboard.press('Alt+Shift+W');
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);
  expect((await song(page)).clips[0].length).toBeLessThan(whole - 0.1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await song(page)).clips.length).toBe(2);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await song(page)).clips.length).toBe(1);

  // Export as a sound file.
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.getByRole('dialog', { name: 'Export' })).toBeVisible();
  await reach(page, /Audio/);
  await page.keyboard.press('Space');
  await reach(page, /^Export$/);
  const waiting = page.waitForEvent('download', { timeout: 60_000 });
  await page.keyboard.press('Enter');
  const file = await readFile((await (await waiting).path())!);
  expect(file.subarray(0, 4).toString()).toBe('RIFF');
  expect(file.length).toBeGreaterThan(100_000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The focus is still somewhere, and not lost to the page.
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
});
