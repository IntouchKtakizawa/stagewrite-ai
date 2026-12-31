// What reviewers of the finished app found about keys, screen readers and sizes, through the interface of the built app.
import { expect, test, type Page } from '@playwright/test';
import { openStudio, overflow } from './studio';

const ARGS = ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
test.use({ launchOptions: { args: ARGS }, permissions: ['microphone'] });

const play = (page: Page) => page.locator('.t-btn.play');
/** Everything the region for screen readers has said since this was called, in order. */
const listen = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { heard: string[] }, el = document.querySelector('[data-said]')!;
  w.heard = [];
  new MutationObserver(() => { if (el.textContent) w.heard.push(el.textContent); }).observe(el, { childList: true, subtree: true, characterData: true });
});
const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: string[] }).heard);

/** On a step: Space plays and stops, and only Enter changes the step. */
async function spacePlays(page: Page, step: ReturnType<Page['locator']>) {
  await step.focus();
  const before = await step.getAttribute('aria-pressed');
  await page.keyboard.press('Space');
  await expect(play(page)).toHaveAccessibleName('Stop');
  await expect(step).toHaveAttribute('aria-pressed', before!);
  await expect(step).toBeFocused();
  await page.keyboard.press('Space');
  await expect(play(page)).toHaveAccessibleName('Play');
  await expect(step).toHaveAttribute('aria-pressed', before!);
  await page.keyboard.press('Enter');
  await expect(step).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
}

test('Space plays the song from a drum step, and Enter turns the step on', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'drums', pane: 'editor' });
  await spacePlays(page, page.locator('.steps-grid [data-voice="tom"][data-step="2"]'));
  // Reached with the arrow keys it is the same.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(play(page)).toHaveAccessibleName('Stop');
  await page.keyboard.press('Space');
  // The buttons beside the steps keep Space for themselves.
  await page.locator('.steps-grid').getByRole('button', { name: 'Kick menu' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('menu')).toBeVisible();
});

test('Space plays the song from a step of the drum studio', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'drums', pane: 'editor', browser: 'instruments' });
  await page.locator('.inst').getByRole('button', { name: 'Dry studio kit', exact: true }).click();
  await page.locator('.inst').getByRole('button', { name: 'New track' }).click();
  await spacePlays(page, page.locator('.ds-step[data-at="2"]').first());
});

test('a recording is announced when it begins, and again with its length when it is kept', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Record something' }).click();
  await expect(page.locator('.transport')).toBeVisible();
  await expect(page.locator('[data-said]')).toHaveAttribute('aria-live', 'polite');
  await listen(page);
  await page.keyboard.press('r');
  await expect.poll(() => heard(page), { timeout: 15_000 }).toHaveLength(1);
  const [begun] = await heard(page), track = await page.locator('.arr-head').first().getAttribute('aria-label');
  expect(begun).toBe(`Recording on ${track}`);
  await expect(page.locator('.t-btn.rec')).toHaveAttribute('aria-pressed', 'true');
  // The bar of the count-in comes first.
  await expect(page.locator('.lcd-position')).toContainText('1.4.', { timeout: 15_000 });
  await page.keyboard.press('r');
  await expect.poll(() => heard(page), { timeout: 15_000 }).toHaveLength(2);
  const kept = /^Recording stopped\. (.+) 1 kept, (\d+\.\d) seconds$/.exec((await heard(page))[1])!;
  expect(kept[1]).toBe(track);
  expect(Number(kept[2])).toBeGreaterThan(1);
  expect(Number(kept[2])).toBeLessThan(8);
});

test('removing a note, undo and redo are announced', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'piano', pane: 'editor' });
  await page.getByRole('application').focus();
  await page.keyboard.press('n');
  await page.keyboard.press('n');
  await expect(page.getByRole('application')).toHaveAccessibleName(/2 notes/);
  await listen(page);
  await page.keyboard.press('Backspace');
  await expect.poll(() => heard(page)).toEqual(['Note removed, 1 note left']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await heard(page))[1]).toMatch(/^Undone/);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await heard(page))[2]).toMatch(/^Redone/);
});

