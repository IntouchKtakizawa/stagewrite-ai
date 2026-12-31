// Drawing on slow computers, and small faults of audio health and the recording panel.
import { expect, test, type Page } from '@playwright/test';
import { seedJournal } from './song';

const TRACKS = 12;
async function open(page: Page, more: object = {}, ui: object = {}) {
  const ids = Array.from({ length: TRACKS }, (_, i) => `t${i}`);
  const project = {
    schemaVersion: 3, id: 'e2e', name: 'Large song', tonic: 0, mode: 'major', genre: 'pop', mood: 'happy', complexity: 'standard', length: 4, bpm: 120, timeSig: { num: 4, den: 4 },
    tracks: ids.map((id, i) => ({ id, name: `Track ${i + 1}`, instrument: 'piano', volume: 0.8, pan: 0, mute: false, solo: false, clef: 'treble' })),
    sections: [{ id: 's0', name: 'Verse', repeat: 8, bars: 2, chords: [{ id: 'c0', root: 0, quality: '', beats: 8 }], notes: Object.fromEntries(ids.map((t) => [t, [{ id: `n${t}`, pitch: 60, start: 0, dur: 1920, vel: 90 }]])) }],
    activeSection: 0, notes: '', folder: '', favourite: false, createdAt: 1, updatedAt: Date.now(), ...more,
  };
  await page.addInitScript(([p, w]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', p); localStorage.setItem('stagewrite3:current', 'e2e'); localStorage.setItem('sw3:workspace', w);
  }, [seedJournal(project), JSON.stringify({ mode: 'studio', split: 0.45, editor: 'mixer', inspectorOpen: false, ...ui })] as const);
  await page.goto('/');
  await expect(page.locator('.arr-ruler')).toBeVisible();
}
const play = (page: Page) => page.getByRole('button', { name: 'Play', exact: true }).first().click();
const stop = (page: Page) => page.getByRole('button', { name: 'Stop', exact: true }).first().click();

/** Counts the drawings of every canvas, and what is written to the page. */
const spy = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { drawn: Map<Element, number>; written: string[] };
  w.drawn = new Map(); w.written = [];
  const clear = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function (...a) { w.drawn.set(this.canvas, (w.drawn.get(this.canvas) ?? 0) + 1); clear.apply(this, a); };
});
const meters = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { drawn: Map<Element, number> }, box = document.querySelector('.mixer')!.getBoundingClientRect();
  const all = [...document.querySelectorAll('.mixer .vu canvas')].map((c) => { const r = c.getBoundingClientRect(); return { seen: r.right > box.left && r.left < box.right, drawn: w.drawn.get(c) ?? 0 }; });
  return { seen: all.filter((m) => m.seen).map((m) => m.drawn), unseen: all.filter((m) => !m.seen).map((m) => m.drawn) };
});

test('playing draws the meters that are in view, and does not have the page styled or laid out again', async ({ page }) => {
  await spy(page);
  await open(page);
  await play(page);
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const w = window as unknown as { drawn: Map<Element, number>; written: string[] };
    w.drawn.clear();
    new MutationObserver((list) => { for (const m of list) { const e = m.target.nodeType === 3 ? m.target.parentElement! : m.target as Element; if (e.closest('.vu, .arr-playhead, .meter, .lcd-position, .clip-light')) w.written.push(`${m.type} ${m.attributeName ?? ''} ${e.className}`); } })
      .observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  await page.waitForTimeout(1500);
  const { seen, unseen } = await meters(page), written = await page.evaluate(() => (window as unknown as { written: string[] }).written);
  expect(seen.length).toBeGreaterThan(2); expect(unseen.length).toBeGreaterThan(2);
  // Some channels are silent, and one may be behind the master.
  expect(seen.filter((n) => n > 5).length).toBeGreaterThan(2);
  expect(Math.max(...unseen)).toBe(0);
  // The line of the playhead is put right now and then; in between the browser moves it. The clip lights change only with their number.
  expect(written.filter((s) => s.includes('arr-playhead')).length).toBeLessThan(12);
  expect(written.filter((s) => !s.includes('arr-playhead') && !s.includes('aria-disabled'))).toEqual([]);
});

test('a strip that comes into view shows its level, and after Stop the meters come to rest', async ({ page }) => {
  await spy(page);
  await open(page);
  await play(page);
  await page.waitForTimeout(500);
  const last = page.locator('.mixer .strip').filter({ hasText: 'Track 12' }).locator('.vu canvas');
  await last.scrollIntoViewIfNeeded();
  const lit = () => last.evaluate((c: HTMLCanvasElement) => (c.width && c.height ? c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.filter((v, i) => i % 4 === 3 && v > 0).length : 0));
  await expect.poll(lit).toBeGreaterThan(20);
  await stop(page);
  await expect.poll(lit, { timeout: 8000 }).toBe(0);
  const count = () => page.evaluate(() => [...(window as unknown as { drawn: Map<Element, number> }).drawn.values()].reduce((a, b) => a + b, 0));
  await page.waitForTimeout(1500);
  const before = await count();
  await page.waitForTimeout(700);
  expect(await count()).toBe(before);
});

test('the playhead runs with the song and stays where it was stopped', async ({ page }) => {
  await open(page);
  const x = async () => (await page.getByTestId('playhead').boundingBox())!.x;
  // Place of the line and the time on the counter, read in one go.
  const read = () => page.evaluate(() => ({ x: document.querySelector('.arr-playhead')!.getBoundingClientRect().x, s: Number(document.querySelector('.lcd-position .lcd-small')!.textContent!.split(':')[1]) }));
  await play(page);
  await page.waitForTimeout(900);
  const a = await read(); await page.waitForTimeout(1200); const b = await read(); await page.waitForTimeout(1900); const c = await read();
  const early = (b.x - a.x) / (b.s - a.s), late = (c.x - b.x) / (c.s - b.s);
  expect(b.x).toBeGreaterThan(a.x + 10);
  expect(Math.abs(early / late - 1)).toBeLessThan(0.25);
  await stop(page);
  const at = await x(); await page.waitForTimeout(600);
  expect(Math.abs((await x()) - at)).toBeLessThan(0.5);
  expect(at).toBeGreaterThanOrEqual(c.x - 1);
  await page.keyboard.press('Home');
  await expect.poll(x).toBeLessThan(a.x);
});

test('the playhead goes back with the loop', async ({ page }) => {
  await open(page, { playback: { loop: true }, sections: [{ id: 's0', name: 'Verse', repeat: 1, bars: 1, chords: [{ id: 'c0', root: 0, quality: '', beats: 4 }], notes: { t0: [{ id: 'n', pitch: 60, start: 0, dur: 480, vel: 90 }] } }] });
  const start = (await page.getByTestId('playhead').boundingBox())!.x;
  await play(page);
  const xs = await page.evaluate(() => new Promise<number[]>((done) => { const all: number[] = [], t0 = performance.now(), look = () => { all.push(document.querySelector('.arr-playhead')!.getBoundingClientRect().x); if (performance.now() - t0 < 5500) requestAnimationFrame(look); else done(all); }; look(); }));
  const back = xs.filter((x, i) => i && x < xs[i - 1] - 20);
  expect(back.length).toBeGreaterThanOrEqual(2);
  for (const x of back) expect(Math.abs(x - start)).toBeLessThan(25);
});
