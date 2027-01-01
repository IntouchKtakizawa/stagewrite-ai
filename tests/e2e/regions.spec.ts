// Regions on the timeline, through the interface of the built app: choosing several, copying, closing gaps, time, slipping, joining and snapping.
import { expect, test, type Page } from '@playwright/test';
import { newClip } from '../../src/state/daw';
import { emptyProject, emptySection, newTrack, type Project } from '../../src/state/project';
import { seedJournal, storedSong } from './song';

const BAR = 1920;
// At 120 a bar is two seconds. The recordings have no files here: nothing below listens to them.
const song = (over: Partial<Project> = {}): Project => ({
  ...emptyProject(), id: 'regions', name: 'Regions', bpm: 120, sections: [{ ...emptySection('Verse', 16), id: 'S' }],
  tracks: [{ ...newTrack('piano', 'Voice'), id: 'v', kind: 'audio' }, { ...newTrack('piano', 'Guitar'), id: 'g', kind: 'audio' }, { ...newTrack('piano', 'Kit'), id: 'k', kind: 'drum' }],
  clips: [['a', 'v', 0], ['b', 'v', 2], ['c', 'g', 1]].map(([id, trackId, bar]) => newClip({ id: `${id}`, trackId: `${trackId}`, name: `${id}`, asset: 'gone', start: Number(bar) * BAR, length: 2 })),
  patterns: [{ id: 'x', name: 'Beat', steps: 16, swing: 0, humanize: 0, lanes: [{ note: 36, steps: [{ at: 0, vel: 100, prob: 1 }] }] }],
  blocks: [{ id: 'd', trackId: 'k', patternId: 'x', start: BAR, length: BAR }], ...over,
});
async function open(page: Page, p = song(), size = { width: 1440, height: 900 }) {
  await page.setViewportSize(size);
  await page.addInitScript((j) => {
    if (sessionStorage.getItem('begun')) return;
    sessionStorage.setItem('begun', '1');
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.6, editor: 'mixer' }));
    localStorage.setItem('stagewrite3:journal', j); localStorage.setItem('stagewrite3:current', 'regions');
  }, seedJournal(p));
  await page.goto('/');
  await expect(page.locator('.arr-clip').first()).toBeVisible();
}
const read = (page: Page) => storedSong<Project>(page);
/** Where everything on a track lies, in bars. */
const at = async (page: Page, track: string) => { const p = await read(page); return [...p.clips, ...p.blocks].filter((x) => x.trackId === track).map((x) => +(x.start / BAR).toFixed(3)).sort((a, b) => a - b); };
const all = async (page: Page) => [await at(page, 'v'), await at(page, 'g'), await at(page, 'k')];
const chosen = (page: Page) => page.locator(':is(.arr-clip, .arr-block)[aria-selected=true]');
const region = (page: Page, id: string) => page.locator(`[data-clip="${id}"], [data-block="${id}"]`);
async function middle(page: Page, id: string) { const r = (await region(page, id).boundingBox())!; return { x: r.x + r.width / 2, y: r.y + r.height / 2, bar: r.width }; }
async function drag(page: Page, from: { x: number; y: number }, dx: number, dy = 0) { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 }); await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 }); await page.mouse.up(); }
/** Put the playhead at a bar with the ruler, which must leave the keys with the timeline. */
async function playhead(page: Page, bar: number) { const a = (await region(page, 'a').boundingBox())!, r = (await page.locator('.arr-ruler').boundingBox())!; await page.mouse.click(a.x + a.width * bar + 1, r.y + r.height - 4); }
const snap = async (page: Page, item: string) => { await page.getByRole('button', { name: /^Snap:/ }).click(); await page.getByRole('menuitem', { name: item, exact: true }).or(page.getByRole('menuitemcheckbox', { name: item, exact: true })).or(page.getByRole('menuitemradio', { name: item, exact: true })).click(); };

