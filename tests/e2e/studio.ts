import { type Page, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

export interface Ui { level?: 'simple' | 'studio' | 'advanced'; side?: string; browser?: string | null; mode?: 'start' | 'projects' | 'studio' | 'learn' | 'tune'; editor?: string; pane?: string; inspectorOpen?: boolean; split?: number }

/** Open the app with this workspace, as a returning visitor would find it. */
export async function openStudio(page: Page, ui: Ui = {}, theme?: 'light' | 'dark') {
  await page.addInitScript(([u, t]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sw3:workspace', JSON.stringify(u));
    if (t) localStorage.setItem('sw2:theme', t);
  }, [ui, theme] as const);
  await page.goto('./');
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.locator('.pane-loading')).toHaveCount(0);
}

/** A browser that was here before the levels came: everything is shown, and no first screen comes up. Call it before the page opens. */
export const returning = (page: Page) => page.addInitScript(() => { if (!localStorage.getItem('sw3:workspace')) localStorage.setItem('sw3:workspace', '{}'); });

/** Pixels by which the page is wider than the screen. */
export const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** Rules broken according to axe-core, as short readable lines. `skip` leaves out parts of the page. */
export async function axe(page: Page, skip: string[] = []): Promise<string[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(axeSource);
  return page.evaluate(async (exclude) => {
    const { axe: run } = window as unknown as { axe: { run: (c: object, o: object) => Promise<{ violations: { id: string; nodes: { target: string[]; any: { message: string }[] }[] }[] }> } };
    const r = await run.run({ include: [['html']], exclude: exclude.map((s) => [s]) }, {
      resultTypes: ['violations'],
      rules: {
        // An open menu sits outside the landmarks on purpose, as the layer above the page.
        region: { enabled: !document.querySelector('[role=menu]') },
        // Experimental, and wrong about grid cells: a clip whose name lists its chords is not a button with a caption.
        'label-content-name-mismatch': { enabled: false },
      },
    });
    return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} ${n.any[0]?.message ?? ''}`));
  }, skip);
}

/**
 * Measures the rendered colours of every visible control: its edge or its fill against what surrounds it,
 * and its focus ring. Returns those under 3:1. Text is left to axe.
 */
export const weakControls = (page: Page, skip = '') => page.evaluate((exclude) => {
  type C = [number, number, number, number];
  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgba = (css: string): C => {
    paint.clearRect(0, 0, 1, 1); paint.fillStyle = css; paint.fillRect(0, 0, 1, 1);
    const d = paint.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (a: C, b: C): C => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1) as C;
  const surface = (el: Element | null): C => (el ? over(rgba(getComputedStyle(el).backgroundColor), surface(el.parentElement)) : [255, 255, 255, 1]);
  const lum = (c: C) => [0.2126, 0.7152, 0.0722].reduce((s, k, i) => { const v = c[i] / 255; return s + k * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
  const ratio = (a: C, b: C) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const bad: string[] = [];
  const name = (el: Element) => `${el.tagName.toLowerCase()}.${el.className} "${el.getAttribute('aria-label') ?? el.textContent?.slice(0, 20)}"`;
  const controls = [...document.querySelectorAll<HTMLElement>('input:not([type=range],[type=file]), select, textarea, button, [role=switch], [role=separator]')]
    .filter((el) => el.checkVisibility({ visibilityProperty: true }) && !el.matches(':disabled') && !(exclude && el.closest(exclude)) && el.getBoundingClientRect().width > 1);
  for (const el of controls) {
    const s = getComputedStyle(el), around = surface(el.parentElement);
    // Buttons are known by their text or icon, which axe checks; a field or switch needs an edge.
    if (el.matches('input, select, textarea, [role=switch]') && !el.matches('.doc-name, .lcd *')) {
      const best = Math.max(parseFloat(s.borderTopWidth) ? ratio(over(rgba(s.borderTopColor), around), around) : 1, el.matches('textarea') && parseFloat(s.borderLeftWidth) ? ratio(over(rgba(s.borderLeftColor), around), around) : 1, ratio(surface(el), around));
      if (best < 3) bad.push(`${best.toFixed(2)} edge ${name(el)}`);
    }
    const icon = el.matches('button') && !el.textContent?.trim() ? el.querySelector('svg') : null;
    if (icon) { const r = ratio(over(rgba(getComputedStyle(icon).color), surface(el)), surface(el)); if (r < 3) bad.push(`${r.toFixed(2)} icon ${name(el)}`); }
    const rule = s.borderLeftColor;
    el.focus({ preventScroll: true });
    if (document.activeElement !== el || !el.matches(':focus-visible')) continue;
    if (parseFloat(s.outlineWidth) && s.outlineStyle !== 'none') { const r = ratio(over(rgba(s.outlineColor), around), around); if (r < 3) bad.push(`${r.toFixed(2)} focus ${name(el)}`); }
    // A page of text marks the focus on its margin rule instead: another colour, and thicker.
    else if (el.matches('textarea') && s.borderLeftColor !== rule && s.boxShadow !== 'none') { const r = ratio(over(rgba(s.borderLeftColor), around), around); if (r < 3) bad.push(`${r.toFixed(2)} focus ${name(el)}`); }
    else if (!el.matches('.splitter')) bad.push(`no focus ring ${name(el)}`);
  }
  return bad;
}, skip);