for (const theme of ['light', 'dark'] as const) test(`empty drum steps have an edge that can be seen, ${theme}`, async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'drums', pane: 'editor' }, theme);
  await expect(page.locator('.steps-grid')).toBeVisible();
  const least = await page.locator('.steps-grid').evaluate((grid) => {
    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const lum = (css: string) => {
      paint.clearRect(0, 0, 1, 1); paint.fillStyle = css; paint.fillRect(0, 0, 1, 1);
      return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3).reduce((s, v, i) => s + [0.2126, 0.7152, 0.0722][i] * (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), 0);
    };
    const paper = lum(getComputedStyle(document.documentElement).getPropertyValue('--paper'));
    return Math.min(...[...grid.querySelectorAll('.step:not(.on)')].map((el) => {
      const edge = lum(/^(rgba?\([^)]*\)|color\([^)]*\))/.exec(getComputedStyle(el).boxShadow)?.[1] ?? '#0000');
      return (Math.max(edge, paper) + 0.05) / (Math.min(edge, paper) + 0.05);
    }));
  });
  expect(least).toBeGreaterThanOrEqual(3);
  // How loud a hit is does not hang on its shade alone.
  const hits = page.locator('.steps-grid .step.on');
  for (const [kind, words] of [['.strong', 'Loud'], [':not(.strong)', 'Quieter']]) await expect(hits.and(page.locator(kind)).first()).toHaveAccessibleDescription(words);
});

for (const [width, height, touch] of [[1440, 900, false], [1240, 820, false], [1180, 820, true], [1180, 820, false], [1024, 768, false], [1024, 768, true], [768, 1024, true], [390, 844, true], [360, 740, true]] as const) {
  test(`the save state shows at ${width} ${touch ? 'touch' : 'mouse'}, and nothing is pushed out`, async ({ browser }) => {
    const page = await (await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })).newPage();
    await openStudio(page, { mode: 'studio', editor: 'chords', pane: 'editor' });
    await page.getByLabel('Song name').fill('A rather long name for one song');
    const state = page.locator('.doc-state');
    await expect(state).toHaveText('Saved');
    await expect(state).toBeVisible();
    expect(await overflow(page)).toBe(0);
    const inside = await page.evaluate(() => [...document.querySelectorAll('.topbar > *, .doc > *')].filter((e) => (e as HTMLElement).offsetWidth).map((e) => { const r = e.getBoundingClientRect(); return [e.className, Math.round(r.left), Math.round(r.right)] as const; }));
    for (const [name, left, right] of inside) { expect(left, name).toBeGreaterThanOrEqual(0); expect(right, name).toBeLessThanOrEqual(width); }
    // The name still has room to be read, and the state does not lie over what follows.
    const name = (await page.getByLabel('Song name').boundingBox())!, mark = (await state.boundingBox())!, doc = (await page.locator('.doc').boundingBox())!;
    expect(name.width).toBeGreaterThanOrEqual(60);
    expect(mark.x + mark.width).toBeLessThanOrEqual(doc.x + doc.width + 1);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${width}${touch ? 't' : 'm'}.png` });
    await page.context().close();
  });
}

test('on a phone the usual names fit, and a warning about loudness leaves by itself', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['microphone'] })).newPage();
  await page.goto('./');
  await page.getByRole('button', { name: 'Empty project' }).click();
  const section = page.locator('.lcd-chord .lcd-small');
  await expect(section).toHaveText('Section 1');
  expect(await section.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await page.locator('.t-btn.rec').click();
  await expect(page.locator('.t-btn.rec')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1500);
  await page.locator('.t-btn.rec').click();
  const loud = page.locator('.toast').filter({ hasText: 'Too loud' });
  await expect(loud).toBeVisible();
  await expect(loud).toHaveCount(0, { timeout: 12_000 });
  await page.locator('.tabbar').getByRole('button', { name: 'Projects' }).click();
  // Measured as text, since a field does not tell when it cuts what it shows.
  expect(await page.getByRole('combobox', { name: 'Show' }).evaluate((e: HTMLSelectElement) => {
    const s = getComputedStyle(e), pen = document.createElement('canvas').getContext('2d')!; pen.font = s.font;
    return e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - pen.measureText(e.selectedOptions[0].text).width;
  })).toBeGreaterThanOrEqual(0);
  await page.context().close();
});

test('regions are found by the word clip, and the steps of the drum studio have an edge too', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'drums', pane: 'editor', browser: 'instruments' });
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: /command/i }).or(page.getByPlaceholder(/command/i)).first().fill('clip');
  await expect(page.getByRole('option', { name: /Split recording/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Copy regions/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.inst').getByRole('button', { name: 'Dry studio kit', exact: true }).click();
  await page.locator('.inst').getByRole('button', { name: 'New track' }).click();
  // The same colour as the edge measured above.
  const shadows = await page.locator('.ds-step:not(.on)').evaluateAll((l) => {
    const probe = document.body.appendChild(document.createElement('i')); probe.style.color = 'var(--control-line)';
    const line = getComputedStyle(probe).color; probe.remove();
    return l.filter((e) => !getComputedStyle(e).boxShadow.startsWith(line)).length;
  });
  expect(shadows).toBe(0);
});