test('a rectangle and clicks choose recordings and drum blocks over tracks, and they move together in one step', async ({ page }) => {
  await open(page);
  const b = await middle(page, 'b'), d = await middle(page, 'd');
  // From the empty place behind the last recording back to the drum block.
  await drag(page, { x: b.x + b.bar, y: b.y }, d.x - b.x - b.bar, d.y - b.y);
  await expect(chosen(page)).toHaveCount(3);
  await expect(page.getByRole('group', { name: 'Chosen regions' })).toContainText('3 regions');
  await region(page, 'b').click({ modifiers: ['Shift'] });
  await expect(chosen(page)).toHaveCount(2);
  await region(page, 'b').click({ modifiers: ['ControlOrMeta'] });
  await expect(chosen(page)).toHaveCount(3);
  await drag(page, d, d.bar * 2);
  await expect.poll(() => all(page)).toEqual([[0, 4], [3], [3]]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => all(page)).toEqual([[0, 2], [1], [1]]);
  // A plain click on one of several leaves only that one.
  await region(page, 'c').click();
  await expect(chosen(page)).toHaveCount(1);
});

test('Escape takes a rectangle and a drag back', async ({ page }) => {
  await open(page);
  const a = await middle(page, 'a'), b = await middle(page, 'b');
  await region(page, 'a').click();
  await page.mouse.move(b.x + b.bar, b.y); await page.mouse.down(); await page.mouse.move(b.x, b.y + 5, { steps: 5 });
  await expect(page.locator('.arr-marquee')).toBeVisible();
  await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(page.locator('.arr-marquee')).toHaveCount(0);
  await expect(region(page, 'a')).toHaveAttribute('aria-selected', 'true');
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + a.bar * 4, a.y, { steps: 5 });
  await page.keyboard.press('Escape'); await page.mouse.up();
  expect(await at(page, 'v')).toEqual([0, 2]);
});

test('copy, cut and paste at the playhead, duplicate and delete with the keys, each one undo', async ({ page }) => {
  await open(page);
  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(chosen(page)).toHaveCount(4);
  await page.keyboard.press('ControlOrMeta+c');
  await playhead(page, 5);
  await expect(page.locator('.arr-lanes')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(() => all(page)).toEqual([[0, 2, 5, 7], [1, 6], [1, 6]]);
  // The playhead went on, so the next one follows.
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(() => at(page, 'v')).toEqual([0, 2, 5, 7, 8, 10]);
  await page.keyboard.press('ControlOrMeta+z'); await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => all(page)).toEqual([[0, 2], [1], [1]]);
  await region(page, 'c').click(); await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(() => at(page, 'g')).toEqual([1, 2]);
  await page.keyboard.press('ControlOrMeta+x');
  await expect.poll(() => at(page, 'g')).toEqual([1]);
  await page.keyboard.press('ControlOrMeta+Shift+v');
  await expect.poll(() => at(page, 'g')).toEqual([1, 2]);
  await page.keyboard.press('Delete');
  await expect.poll(() => at(page, 'g')).toEqual([1]);
});

test('deleting can close the gap on one track, or on every track', async ({ page }) => {
  await open(page);
  await region(page, 'a').click(); await page.locator('.arr-lanes').focus();
  await page.keyboard.press('Shift+Backspace');
  await expect.poll(() => all(page)).toEqual([[1], [1], [1]]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => all(page)).toEqual([[0, 2], [1], [1]]);
  await region(page, 'a').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close the gap' }).click();
  await page.getByRole('menuitem', { name: 'Take out this time on every track' }).click();
  await expect.poll(() => all(page)).toEqual([[1], [0], [0]]);
  await expect.poll(async () => (await read(page)).sections.map((s) => s.bars)).toEqual([15]);
});

test('time is cut out of the loop region and put into it, for sections, recordings, drums and automation', async ({ page }) => {
  await open(page, song({ automation: [{ id: 'l', channel: 'v', target: 'volume', on: true, points: [{ id: 'p', tick: 4 * BAR, value: 0.5, curve: 'hold' }] }] }));
  // The loop region is drawn in the ruler over bar 2.
  const a = (await region(page, 'a').boundingBox())!, r = (await page.locator('.arr-ruler').boundingBox())!;
  await page.locator('.arr-lanes').focus();
  await drag(page, { x: a.x + a.width + 2, y: r.y + 5 }, a.width - 4);
  await page.keyboard.press('Alt+Shift+x');
  await expect.poll(() => all(page)).toEqual([[0, 1], [], []]);
  await expect.poll(async () => { const p = await read(page); return [p.sections[0].bars, p.automation[0].points.at(-1)!.tick / BAR]; }).toEqual([15, 3]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => all(page)).toEqual([[0, 2], [1], [1]]);
  await drag(page, { x: a.x + a.width + 2, y: r.y + 5 }, a.width - 4);
  await page.keyboard.press('Alt+Shift+i');
  await expect.poll(() => all(page)).toEqual([[0, 3], [2], [2]]);
  await expect.poll(async () => (await read(page)).sections.reduce((n, s) => n + s.bars, 0)).toBe(17);
});

