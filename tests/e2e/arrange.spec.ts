import { expect, test, type Page } from '@playwright/test';
import { seedJournal, storedSong } from './song';

interface Seed { sections?: number; tracks?: string[]; repeat?: number; ts?: { num: number; den: number } }

/** Open a song by way of the crash journal, the only store that can be written before the app starts. */
async function open(page: Page, { sections = 3, tracks = ['Lead', 'Pad'], repeat = 1, ts = { num: 4, den: 4 } }: Seed = {}, ui: object = {}) {
  const names = ['Intro', 'Verse', 'Chorus'];
  const project = {
    schemaVersion: 3, id: 'e2e', name: 'Test song', tonic: 0, mode: 'major', genre: 'pop', mood: 'happy', complexity: 'standard', length: 4, bpm: 240, timeSig: ts,
    tracks: tracks.map((name, i) => ({ id: `t${i}`, name, instrument: 'piano', volume: 0.8, pan: 0, mute: false, solo: false, clef: 'treble' })),
    sections: Array.from({ length: sections }, (_, i) => ({
      id: `s${i}`, name: names[i] ?? `Part ${i + 1}`, repeat: i === 1 ? repeat : 1, bars: 4, chords: [{ id: `c${i}`, root: 0, quality: '', beats: 8 }, { id: `d${i}`, root: 7, quality: '', beats: 8 }],
      notes: { t0: [{ id: `n${i}`, pitch: 60 + i, start: 0, dur: 960, vel: 90 }] },
    })),
    activeSection: 0, notes: '', folder: '', favourite: false, createdAt: 1, updatedAt: Date.now(),
  };
  await page.addInitScript(([p, u]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', p);
    localStorage.setItem('stagewrite3:current', 'e2e');
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.55, editor: 'mixer', ...(u as object) }));
  }, [seedJournal(project), ui] as const);
  await page.goto('/');
  await expect(page.locator('.transport')).toBeVisible();
}
const sectionNames = (page: Page) => page.locator('.arr-section-name > span').allTextContents();
const headers = (page: Page) => page.locator('.arr-head-name > span:first-child').allTextContents();
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).first();
const position = (page: Page) => page.locator('.lcd-position .lcd-big');

