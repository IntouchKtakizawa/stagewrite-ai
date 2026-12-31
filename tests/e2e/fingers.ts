import type { Browser, Page } from '@playwright/test';

export interface Spot { x: number; y: number }
/** Real touches, one or several at a time. Scrolling and zooming of the browser take part, as they do on a device. */
export async function hand(page: Page) {
  const cdp = await page.context().newCDPSession(page), down = new Map<number, Spot>();
  const send = (type: 'touchStart' | 'touchMove') => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...down].map(([id, s]) => ({ id, ...s })) });
  const press = async (at: Spot, id = 0) => { down.set(id, at); await send('touchStart'); };
  const move = async (at: Spot, id = 0) => { down.set(id, at); await send('touchMove'); };
  // The points of a `touchEnd` are the ones that end.
  const lift = async (id = 0) => { const at = down.get(id)!; down.delete(id); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: down.size ? [{ id, ...at }] : [] }); };
  /** Down, along and up again. `rest` keeps the finger where it ends for some milliseconds. */
  const drag = async (from: Spot, dx: number, dy = 0, rest = 0) => {
    await press(from);
    for (let i = 1; i <= 10; i++) { await move({ x: from.x + (dx * i) / 10, y: from.y + (dy * i) / 10 }); await page.waitForTimeout(12); }
    if (rest) await page.waitForTimeout(rest);
    await lift();
  };
  return { press, move, lift, drag, tap: async (at: Spot, id = 0) => { await press(at, id); await lift(id); } };
}

export const SIZES = { phone: { width: 390, height: 844 }, small: { width: 360, height: 740 }, tablet: { width: 820, height: 1180 }, landscape: { width: 1180, height: 820 }, sideways: { width: 844, height: 390 } };
export async function touchPage(browser: Browser, size: keyof typeof SIZES) {
  const context = await browser.newContext({ viewport: SIZES[size], hasTouch: true, isMobile: true, serviceWorkers: 'block' }), page = await context.newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors };
}
/** Buttons that a finger is likely to miss, counting the space around them that also responds. */
export const tooSmall = (page: Page, within: string) => page.evaluate((where) => [...document.querySelectorAll<HTMLElement>(`${where} :is(button, select, [role=slider])`)].filter((e) => e.checkVisibility()).flatMap((e) => {
  const r = e.getBoundingClientRect(), a = getComputedStyle(e, '::after'), out = a.position === 'absolute' && a.content !== 'none', w = Math.max(r.width, out ? parseFloat(a.width) || 0 : 0), h = Math.max(r.height, out ? parseFloat(a.height) || 0 : 0);
  return w < 43.5 || h < 43.5 ? [`${e.getAttribute('aria-label') ?? e.textContent} ${Math.round(w)}x${Math.round(h)}`] : [];
}), within);