test('the grid is what was chosen, regions can keep their distance from it, and the choice is remembered', async ({ page }) => {
  await open(page);
  const lanes = page.locator('.arr-lanes');
  await snap(page, 'Bar');
  await drag(page, await middle(page, 'c'), (await middle(page, 'c')).bar * 0.7);
  await expect.poll(() => at(page, 'g')).toEqual([2]);
  await snap(page, '1/8 triplet');
  await lanes.focus(); await region(page, 'c').click(); await lanes.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await read(page)).clips.find((c) => c.id === 'c')!.start).toBe(2 * BAR + 160);
  await snap(page, 'Bar'); await snap(page, 'Keep the distance from the grid');
  await drag(page, await middle(page, 'c'), (await middle(page, 'c')).bar);
  await expect.poll(async () => (await read(page)).clips.find((c) => c.id === 'c')!.start).toBe(3 * BAR + 160);
  await lanes.focus();
  await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft');
  await expect.poll(async () => (await read(page)).clips.find((c) => c.id === 'c')!.start).toBe(3 * BAR + 150);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Snap: Bar' })).toBeVisible();
});

test('recordings that are moved over each other fade into each other, unless that is off', async ({ page }) => {
  await open(page);
  const fades = async () => (await read(page)).clips.filter((c) => c.trackId === 'v').map((c) => [+c.fadeIn.toFixed(2), +c.fadeOut.toFixed(2)]);
  await snap(page, 'Beat');
  await drag(page, await middle(page, 'b'), -(await middle(page, 'b')).bar * 1.5);
  await expect.poll(fades).toEqual([[0, 1], [1, 0]]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(fades).toEqual([[0, 0], [0, 0]]);
  await snap(page, 'Crossfade where recordings overlap');
  await drag(page, await middle(page, 'b'), -(await middle(page, 'b')).bar * 1.5);
  await expect.poll(() => at(page, 'v')).toEqual([0, 0.5]);
  expect(await fades()).toEqual([[0, 0], [0, 0]]);
});

test('the next and the previous marker', async ({ page }) => {
  await open(page, song({ markers: [{ id: 'm', tick: 2 * BAR, name: 'Two' }, { id: 'n', tick: 6 * BAR, name: 'Six' }] }));
  // Pasting shows where the playhead stands.
  await region(page, 'c').click(); await page.locator('.arr-lanes').focus();
  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('Alt+w'); await page.keyboard.press('Alt+w'); await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(() => at(page, 'g')).toEqual([1, 6]);
  await page.keyboard.press('Alt+q'); await page.keyboard.press('Alt+q'); await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(() => at(page, 'g')).toEqual([1, 2, 6]);
});

test('the keys of notes stay with the piano roll while it has the focus', async ({ page }) => {
  await open(page, song({ tracks: [...song().tracks, { ...newTrack('piano', 'Keys'), id: 'p' }], sections: [{ ...emptySection('Verse', 16), id: 'S', notes: { p: [{ id: 'n1', pitch: 60, start: 0, dur: 480, vel: 90 }] } }] }));
  await region(page, 'a').click();
  await page.locator('.arr-head[aria-label="Keys"]').click({ position: { x: 20, y: 12 } });
  await page.getByRole('tab', { name: 'Piano roll' }).click();
  await page.getByRole('application').focus();
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Delete');
  await expect.poll(async () => (await read(page)).sections[0].notes.p?.length ?? 0).toBe(0);
  expect(await all(page)).toEqual([[0, 2], [1], [1]]);
  // With no note chosen the same keys still do not reach the region that is chosen above.
  await region(page, 'a').click(); await page.locator('.arr-head[aria-label="Keys"]').click({ position: { x: 20, y: 12 } }); await page.getByRole('application').focus();
  await expect(region(page, 'a')).toHaveAttribute('aria-selected', 'true');
  for (const k of ['ControlOrMeta+x', 'ControlOrMeta+d', 'Shift+Backspace', 'Delete']) await page.keyboard.press(k);
  await page.waitForTimeout(400);
  expect(await all(page)).toEqual([[0, 2], [1], [1]]);
});

test.describe('with real sound', () => {
  function tone(seconds: number, hz: number): Buffer {
    const rate = 44100, n = Math.round(seconds * rate), b = Buffer.alloc(44 + n * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 12000), 44 + i * 2);
    return b;
  }
  async function bring(page: Page) {
    await open(page);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Add track' }).first().click();
    await page.getByRole('menuitem', { name: 'Audio from files…' }).click();
    await (await chooser).setFiles([{ name: 'take.wav', mimeType: 'audio/wav', buffer: tone(4, 220) }]);
    await expect(page.locator('.arr-clip')).toHaveCount(4);
    await expect.poll(async () => (await read(page)).clips.length).toBe(4);
    const c = (await read(page)).clips.at(-1)!;
    await expect(region(page, c.id).locator('path').first()).toBeAttached();
    return c;
  }
  const mine = async (page: Page, trackId: string) => (await read(page)).clips.filter((c) => c.trackId === trackId);

  test('the sound slips inside a region, with the pointer and with the keys', async ({ page }) => {
    const c = await bring(page), one = async () => (await mine(page, c.trackId))[0];
    const r = (await region(page, c.id).boundingBox())!;
    // Without sound beyond its edges there is nothing to slip, so both edges are trimmed first.
    await page.mouse.move(r.x + 3, r.y + r.height - 6); await page.mouse.down(); await page.mouse.move(r.x + r.width / 2, r.y + r.height - 6, { steps: 6 }); await page.mouse.up();
    await expect.poll(async () => (await one()).offset).toBeGreaterThan(0.5);
    const before = await one(), at = (await region(page, c.id).boundingBox())!;
    await page.keyboard.down('Alt'); await page.keyboard.down('Shift');
    await drag(page, { x: at.x + at.width / 2, y: at.y + at.height / 2 }, 30);
    await page.keyboard.up('Shift'); await page.keyboard.up('Alt');
    await expect.poll(async () => (await one()).offset).toBeLessThan(before.offset);
    const slid = await one();
    expect({ ...slid, offset: 0 }).toEqual({ ...before, offset: 0 });
    await page.locator('.arr-lanes').focus();
    await page.keyboard.press('Alt+Shift+ArrowLeft');
    await expect.poll(async () => +((await one()).offset - slid.offset).toFixed(4)).toBe(0.01);
  });

  test('joining makes one recording and keeps the file it came from', async ({ page }) => {
    const c = await bring(page);
    await region(page, c.id).click(); await page.locator('.arr-lanes').focus();
    await page.keyboard.press('ControlOrMeta+d');
    await expect.poll(async () => (await mine(page, c.trackId)).length).toBe(2);
    await region(page, c.id).click({ modifiers: ['Shift'] });
    await page.locator('.arr-lanes').focus();
    await page.keyboard.press('Alt+Shift+j');
    await expect.poll(async () => (await mine(page, c.trackId)).map((x) => +x.length.toFixed(2))).toEqual([8]);
    const [made] = await mine(page, c.trackId);
    expect(made.asset).not.toBe(c.asset);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await mine(page, c.trackId)).map((x) => x.asset)).toEqual([c.asset, c.asset]);
    // Its file is still here: the waveform is read again after a reload.
    await page.waitForTimeout(1200); await page.reload();
    await expect(region(page, c.id).locator('path').first()).toBeAttached();
  });
});

test('with a finger: the Select tool chooses by tapping, and the bar has the actions', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 820, height: 1100 } }), page = await context.newPage();
  await open(page, song(), { width: 820, height: 1100 });
  // The controls in the corner keep clear of each other.
  const corner = await Promise.all((await page.locator('.arr-corner button').all()).map(async (b) => (await b.boundingBox())!));
  corner.forEach((a, i) => corner.slice(i + 1).forEach((b) => expect(a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5).toBe(true)));
  await page.screenshot({ path: test.info().outputPath('corner.png') });
  await snap(page, 'Drag selects with a rectangle');
  await region(page, 'a').tap(); await region(page, 'c').tap();
  await expect(chosen(page)).toHaveCount(2);
  await region(page, 'a').tap();
  await expect(chosen(page)).toHaveCount(1);
  await region(page, 'd').tap();
  const bar = page.getByRole('group', { name: 'Chosen regions' });
  for (const b of await bar.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await bar.getByRole('button', { name: 'What to do with the chosen regions' }).tap();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).tap();
  await expect.poll(() => all(page)).toEqual([[0, 2], [], []]);
  await context.close();
});