test.describe('arrangement', () => {
  test('selects, opens and shows repeats of sections', async ({ page }) => {
    await open(page, { repeat: 2 });
    await expect(page.locator('.arr-lane').nth(3).locator('.arr-region')).toHaveCount(4);
    await expect(page.locator('.arr-lane').nth(3).locator('.arr-region.ghost')).toHaveCount(1);
    await page.getByRole('gridcell', { name: /^Lead, Chorus/ }).click();
    await expect(page.locator('.arr-section.active')).toContainText('Chorus');
    await expect(page.locator('.arr-head.selected')).toContainText('Lead');
    await expect(undo(page)).toBeDisabled();
    await page.getByRole('gridcell', { name: /^Lead, Chorus/ }).dblclick();
    await expect(page.getByRole('tab', { name: 'Piano roll' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('gridcell', { name: /^Drums, Intro/ }).dblclick();
    await expect(page.getByRole('tab', { name: 'Drums' })).toHaveAttribute('aria-selected', 'true');
  });

  test('works from the keyboard', async ({ page }) => {
    await open(page);
    await page.getByRole('grid').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.arr-section.active')).toContainText('Verse');
    await expect(page.locator('.arr-head.selected')).toContainText('Pad');
    await page.keyboard.press('F2');
    await page.getByLabel('Section name').last().fill('Second verse');
    await page.keyboard.press('Enter');
    expect(await sectionNames(page)).toEqual(['Intro', 'Second verse', 'Chorus']);
    await page.keyboard.press('Alt+ArrowLeft');
    expect(await sectionNames(page)).toEqual(['Second verse', 'Intro', 'Chorus']);
  });

  test('leaves word editing keys alone while a name is being typed', async ({ page }) => {
    await open(page);
    await page.locator('[data-section="1"] .arr-section-name').dblclick();
    const field = page.getByLabel('Section name').last();
    await field.press('Alt+Backspace');
    await field.press('Alt+ArrowLeft');
    await page.keyboard.press('Escape');
    expect(await sectionNames(page)).toEqual(['Intro', 'Verse', 'Chorus']);
    await page.getByLabel('Song name').press('Alt+Backspace');
    await expect(page.locator('.arr-section')).toHaveCount(3);
  });

  test('takes Option shortcuts as a Mac sends them', async ({ page }) => {
    await open(page);
    await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '\u00ae', code: 'KeyR', altKey: true, bubbles: true })));
    await expect(page.getByRole('button', { name: 'Intro, plays 2 times' })).toBeVisible();
  });

  test('reorders sections by dragging, as one undo step', async ({ page }) => {
    await open(page);
    const from = (await page.locator('[data-section="0"] .arr-section-name').boundingBox())!;
    const to = (await page.locator('[data-section="2"].arr-section').boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width - 20, from.y + 10, { steps: 6 });
    await expect(page.locator('.arr-drop')).toBeVisible();
    await page.mouse.up();
    expect(await sectionNames(page)).toEqual(['Verse', 'Chorus', 'Intro']);
    await undo(page).click();
    expect(await sectionNames(page)).toEqual(['Intro', 'Verse', 'Chorus']);
    await expect(undo(page)).toBeDisabled();
  });

  test('repeats a section by pulling its edge', async ({ page }) => {
    await open(page);
    await page.locator('.arr-section').last().hover();
    const box = (await page.locator('.arr-section').last().boundingBox())!;
    await page.mouse.move(box.x + box.width - 4, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 2, box.y + 12, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Chorus, plays 2 times' })).toBeVisible();
    await undo(page).click();
    await expect(undo(page)).toBeDisabled();
  });

  test('deletes a section with undo, and leaves an empty one in place of the last', async ({ page }) => {
    await open(page, { sections: 2 });
    await page.locator('[data-section="1"] .arr-section-name').click();
    await page.keyboard.press('Alt+Backspace');
    expect(await sectionNames(page)).toEqual(['Intro']);
    await page.locator('.toast button').click();
    expect(await sectionNames(page)).toEqual(['Intro', 'Verse']);
    await page.keyboard.press('Alt+Backspace');
    await expect(page.locator('.arr-section')).toHaveCount(1);
    await page.keyboard.press('Alt+Backspace');
    expect(await sectionNames(page)).toEqual(['Section 1']);
    await page.locator('.toast button').last().click();
    expect(await sectionNames(page)).toEqual(['Intro']);
  });

  test('sets exact repeats and length', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Intro menu' }).click();
    await page.getByRole('menuitem', { name: /Length, metre and key/ }).click();
    await page.getByLabel('Shortest length in bars').click();
    await page.keyboard.type('6');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Lasts 6 bars.')).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
  });

  test('adds, renames, moves, duplicates and deletes tracks', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Add track' }).click();
    await page.getByRole('menuitem', { name: 'Instrument', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Ukulele' }).click();
    expect(await headers(page)).toEqual(['Chords', 'Bass', 'Drums', 'Lead', 'Pad', 'Ukulele']);
    await page.locator('[data-channel="t0"] .arr-head-name').dblclick();
    await page.getByLabel('Track name').fill('Voice');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Voice menu' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate with notes' }).click();
    await expect(page.getByRole('gridcell', { name: 'Voice copy, Intro, 1 notes' })).toBeVisible();
    await page.getByRole('button', { name: 'Voice menu' }).click();
    await page.getByRole('menuitem', { name: /Move down/ }).click();
    expect((await headers(page)).slice(3)).toEqual(['Voice copy', 'Voice', 'Pad', 'Ukulele']);
    await page.getByRole('button', { name: 'Voice menu' }).click();
    await page.getByRole('menuitem', { name: 'Delete track' }).click();
    expect((await headers(page)).slice(3)).toEqual(['Voice copy', 'Pad', 'Ukulele']);
    await page.locator('.toast button').click();
    await expect(page.getByRole('gridcell', { name: 'Voice, Intro, 1 notes' })).toBeVisible();
  });

  test('drags a track to another place', async ({ page }) => {
    await open(page, { tracks: ['A', 'B', 'C'] });
    const a = (await page.locator('.arr-head[data-channel="t0"]').boundingBox())!;
    const c = (await page.locator('.arr-head[data-channel="t2"]').boundingBox())!;
    await page.mouse.move(a.x + 30, a.y + 10);
    await page.mouse.down();
    await page.mouse.move(a.x + 30, c.y + c.height - 4, { steps: 6 });
    await page.mouse.up();
    expect((await headers(page)).slice(3)).toEqual(['B', 'C', 'A']);
  });

  test('seeks, sets a loop, and survives the song shrinking past it', async ({ page }) => {
    await open(page);
    const ruler = (await page.locator('.arr-ruler').boundingBox())!;
    const third = (await page.locator('[data-section="2"].arr-section').boundingBox())!;
    await page.mouse.click(third.x + 2, ruler.y + ruler.height - 4);
    await expect(position(page)).toHaveText(/9\.1\.1/);
    await page.mouse.move(third.x + 1, ruler.y + 5);
    await page.mouse.down();
    await page.mouse.move(third.x + third.width - 2, ruler.y + 5, { steps: 5 });
    await page.mouse.up();
    const loop = page.getByTestId('loop-region');
    await expect(loop).toHaveClass(/on/);
    const box = (await loop.boundingBox())!;
    expect(Math.abs(box.x - third.x)).toBeLessThan(3);
    // The end handle shortens it.
    await page.mouse.move(box.x + box.width - 3, box.y + 4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 4, { steps: 4 });
    await page.mouse.up();
    expect((await loop.boundingBox())!.width).toBeLessThan(box.width * 0.7);

    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await page.locator('[data-section="2"] .arr-section-name').click();
    await page.keyboard.press('Alt+Backspace');
    await expect(loop).toHaveCount(0);
    // The playhead is not left behind, past the new end of the song.
    await expect(position(page)).toHaveText(/ [1-8]\./);
    await page.locator('.toast button').click();
    await expect(loop).toHaveCount(1);
  });

  test('keeps playing while sections and tracks change', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(position(page)).not.toHaveText(/ 1\.1\.1/);
    await page.keyboard.press('Alt+ArrowRight');
    await page.getByRole('button', { name: 'Lead menu' }).click();
    await page.getByRole('menuitem', { name: 'Delete track' }).click();
    const before = await position(page).textContent();
    await expect(position(page)).not.toHaveText(before!);
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('zooms around the pointer, fits the song and stays fast to scroll with 64 sections', async ({ page }) => {
    await open(page, { sections: 64, tracks: Array.from({ length: 24 }, (_, i) => `T${i}`) });
    await expect(page.getByRole('button', { name: 'Add section' })).toBeDisabled();
    const drawn = await page.locator('.arr-region').count();
    expect(drawn).toBeLessThan(900);
    const scroll = page.getByTestId('arrange-scroll');
    const box = (await scroll.boundingBox())!;
    await page.mouse.move(box.x + 700, box.y + 150);
    const width = () => scroll.evaluate((el) => el.scrollWidth);
    const before = await width();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -50);
    await page.keyboard.up('Control');
    await expect.poll(width).toBeGreaterThan(before);
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    await expect.poll(() => scroll.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  });

  test('counts bars in the song metre', async ({ page }) => {
    await open(page, { ts: { num: 7, den: 8 } });
    await page.keyboard.press('.');
    await expect(position(page)).toHaveText(/2\.1\.1/);
    const second = await page.locator('.arr-bar').nth(1).boundingBox();
    const head = await page.getByTestId('playhead').boundingBox();
    expect(Math.abs(head!.x - second!.x)).toBeLessThan(3);
  });
});

