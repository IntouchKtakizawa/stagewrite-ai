import { expect, test, type Page } from '@playwright/test';
import { cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { axe, openStudio, overflow, returning, weakControls } from './studio';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

test.describe('menus', () => {
  test('the menu bar works from the keyboard', async ({ page }) => {
    await openStudio(page);
    const bar = page.getByRole('menubar');
    await expect(bar.locator('[tabindex="0"]')).toHaveCount(1);
    await bar.getByRole('menuitem', { name: 'File' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(bar.getByRole('menuitem', { name: 'Edit' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(bar.getByRole('menuitem', { name: 'Help' })).toBeFocused();
    await page.keyboard.press('p');
    await expect(bar.getByRole('menuitem', { name: 'Playback' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    const menu = page.getByRole('menu', { name: 'Playback' });
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('m');
    await expect(menu.getByRole('menuitemcheckbox', { name: /Metronome/ })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('menu', { name: 'View' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(bar.getByRole('menuitem', { name: 'View' })).toBeFocused();
  });

  test('a disabled command can be reached and says why', async ({ page }) => {
    await openStudio(page);
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    const undo = page.getByRole('menu').getByRole('menuitem', { name: /^Undo/ });
    await expect(undo).toHaveAttribute('aria-disabled', 'true');
    await expect(undo).toContainText(/nothing to undo/i);
    await undo.click({ force: true });
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.locator('.topbar').getByRole('button', { name: 'Undo', exact: true })).toHaveAttribute('title', /nothing to undo/i);
  });

  test('tooltips show the shortcut that works', async ({ page }) => {
    await openStudio(page, { editor: 'chords' });
    const loop = page.getByRole('button', { name: 'Loop', exact: true });
    await expect(loop).toHaveAttribute('title', /\bL\b/);
    const before = await loop.getAttribute('aria-pressed');
    await page.keyboard.press('l');
    await expect(loop).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
  });
});

test('Space plays after a click, and presses the button for keyboard users', async ({ page }) => {
  await openStudio(page, { editor: 'chords' });
  const tab = page.getByRole('tab', { name: 'Mixer' });
  await tab.click();
  await page.keyboard.press('Space');
  const stop = page.getByRole('button', { name: 'Stop', exact: true });
  await expect(stop).toBeVisible();
  await page.keyboard.press('Space');
  await expect(stop).toHaveCount(0);
  const metronome = page.getByRole('button', { name: 'Metronome', exact: true }).first();
  await page.getByRole('button', { name: 'Loop', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(metronome).toBeFocused();
  await page.keyboard.press('Space');
  await expect(metronome).toHaveAttribute('aria-pressed', 'true');
  await expect(stop).toHaveCount(0);
});

test.describe('tablet', () => {
  test.use({ viewport: { width: 1000, height: 760 } });

  test('the inspector slides over and leaves playback alone', async ({ page }) => {
    await openStudio(page, { editor: 'mixer', inspectorOpen: true });
    const panel = page.getByRole('complementary', { name: 'Inspector' });
    const toggle = page.locator('.topbar').getByRole('button', { name: 'Inspector' });
    await expect(panel).toBeHidden();
    const width = await page.locator('.pane-editor').evaluate((e) => e.clientWidth);
    await toggle.click();
    await expect(panel).toBeFocused();
    expect(await page.locator('.pane-editor').evaluate((e) => e.clientWidth)).toBe(width);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();

    await toggle.click();
    await panel.getByRole('button', { name: 'Close inspector' }).click();
    await expect(panel).toBeHidden();
    await expect(toggle).toBeFocused();
    await toggle.click();
    await page.locator('.pane-editor .editor-body').click({ position: { x: 20, y: 200 } });
    await expect(panel).toBeHidden();
  });

  test('the split can be moved and is remembered', async ({ page }) => {
    await openStudio(page);
    const bar = page.getByRole('separator', { name: 'Resize arrangement' });
    const top = () => page.locator('.pane-arrange').evaluate((e) => e.clientHeight);
    const before = await top();
    const box = (await bar.boundingBox())!;
    await page.mouse.move(box.x + 200, box.y + 3);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 123, { steps: 4 });
    await page.mouse.up();
    const after = await top();
    expect(after - before).toBeGreaterThan(80);
    await bar.focus();
    await page.keyboard.press('ArrowUp');
    await expect.poll(top).toBeLessThan(after);
    const kept = await top();
    await page.reload();
    await expect(bar).toBeVisible();
    await expect.poll(top).toBe(kept);
  });
});

test.describe('themes', () => {
  test('the system theme is followed live and does not flash', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    // The colour behind the very first frame, before any script of the app has run.
    await page.addInitScript(() => {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) (window as unknown as { first: string }).first ??= `${e.name} ${document.documentElement.dataset.theme}`; }).observe({ type: 'paint', buffered: true });
    });
    await openStudio(page);
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const dark = await bg();
    expect(await page.evaluate(() => (window as unknown as { first: string }).first)).toContain('dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(bg).not.toBe(dark);
    const colours = () => page.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')].filter((m) => !m.media || matchMedia(m.media).matches).map((m) => m.content));
    expect(await colours()).toEqual(['#efebe2']);
    // A theme chosen by hand no longer follows the system.
    await page.getByRole('menuitem', { name: 'View' }).click();
    await page.getByRole('menuitem', { name: 'Use dark theme' }).click();
    await expect.poll(bg).toBe(dark);
    expect(await colours()).toEqual(['#201d1a']);
    await page.reload();
    await expect(page.locator('.topbar')).toBeVisible();
    expect(await bg()).toBe(dark);
  });

  for (const theme of ['light', 'dark'] as const) test(`contrast and accessibility rules hold in the ${theme} theme`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openStudio(page, { editor: 'mixer', inspectorOpen: false }, theme);
    const check = async (where: string) => {
      await expect(page.locator('.pane-loading')).toHaveCount(0);
      expect.soft(await axe(page), where).toEqual([]);
      expect.soft(await weakControls(page), where).toEqual([]);
    };
    for (const tab of ['Mixer', 'Piano roll', 'Drums', 'Score', 'Lyrics', 'Chords']) { await page.getByRole('tab', { name: tab }).click(); await check(tab); }
    for (const place of ['Projects', 'Learn', 'Tuner']) { await page.locator('.modes').getByRole('button', { name: place }).click(); await check(place); }
    await page.getByRole('menuitem', { name: 'File' }).click();
    expect.soft(await axe(page), 'menu').toEqual([]);
    await page.getByRole('menuitem', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await check('settings');
  });

  test('the contrast check notices a weak control', async ({ page }) => {
    await openStudio(page, { mode: 'learn' }, 'light');
    await page.evaluate(() => { document.querySelector('.learn')!.insertAdjacentHTML('beforeend', '<input aria-label="weak" style="border:1px solid var(--line);background:transparent;outline-color:var(--line)">'); });
    const bad = await weakControls(page);
    expect(bad.filter((b) => b.includes('"weak"'))).toHaveLength(2);
  });

  test('motion stops when the system asks for less', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openStudio(page);
    await page.getByRole('menuitem', { name: 'File' }).click();
    const long = await page.evaluate(() => document.getAnimations().filter((a) => Number(a.effect?.getComputedTiming().duration) > 20).length);
    expect(long).toBe(0);
  });
});

test('landmarks, headings and names', async ({ page }) => {
  await openStudio(page, { editor: 'piano' });
  await expect(page.getByRole('banner')).toHaveCount(1);
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeVisible();
  for (const place of ['Song', 'Learn', 'Tuner', 'Projects']) {
    await page.locator('.modes').getByRole('button', { name: place }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  }
});

test('the page still works at 200% zoom', async ({ page }) => {
  // Zooming a 1280 by 800 window to 200% leaves it this much room.
  await page.setViewportSize({ width: 640, height: 400 });
  await openStudio(page, { mode: 'studio', pane: 'editor', editor: 'chords' });
  expect(await overflow(page)).toBe(0);
  for (const name of ['Play', 'Menu', 'Playback options']) await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
});

test('high contrast mode draws what is selected', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openStudio(page, { editor: 'mixer' });
  for (const el of [page.locator('[id^=tab-][aria-selected=true]'), page.locator('.modes [aria-current]')]) expect(await el.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid');
});

test('a failure to save is announced', async ({ page }) => {
  await page.addInitScript(() => {
    // Storage that opens but refuses to write, as when the disk is full.
    IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k.startsWith('stagewrite3:')) throw new DOMException('full', 'QuotaExceededError'); set.call(this, k, v); };
  });
  await openStudio(page);
  await page.getByRole('textbox', { name: 'Song name' }).fill('Lost');
  await expect(page.locator('.topbar [role=status]')).toHaveText('This song is not saved', { timeout: 15_000 });
});

/** Replaces the microphone by one that is refused, missing, or playing a tone. */
const microphone = (page: Page, kind: 'NotAllowedError' | 'NotFoundError' | number) => page.addInitScript((k) => {
  const w = window as unknown as { tracks: MediaStreamTrack[] };
  w.tracks = [];
  navigator.mediaDevices.getUserMedia = async () => {
    if (typeof k === 'string') throw new DOMException('no', k);
    const ctx = new AudioContext(), osc = ctx.createOscillator(), out = ctx.createMediaStreamDestination();
    osc.frequency.value = k; osc.connect(out); osc.start();
    w.tracks.push(...out.stream.getTracks());
    return out.stream;
  };
}, kind);

test.describe('tuner', () => {
  test('says what to do when the microphone is refused or missing', async ({ page }) => {
    await microphone(page, 'NotAllowedError');
    await openStudio(page, { mode: 'tune' });
    await page.getByRole('button', { name: 'Start tuner' }).click();
    await expect(page.getByRole('alert')).toContainText('Microphone access is blocked');
    await expect(page.getByRole('button', { name: 'Start tuner' })).toBeEnabled();
    await microphone(page, 'NotFoundError');
    await page.reload();
    await page.getByRole('button', { name: 'Start tuner' }).click();
    await expect(page.getByRole('alert')).toContainText('No microphone was found');
  });

  test('hears a string and lets go of the microphone on leaving', async ({ page }) => {
    await microphone(page, 110 * 2 ** (20 / 1200));
    await openStudio(page, { mode: 'tune' });
    await page.getByRole('button', { name: 'Start tuner' }).click();
    await expect(page.locator('.tune-note')).toHaveText('A2', { timeout: 15_000 });
    await expect(page.locator('.tune-read')).toContainText('+20 cents');
    await expect(page.locator('.tune-read')).toContainText('Sharp: tune down');
    await page.locator('.modes').getByRole('button', { name: 'Learn' }).click();
    expect(await page.evaluate(() => (window as unknown as { tracks: MediaStreamTrack[] }).tracks.map((t) => t.readyState))).toEqual(['ended']);
  });
});

test('the tuner does not call a string in tune on the wrong note', async ({ page }) => {
  // G sharp, exactly: an A string a semitone flat.
  await microphone(page, 440 * 2 ** ((44 - 69) / 12));
  await openStudio(page, { mode: 'tune' });
  await page.getByRole('button', { name: 'Start tuner' }).click();
  await expect(page.locator('.tune-read')).toContainText('Flat: tune up', { timeout: 15_000 });
  await page.waitForTimeout(1500);
  await expect(page.locator('.tune > [role=status]')).toHaveText('');
  // The same note is right for a guitar tuned a semitone down, chosen while listening.
  await page.getByRole('combobox', { name: 'Tuning' }).selectOption('halfdown');
  await expect(page.locator('.tune > [role=status]')).toHaveText(/ is in tune$/);
  await expect(page.locator('.tune-string', { hasText: '✓' })).toHaveCount(1);
});

test('Learn follows the song and its changes can be undone', async ({ page }) => {
  await openStudio(page, { mode: 'learn' });
  const names = () => page.locator('.learn-chords button').allTextContents();
  const before = await names();
  expect(before.length).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Add a section' }).click();
  await expect(page.getByRole('combobox', { name: 'Section' })).toBeVisible();
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('combobox', { name: 'Section' })).toHaveCount(0);
  expect(await names()).toEqual(before);
});

// Installing and updating. Two builds are served in turn from one address, which is what a release is.
test.describe('offline', () => {
  const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  let server: Server, url = '', root = '', next = '';

  test.beforeEach(async () => {
    root = 'dist';
    // The second build: the same app with a new entry script, so its file names and its build name differ.
    next = mkdtempSync(join(tmpdir(), 'stagewrite-'));
    cpSync('dist', next, { recursive: true, filter: (f) => !f.includes('samples') });
    const entry = /assets\/(index-[\w-]+)\.js/.exec(readFileSync(join(next, 'index.html'), 'utf8'))![1];
    renameSync(join(next, 'assets', `${entry}.js`), join(next, 'assets', 'index-NEXT.js'));
    const files = [...readdirSync(join(next, 'assets')).filter((f) => f.endsWith('.js')).map((f) => join('assets', f)), 'index.html', 'sw.js'];
    for (const f of files) {
      const text = readFileSync(join(next, f), 'utf8').replaceAll(`${entry}.js`, 'index-NEXT.js').replace(/(BUILD = ')\w+/, '$1next');
      writeFileSync(join(next, f), f.endsWith('index-NEXT.js') ? `${text}\n;document.documentElement.dataset.build='next';` : text);
    }
    server = createServer((req, res) => {
      const path = new URL(req.url!, 'http://x').pathname;
      try {
        const body = readFileSync(join(root, path === '/' ? 'index.html' : path));
        res.writeHead(200, { 'Content-Type': TYPES[path === '/' ? '.html' : extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(body);
      } catch { res.writeHead(404).end(); }
    });
    await new Promise<void>((r) => { server.listen(0, () => r()); });
    url = `http://localhost:${(server.address() as AddressInfo).port}/`;
  });
  test.afterEach(async () => {
    server.closeAllConnections();
    await new Promise((r) => { server.close(r); });
    rmSync(next, { recursive: true, force: true });
  });

  const installed = (page: Page) => page.evaluate(async () => { await navigator.serviceWorker.ready; return (await caches.keys()).filter((k) => k.includes('shell')); });

  test('opens without a network, with editors never visited before', async ({ page }) => {
    await returning(page);
    await page.goto(url);
    await installed(page);
    root = 'nowhere';
    await page.reload();
    await expect(page.locator('.topbar')).toBeVisible();
    for (const tab of ['Score', 'Mixer', 'Lyrics', 'Piano roll']) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.locator('.pane-loading')).toHaveCount(0);
    }
    await expect(page.locator('.pane-editor')).not.toContainText('Reload');
  });

  test('a file that was fetched when it was asked for comes along into the next version', async ({ page }) => {
    const encoder = `assets/${readdirSync('dist/assets').find((f) => /^mp3-.*\.wasm$/.test(f))}`;
    const kept = () => page.evaluate(async (file) => { const names = (await caches.keys()).filter((k) => k.includes('shell')); return Promise.all(names.map(async (k) => [k.replace(/.*-/, ''), !!(await (await caches.open(k)).match(`./${file}`))])); }, encoder);
    await returning(page);
    await page.goto(url);
    await installed(page);
    expect((await kept()).map(([, has]) => has)).toEqual([false]);
    await page.reload();
    await page.evaluate(async (file) => { await (await fetch(`./${file}`)).arrayBuffer(); }, encoder);
    await expect.poll(async () => (await kept()).map(([, has]) => has)).toEqual([true]);
    root = next;
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
    await expect.poll(async () => (await kept()).find(([name]) => name === 'next')?.[1], { timeout: 15_000 }).toBe(true);
  });

  test('a new version waits, then replaces the old one whole', async ({ page }) => {
    test.slow();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await returning(page);
    await page.goto(url);
    const old = await installed(page);
    expect(old).toHaveLength(1);
    root = next;
    await page.reload();
    // Still the old build, complete, while the new one is fetched.
    await expect(page.locator('.topbar')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dataset.build)).toBeUndefined();
    const toast = page.locator('.toast', { hasText: 'A new version of StageWrite is ready' });
    await expect(toast).toBeVisible({ timeout: 20_000 });
    await page.getByRole('tab', { name: 'Score' }).click();
    await expect(page.locator('.pane-loading')).toHaveCount(0);
    await toast.getByRole('button', { name: 'Reload' }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.build).catch(() => '')).toBe('next');
    await expect.poll(() => installed(page).catch(() => [])).toEqual(['stagewrite-shell-v4-next']);
    root = 'nowhere';
    await page.reload();
    await expect(page.locator('.topbar')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dataset.build)).toBe('next');
    expect(errors).toEqual([]);
  });
});

test('the command palette opens from the keyboard and gives focus back', async ({ page }) => {
  await openStudio(page);
  await page.locator('[id^=tab-][aria-selected=true]').focus();
  await page.keyboard.press(`${MOD}+k`);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('[id^=tab-][aria-selected=true]')).toBeFocused();
});
