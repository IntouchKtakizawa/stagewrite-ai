// Every button has an effect. In each place of the app, at desktop and phone size, every enabled button is
// clicked once in a freshly opened app, and something observable has to change: the page, a canvas, a scroll
// position, the address, storage, focus, sound, the microphone, the clipboard, a download or a file picker.
//
// Not clicked:
// - links, which leave the app;
// - the choice that is already made: the open tab, place or section, the selected track, the current option;
// - more than three (first, middle, last) out of a run of over twelve like buttons, such as drum steps.
import { type Browser, type Page, expect, test } from '@playwright/test';

const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
type Size = keyof typeof SIZES;
interface Place { name: string; ui: object; scope: string; open?: (p: Page) => Promise<void>; only?: Size }

const editor = (id: string): Place => ({ name: `${id} editor`, ui: { mode: 'studio', pane: 'editor', editor: id }, scope: '.editor-body' });
const page = (mode: string): Place => ({ name: mode, ui: { mode }, scope: 'main' });
const command = (label: string) => async (p: Page) => {
  await p.keyboard.press('Escape');
  await p.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+k`);
  await p.getByRole('dialog').locator('input').fill(label);
  await p.keyboard.press('Enter');
  await p.getByRole('dialog').locator('h2').first().waitFor();
};
const dialog = (name: string, label: string): Place => ({ name, ui: { mode: 'studio', pane: 'arrange', editor: 'mixer' }, scope: 'dialog[open]', open: command(label) });
const menu = (name: string): Place => ({
  name: `${name} menu`, only: 'desktop', ui: { mode: 'studio', editor: 'mixer' }, scope: '[role=menu]',
  open: async (p) => { await p.getByRole('menubar').getByRole('menuitem', { name }).click(); await p.getByRole('menu').waitFor(); },
});

const PLACES: Place[] = [
  { name: 'shell', ui: { mode: 'studio', pane: 'editor', editor: 'mixer' }, scope: '.topbar, .transport, .editor-tabs, .tabbar' },
  { name: 'arrangement', ui: { mode: 'studio', pane: 'arrange' }, scope: '.pane-arrange' },
  { name: 'inspector', ui: { mode: 'studio', pane: 'inspector', inspectorOpen: true }, scope: '.pane-inspector' },
  ...['chords', 'piano', 'score', 'drums', 'mixer', 'lyrics'].map(editor),
  ...['projects', 'learn', 'tune'].map(page),
  ...['File', 'Edit', 'Song', 'Playback', 'View', 'Help'].map(menu),
  dialog('settings', 'Settings'), dialog('export', 'Export'), dialog('import', 'Import'), dialog('history', 'Version history'), dialog('templates', 'New from template'), dialog('shortcuts', 'Keyboard shortcuts'),
  {
    name: 'playback sheet', only: 'phone', ui: { mode: 'studio', pane: 'arrange' }, scope: 'dialog[open]',
    open: async (p) => { await p.getByRole('button', { name: 'Playback options' }).click(); await p.getByRole('dialog').waitFor(); },
  },
];

/** Runs in the page before the app: a fixed song, a silent microphone, and counters for what leaves no trace in the page. */
function prepare(ui: object) {
  let seed = 7;
  Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  localStorage.setItem('sw3:workspace', JSON.stringify(ui));
  const w = window as unknown as { effects: number };
  w.effects = 0;
  const count = <T extends object>(proto: T, name: keyof T) => {
    const was = proto[name] as (...a: unknown[]) => unknown;
    proto[name] = function (this: unknown, ...a: unknown[]) { w.effects++; return was.apply(this, a); } as T[keyof T];
  };
  count(AudioScheduledSourceNode.prototype, 'start');
  count(AudioBufferSourceNode.prototype, 'start');
  window.print = () => { w.effects++; };
  // The system's own dialogs, which would open outside the page.
  const cancelled = () => { w.effects++; return Promise.reject(new DOMException('no', 'AbortError')); };
  Object.assign(window, { showSaveFilePicker: cancelled, showDirectoryPicker: cancelled });
  Object.defineProperty(navigator, 'share', { value: () => { w.effects++; return Promise.reject(new DOMException('no', 'AbortError')); } });
  window.open = () => { w.effects++; return null; };
  navigator.mediaDevices.getUserMedia = () => { w.effects++; return Promise.reject(new DOMException('no', 'NotFoundError')); };
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { w.effects++; }, write: async () => { w.effects++; }, readText: async () => '' } });
}

/** Everything that can be seen to change, as text. Focus counts only when it moved to something other than the button itself. */
function look(clicked?: Element | null) {
  const w = window as unknown as { effects: number };
  const el = document.activeElement;
  const all = [...document.querySelectorAll('body *')];
  return JSON.stringify([
    location.href, w.effects, document.documentElement.outerHTML.replace(/ tabindex="[^"]*"/g, ''),
    all.map((e) => (e.scrollTop || e.scrollLeft ? `${e.scrollTop},${e.scrollLeft}` : e instanceof HTMLInputElement ? `${e.value}${e.checked}` : e instanceof HTMLSelectElement || e instanceof HTMLTextAreaElement ? e.value : e instanceof HTMLCanvasElement && e.width ? e.toDataURL() : '')).join('|'),
    Object.entries(localStorage).sort(), clicked && el !== clicked && el !== document.body ? all.indexOf(el!) : -1,
  ]);
}

/** The buttons to try, as positions among all buttons in the scope. */
function list(scope: string) {
  const items = [...document.querySelectorAll<HTMLElement>(scope)].flatMap((s) => [...s.querySelectorAll<HTMLElement>('button, [role=button], [role=switch], [role^=menuitem]')]);
  const name = (e: Element) => (e.getAttribute('aria-label') ?? (e.textContent?.trim() || e.className)).slice(0, 60);
  // Choices already made: choosing them again rightly does nothing.
  const chosen = ['.seg', '.sections', '.chips'].map((s) => `${s} [aria-pressed=true]`).concat(['.arr-section-name', '.arr-head-name', '.arr-fit', '.strip-name', '.score-tool[aria-label$=" note"]'].map((s) => `${s}[aria-pressed=true]`)).join();
  const live = items.map((e, i) => ({ e, i, name: name(e) })).filter(({ e }) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 1 && !e.matches(`:disabled, [aria-disabled=true], [aria-selected=true], [aria-current], ${chosen}`));
  const groups = Map.groupBy(live, ({ e }) => `${e.tagName}.${e.classList[0] ?? ''}<${e.parentElement?.className}`);
  return [...groups.values()].flatMap((g) => (g.length > 12 && !g[0].e.matches('[role^=menuitem]') ? [g[0], g[g.length >> 1], g[g.length - 1]] : g)).map(({ i, name: n }) => ({ i, name: n }));
}

async function openPlace(browser: Browser, size: Size, place: Place, url: string) {
  const ctx = await browser.newContext({ viewport: SIZES[size], serviceWorkers: 'block', acceptDownloads: true, reducedMotion: 'reduce', hasTouch: size === 'phone' });
  const p = await ctx.newPage();
  await p.addInitScript(prepare, place.ui);
  await p.goto(url);
  await p.locator('.topbar').waitFor();
  await expect(p.locator('.pane-loading')).toHaveCount(0, { timeout: 15_000 });
  await place.open?.(p);
  return { ctx, p };
}

/** Null when the click had an effect, otherwise what went wrong. */
async function click(p: Page, scope: string, i: number, name: string): Promise<string | null> {
  const button = (await p.evaluateHandle(([s, n]) => [...document.querySelectorAll<HTMLElement>(s as string)].flatMap((x) => [...x.querySelectorAll<HTMLElement>('button, [role=button], [role=switch], [role^=menuitem]')])[n as number], [scope, i] as const)).asElement();
  if (!button) return `${name}: gone in a fresh page`;
  // At the start of the song there is nothing to go back to.
  if (/^Go to start/.test(name)) await p.keyboard.press('.');
  await button.scrollIntoViewIfNeeded();
  let outside = false;
  p.on('download', () => { outside = true; });
  p.on('filechooser', () => { outside = true; });
  p.on('dialog', (d) => { outside = true; void d.dismiss(); });
  // Wait for saving and loading to finish, so that only the click can be the reason for a change.
  let before = '', quiet = 0;
  for (let n = 0; n < 60 && quiet < 3; n++) { const now = await p.evaluate(look, null); quiet = now === before ? quiet + 1 : 0; before = now; await p.waitForTimeout(80); }
  if (quiet < 3) return `${name}: the page never came to rest`;
  try { await button.click({ timeout: 10_000 }); } catch (e) { return `${name}: cannot be clicked (${/<[^>]*>[^\n]*intercepts/.exec(String(e))?.[0].slice(0, 120) ?? String(e).slice(0, 80)})`; }
  for (let n = 0; n < 40; n++) {
    if (outside) return null;
    // The button may be gone, or the page may have been replaced; both are effects.
    const now = await p.evaluate(look, button as never).catch(() => null);
    if (now !== before) return null;
    await p.waitForTimeout(80);
  }
  return `${name}: nothing happened`;
}

async function pool<T>(items: T[], size: number, run: (x: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => { for (let x = queue.shift(); x !== undefined; x = queue.shift()) await run(x); }));
}

for (const size of Object.keys(SIZES) as Size[]) for (const place of PLACES.filter((x) => !x.only || x.only === size)) {
  test(`${size}: ${place.name}`, async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    const first = await openPlace(browser, size, place, baseURL!);
    const buttons = await first.p.evaluate(list, place.scope);
    await first.ctx.close();
    const bad: string[] = [];
    await pool(buttons, 4, async ({ i, name }) => {
      const { ctx, p } = await openPlace(browser, size, place, baseURL!);
      const problem = await click(p, place.scope, i, name);
      if (problem) bad.push(problem);
      await ctx.close();
    });
    console.log(`${size}: ${place.name}: ${buttons.length} buttons`);
    expect(bad).toEqual([]);
  });
}

test('a button that does nothing is noticed', async ({ browser, baseURL }) => {
  const { ctx, p } = await openPlace(browser, 'desktop', page('learn'), baseURL!);
  await p.evaluate(() => { document.querySelector('.learn')!.insertAdjacentHTML('afterbegin', '<div id="dead"><button type="button">Dead</button></div>'); });
  expect(await click(p, '#dead', 0, 'Dead')).toBe('Dead: nothing happened');
  await ctx.close();
});