test.describe('mixer', () => {
  test('moves a fader in one undo step and resets it', async ({ page }) => {
    await open(page);
    const strip = page.locator('.strip[data-channel="t0"]');
    const fader = strip.getByRole('slider', { name: 'Lead volume' });
    await expect(fader).toHaveAttribute('aria-valuetext', '-1.9 dB');
    const cap = (await fader.locator('.fader-cap').boundingBox())!;
    await page.mouse.move(cap.x + cap.width / 2, cap.y + cap.height / 2);
    await page.mouse.down();
    await page.mouse.move(cap.x + 5, cap.y + 40, { steps: 3 });
    await page.waitForTimeout(1400);
    await page.mouse.move(cap.x + 5, cap.y + 70, { steps: 3 });
    await page.mouse.up();
    await expect(fader).not.toHaveAttribute('aria-valuetext', '-1.9 dB');
    await undo(page).click();
    await expect(fader).toHaveAttribute('aria-valuetext', '-1.9 dB');
    await expect(undo(page)).toBeDisabled();
    await fader.focus();
    await page.keyboard.press('ArrowDown');
    await expect(fader).toHaveAttribute('aria-valuetext', '-2.5 dB');
    await fader.locator('.fader-cap').dblclick();
    await expect(fader).toHaveAttribute('aria-valuetext', '-1.9 dB');
    const pan = strip.getByRole('slider', { name: 'Lead pan' });
    await pan.focus();
    await page.keyboard.press('End');
    await expect(pan).toHaveAttribute('aria-valuetext', '50 right');
    await expect(page.locator('.strip[data-channel="bass"]').getByRole('slider', { name: 'Bass pan' })).toBeVisible();
  });

  test('mutes and solos the same channel everywhere, and keeps the master level', async ({ page }) => {
    await open(page);
    await page.locator('.strip[data-channel="drums"]').getByRole('button', { name: 'Mute Drums' }).click();
    await expect(page.locator('.arr-head[data-channel="drums"]').getByRole('button', { name: 'Mute Drums' })).toHaveAttribute('aria-pressed', 'true');
    const master = page.getByRole('slider', { name: 'Master volume' });
    await master.focus();
    await page.keyboard.press('End');
    await expect(master).toHaveAttribute('aria-valuetext', '0.0 dB');
    // It belongs to the song: undo takes it back, and it is stored with the song.
    await undo(page).click();
    await expect(master).not.toHaveAttribute('aria-valuetext', '0.0 dB');
    await master.focus();
    await page.keyboard.press('End');
    await expect.poll(async () => (await storedSong<{ master: { volume: number } }>(page)).master.volume).toBe(1);
    // The level of this device is another control, and it leaves the song alone.
    const monitor = page.getByRole('slider', { name: 'Monitor level, this device only' });
    await monitor.focus();
    await page.keyboard.press('Home');
    await page.reload();
    await expect(master).toHaveAttribute('aria-valuetext', '0.0 dB');
    await expect(monitor).not.toHaveAttribute('aria-valuetext', '0.0 dB');
    expect((await storedSong<{ master: { volume: number } }>(page)).master.volume).toBe(1);
  });
});

test.describe('drums', () => {
  test('paints a run of steps in one undo step', async ({ page }) => {
    await open(page, {}, { editor: 'drums', split: 0.3 });
    const step = (n: number) => page.getByRole('button', { name: `Tom, step ${n}`, exact: true });
    const a = (await step(3).boundingBox())!, b = (await step(8).boundingBox())!;
    await page.mouse.move(a.x + 5, a.y + 8);
    await page.mouse.down();
    await page.mouse.move(b.x + 5, b.y + 8, { steps: 2 });
    await page.mouse.up();
    for (const n of [3, 4, 5, 6, 7, 8]) await expect(step(n)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Beat', { exact: true })).toHaveValue('custom');
    await undo(page).click();
    await expect(step(5)).toHaveAttribute('aria-pressed', 'false');
    await expect(undo(page)).toBeDisabled();
    // Space plays the song from here, so it is Enter that turns a step on.
    await step(1).focus();
    await page.keyboard.press('Enter');
    await expect(step(1)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(step(2)).toBeFocused();
  });

  test('follows the metre and edits one voice from its menu', async ({ page }) => {
    await open(page, { ts: { num: 6, den: 8 } }, { editor: 'drums', split: 0.3 });
    await expect(page.locator('.step[data-voice="kick"]')).toHaveCount(12);
    await expect(page.locator('.step-beat')).toHaveCount(2);
    await page.getByRole('button', { name: 'Tom menu' }).click();
    await page.getByRole('menuitem', { name: 'Fill every beat', exact: true }).click();
    await expect(page.locator('.step[data-voice="tom"][aria-pressed="true"]')).toHaveCount(2);
    await page.getByLabel('Chord rhythm').selectOption('arp');
    await page.getByLabel('Bass line').selectOption('off');
    await expect(page.getByText('Bass is off')).toBeVisible();
    await page.getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByLabel('Bass line')).toHaveValue('root');
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('arranges, mixes and edits drums by touch', async ({ page }) => {
    await open(page, {}, { pane: 'arrange' });
    await page.getByRole('button', { name: 'Mute Lead' }).tap();
    await expect(page.getByRole('button', { name: 'Mute Lead' })).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-channel="t0"] .arr-head-name').tap();
    await page.getByRole('menuitem', { name: 'Rename' }).tap();
    await page.getByLabel('Track name').fill('Voice');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-channel="t0"]')).toContainText('Voice');
    await page.getByRole('button', { name: 'Band', exact: true }).tap();
    await page.getByRole('tab', { name: 'Drums' }).tap();
    await expect(page.locator('.step[data-voice="kick"]')).toHaveCount(8);
    await page.getByRole('button', { name: 'Beats 3–4' }).tap();
    const step = page.getByRole('button', { name: 'Tom, step 9', exact: true });
    const before = await step.getAttribute('aria-pressed');
    await step.tap();
    await expect(step).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test('zooms with two fingers', async ({ page }) => {
    await open(page, {}, { pane: 'arrange' });
    const scroll = page.getByTestId('arrange-scroll');
    const width = () => scroll.evaluate((el) => el.scrollWidth);
    const before = await width();
    const box = (await scroll.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const fingers = (gap: number) => [-gap, gap].map((d) => ({ x: box.x + 230 + d, y: box.y + 250 }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(30) });
    for (const gap of [45, 60, 80]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(gap) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(width).toBeGreaterThan(before * 1.5);
  });
});
