// Several tracks at once, folders, hidden tracks, what a new track is for, and what a channel does before its effects.
import { devices, expect, test, type Page } from '@playwright/test';
import { seedJournal, storedSong } from './song';
import { axe, openStudio, weakControls } from './studio';

interface Song {
  tracks: { id: string; name: string; mute: boolean; volume: number; colour?: number; kind?: string }[]; band?: string[]; order?: string[];
  looks: Record<string, { hidden?: boolean; stack?: string; icon?: string }>; stacks: { id: string; name: string; closed: boolean; bus?: string }[]; buses: { id: string; name: string; mute: boolean }[];
  strips: Record<string, { output: string; trim?: number; invert?: boolean; inserts: { type: string }[] }>; sections: { chords: unknown[] }[]; clips: unknown[]; blocks: unknown[];
}
async function open(page: Page, ui: object = {}, theme = 'light') {
  const project = {
    schemaVersion: 3, id: 'e2e', name: 'Track song', tonic: 0, mode: 'major', genre: 'pop', mood: 'happy', complexity: 'standard', length: 4, bpm: 240, timeSig: { num: 4, den: 4 },
    tracks: ['Lead', 'Pad', 'Violin', 'Bells'].map((name, i) => ({ id: `t${i}`, name, instrument: ['piano', 'pad', 'strings', 'vibraphone'][i], volume: 0.8, pan: 0, mute: false, solo: false, clef: 'treble' })),
    sections: [{ id: 's0', name: 'Verse', repeat: 1, bars: 4, chords: [{ id: 'c0', root: 0, quality: '', beats: 16 }], notes: Object.fromEntries([0, 1, 2, 3].map((t) => [`t${t}`, [{ id: `n${t}`, pitch: 60 + t, start: 0, dur: 1920, vel: 90 }]])) }],
    activeSection: 0, notes: '', folder: '', favourite: false, createdAt: 1, updatedAt: Date.now(),
  };
  await page.addInitScript(([p, u, t]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', p);
    localStorage.setItem('stagewrite3:current', 'e2e');
    localStorage.setItem('sw2:theme', t);
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.62, editor: 'mixer', inspectorOpen: false, ...(u as object) }));
  }, [seedJournal(project), ui, theme] as const);
  await page.goto('/');
  await expect(page.locator('.arr')).toBeVisible();
}
const song = (page: Page) => storedSong<Song>(page);
const head = (page: Page, name: string) => page.locator('.arr-head').filter({ has: page.locator('.arr-head-name', { hasText: new RegExp(`^${name}`) }) });
const nameOf = (page: Page, name: string) => head(page, name).locator('.arr-head-name');
const heads = (page: Page) => page.locator('.arr-head .arr-head-name > span');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).first();
const item = (page: Page, name: string | RegExp) => page.getByRole('menuitem', { name }).or(page.getByRole('menuitemcheckbox', { name })).or(page.getByRole('menuitemradio', { name }));
const actions = async (page: Page, ...path: (string | RegExp)[]) => { await page.getByRole('button', { name: 'What to do with the chosen tracks' }).click(); for (const p of path) await item(page, p).first().click(); };
const menu = async (page: Page, track: string, ...path: (string | RegExp)[]) => { await page.getByRole('button', { name: `${track} menu`, exact: true }).click(); for (const p of path) await item(page, p).first().click(); };
/** Drag the head of a track by mouse, to a place measured in rows of another one. */
async function drag(page: Page, from: string, to: string, part: number) {
  const a = (await nameOf(page, from).boundingBox())!, b = (await head(page, to).boundingBox())!;
  await page.mouse.move(a.x + 20, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 40, b.y + b.height / 2, { steps: 6 });
  await page.mouse.move(b.x + 40, b.y + b.height * part, { steps: 4 });
  await page.mouse.up();
}
const ALL = ['Chords', 'Bass', 'Drums', 'Lead', 'Pad', 'Violin', 'Bells'];
/** For looking at by eye: SHOTS=folder. */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

test('chooses several tracks, and changes them together in one step', async ({ page }) => {
  await open(page);
  await nameOf(page, 'Lead').click();
  await nameOf(page, 'Violin').click({ modifiers: ['Shift'] });
  const chosen = page.getByRole('group', { name: 'Chosen tracks' });
  await expect(chosen).toContainText('3 tracks');
  await expect(page.locator('.arr-head.picked')).toHaveCount(3);
  // The mixer shows the same choice.
  await expect(page.locator('.strip-name[aria-pressed=true]')).toHaveText(['Lead', 'Pad', 'Violin']);
  await nameOf(page, 'Pad').click({ modifiers: ['ControlOrMeta'] });
  await expect(chosen).toContainText('2 tracks');
  await shot(page, 'chosen');

  await head(page, 'Lead').getByRole('button', { name: 'Mute Lead' }).click();
  await expect.poll(async () => (await song(page)).tracks.map((t) => t.mute)).toEqual([true, false, true, false]);
  await undo(page).click();
  await expect.poll(async () => (await song(page)).tracks.some((t) => t.mute)).toBe(false);

  await actions(page, 'Colour', 'Rose');
  await expect.poll(async () => new Set((await song(page)).tracks.map((t) => t.colour)).size).toBeGreaterThan(1);
  const [lead, , violin] = (await song(page)).tracks;
  expect(lead.colour).toBe(violin.colour);

  await actions(page, 'Duplicate 2 tracks');
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Lead', /^Lead/, 'Pad', 'Violin', /^Violin/, 'Bells']);
  await undo(page).click();
  await expect(heads(page)).toHaveText(ALL);

  // The band and tracks are deleted alike, and come back where they were.
  await nameOf(page, 'Drums').click();
  await nameOf(page, 'Pad').click({ modifiers: ['Shift'] });
  await actions(page, 'Delete 3 tracks');
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Violin', 'Bells']);
  await expect(chosen).toHaveCount(0);
  await page.locator('.toasts').getByRole('button', { name: 'Undo' }).click();
  await expect(heads(page)).toHaveText(ALL);
  await undo(page).click();
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Violin', 'Bells']);
});

test('extends the choice with the keyboard, and drags all of it as one step', async ({ page }) => {
  await open(page);
  await nameOf(page, 'Lead').click();
  await page.locator('.arr [role=grid]').first().focus();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.arr-head.picked')).toHaveCount(2);
  await drag(page, 'Pad', 'Bells', 0.8);
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Violin', 'Bells', 'Lead', 'Pad']);
  await undo(page).click();
  await expect(heads(page)).toHaveText(ALL);
});

test('keeps tracks in a folder that folds, names itself, takes tracks in and lets them out', async ({ page }) => {
  await open(page);
  await nameOf(page, 'Pad').click();
  await nameOf(page, 'Violin').click({ modifiers: ['ControlOrMeta'] });
  await actions(page, 'Folder', 'New folder with one level and effects');
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Lead', 'Folder', 'Pad', 'Violin', 'Bells']);
  await expect.poll(async () => (await song(page)).stacks.length).toBe(1);
  let s = await song(page);
  const bus = s.stacks[0].bus!;
  expect([s.strips.t1.output, s.strips.t2.output]).toEqual([bus, bus]);

  await nameOf(page, 'Folder').dblclick();
  await page.keyboard.type('Soft sounds');
  await page.keyboard.press('Enter');
  await expect.poll(async () => { const x = await song(page); return [x.stacks[0].name, x.buses[0].name]; }).toEqual(['Soft sounds', 'Soft sounds']);

  // In by dragging, and out again past its end.
  await drag(page, 'Bells', 'Pad', 0.2);
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Lead', 'Soft sounds', 'Bells', 'Pad', 'Violin']);
  await expect.poll(async () => (await song(page)).strips.t3?.output).toBe(bus);
  await drag(page, 'Bells', 'Lead', 0.2);
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Bells', 'Lead', 'Soft sounds', 'Pad', 'Violin']);
  await expect.poll(async () => { const x = await song(page); return [x.strips.t3?.output ?? 'master', x.looks.t3?.stack]; }).toEqual(['master', undefined]);
  await shot(page, 'folder');

  await page.locator('.arr').getByRole('button', { name: 'Fold Soft sounds' }).click();
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Bells', 'Lead', 'Soft sounds']);
  await expect(page.locator('.arr-stack-row i')).toHaveCount(2);
  await expect(page.locator('.strip-stack')).toHaveCount(1);
  await expect(page.locator('.strip-name', { hasText: 'Violin' })).toHaveCount(0);
  await shot(page, 'folded');
  // Folding is not an edit, but it is kept.
  await expect.poll(async () => (await song(page)).stacks[0].closed).toBe(true);
  await page.reload();
  await expect(page.locator('.arr').getByRole('button', { name: 'Unfold Soft sounds' })).toBeVisible();

  // A folder is dragged with everything in it.
  await drag(page, 'Soft sounds', 'Chords', 0.2);
  await expect(heads(page)).toHaveText(['Soft sounds', 'Chords', 'Bass', 'Drums', 'Bells', 'Lead']);
  await undo(page).click();
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Bells', 'Lead', 'Soft sounds']);

  await head(page, 'Soft sounds').getByRole('button', { name: 'Mute everything in Soft sounds' }).click();
  await expect.poll(async () => { const x = await song(page); return [x.buses[0].mute, x.tracks.some((t) => t.mute)]; }).toEqual([true, false]);
  await menu(page, 'Soft sounds', 'Delete with its 2 tracks');
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Bells', 'Lead']);
  await expect.poll(async () => { s = await song(page); return [s.stacks, s.buses]; }).toEqual([[], []]);
  await page.locator('.toasts').getByRole('button', { name: 'Undo' }).click();
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Bells', 'Lead', 'Soft sounds']);
  await menu(page, 'Soft sounds', 'Take the folder apart');
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Bells', 'Lead', 'Pad', 'Violin']);
});

test('hides tracks, says how many, and shows them again', async ({ page }) => {
  await open(page);
  await menu(page, 'Pad', 'Hide');
  await expect(heads(page)).toHaveText(ALL.filter((n) => n !== 'Pad'));
  await expect(page.locator('.strip-name', { hasText: /^Pad$/ })).toHaveCount(0);
  await nameOf(page, 'Bass').click();
  await nameOf(page, 'Drums').click({ modifiers: ['ControlOrMeta'] });
  await actions(page, 'Hide');
  await shot(page, 'hidden');
  await page.locator('.arr').getByRole('button', { name: '3 hidden tracks' }).click();
  await item(page, 'Bass').click();
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Lead', 'Violin', 'Bells']);
  expect((await song(page)).tracks).toHaveLength(4);
  // The mixer has the same way back.
  await page.locator('.mixer').getByRole('button', { name: '2 hidden tracks' }).click();
  await item(page, 'Show all').click();
  await expect(heads(page)).toHaveText(ALL);
});

test('says so when every track is hidden, and keeps a soloed one in view', async ({ page }) => {
  await open(page);
  await head(page, 'Lead').getByRole('button', { name: 'Solo Lead' }).click();
  await nameOf(page, 'Chords').click();
  await nameOf(page, 'Bells').click({ modifiers: ['Shift'] });
  await actions(page, 'Hide');
  await expect(heads(page)).toHaveText(['Lead']);
  await head(page, 'Lead').getByRole('button', { name: 'Solo Lead' }).click();
  await expect(page.getByRole('heading', { name: 'All tracks are hidden' })).toBeVisible();
  await page.getByRole('button', { name: 'Show them' }).click();
  await expect(heads(page)).toHaveText(ALL);
});

test('asks what a track is for, and starts it off for that', async ({ page }) => {
  await open(page, { editor: 'chords' });
  await page.getByRole('button', { name: 'Add track' }).first().click();
  await shot(page, 'add');
  await item(page, 'Voice or microphone').click();
  await expect.poll(async () => (await song(page)).tracks.at(-1)).toMatchObject({ name: 'Voice', kind: 'audio' });
  let s = await song(page);
  expect(s.strips[s.tracks.at(-1)!.id].inserts.length).toBeGreaterThan(0);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.toasts').getByRole('button', { name: 'Without effects' }).click();
  await expect.poll(async () => { const x = await song(page); return x.strips[x.tracks.at(-1)!.id]?.inserts.length ?? 0; }).toBe(0);

  for (const name of ['Guitar', 'Bass guitar']) {
    await page.getByRole('button', { name: 'Add track' }).first().click();
    await page.getByRole('menuitem', { name, exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(async () => { const x = await song(page), t = x.tracks.at(-1)!; return [t.name, t.kind, x.strips[t.id]?.inserts.some((i) => i.type.startsWith('amp'))]; }).toEqual([name, 'audio', true]);
  }

  await page.getByRole('button', { name: 'Add track' }).first().click();
  await item(page, 'Drums').click();
  await expect.poll(async () => (await song(page)).tracks.at(-1)).toMatchObject({ kind: 'drum' });
  s = await song(page);
  await page.getByRole('button', { name: 'Add track' }).first().click();
  await item(page, 'Instrument').click();
  await item(page, 'Browse all instruments…').click();
  await expect(page.getByRole('searchbox', { name: /instrument/i }).or(page.getByRole('combobox', { name: /instrument/i })).first()).toBeVisible();
});

test('an empty song asks what to begin with, and plays chords when asked to', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'chords', inspectorOpen: false });
  const empty = page.getByRole('heading', { name: 'What do you want to begin with?' });
  await heads(page).first().click();
  await heads(page).last().click({ modifiers: ['Shift'] });
  await actions(page, /^Delete/);
  await expect(empty).toBeVisible();
  await shot(page, 'empty');
  // A notice that is still fading in has no full contrast yet.
  expect(await axe(page, ['.toasts'])).toEqual([]);
  // A recording that is dropped here makes a track, as anywhere on the timeline.
  const files = await page.evaluateHandle(() => {
    const n = 4800, v = new DataView(new ArrayBuffer(44 + n * 2)), text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 48000, true); v.setUint32(28, 96000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i / 20) * 9000, true);
    const d = new DataTransfer(); d.items.add(new File([v.buffer], 'take.wav', { type: 'audio/wav' })); return d;
  });
  await page.locator('.arr-start').dispatchEvent('drop', { dataTransfer: files });
  await expect.poll(async () => { const s = await song(page); return [s.tracks.length, s.clips.length]; }).toEqual([1, 1]);
  await expect(empty).toHaveCount(0);
  await undo(page).click();
  await expect(empty).toBeVisible();
  await page.getByRole('button', { name: /^Chords, bass and drums/ }).click();
  await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums']);
  expect((await song(page)).sections.some((x) => x.chords.length > 0)).toBe(true);
});

test('sets the input level and polarity of a channel, moves faders together, and draws its icon', async ({ page }) => {
  await open(page, { split: 0.3 });
  const strip = page.getByRole('group', { name: 'Lead', exact: true }).and(page.locator('.strip'));
  if (!(await strip.locator('.strip-input').count())) await page.locator('.mix-bar').getByRole('button', { name: /wide/i }).first().click();
  const trim = strip.getByLabel('Input level of Lead in decibels');
  await trim.fill('-6');
  await trim.press('Enter');
  await strip.getByRole('button', { name: 'Reverse the polarity of Lead' }).click();
  await expect.poll(async () => (await song(page)).strips.t0).toMatchObject({ trim: -6, invert: true });
  await shot(page, 'input');
  await undo(page).click();
  await expect(strip.getByRole('button', { name: 'Reverse the polarity of Lead' })).toHaveAttribute('aria-pressed', 'false');
  await undo(page).click();
  await expect.poll(async () => (await song(page)).strips.t0?.trim ?? 0).toBe(0);

  await strip.locator('.strip-name').click();
  await page.locator('.strip-name', { hasText: 'Pad' }).click({ modifiers: ['Shift'] });
  const fader = strip.getByRole('slider', { name: /volume/i });
  await fader.focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => { const [a, b, c] = (await song(page)).tracks; return a.volume < 0.8 && Math.abs(a.volume - b.volume) < 1e-6 && c.volume === 0.8; }).toBe(true);
  await page.locator('.mixer').getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.arr-head.picked')).toHaveCount(0);

  await menu(page, 'Violin', 'Icon', 'Voice');
  await expect.poll(async () => (await song(page)).looks.t2?.icon).toBe('voice');
});

for (const theme of ['light', 'dark'] as const) {
  test(`folders, chosen tracks and the mixer can be read and reached, ${theme}`, async ({ page }) => {
    await open(page, {}, theme);
    await nameOf(page, 'Pad').click();
    await nameOf(page, 'Violin').click({ modifiers: ['Shift'] });
    await actions(page, 'Folder', 'New folder with one level and effects');
    await menu(page, 'Bells', 'Hide');
    await nameOf(page, 'Lead').click();
    await nameOf(page, 'Pad').click({ modifiers: ['Shift'] });
    await shot(page, `all-${theme}`);
    expect(await axe(page)).toEqual([]);
    expect(await weakControls(page)).toEqual([]);
  });
}

test.describe('by touch', () => {
  const { viewport, hasTouch, isMobile, deviceScaleFactor, userAgent } = devices['Pixel 7'];
  test.use({ viewport, hasTouch, isMobile, deviceScaleFactor, userAgent });
  test('a finger that rests on a track chooses it, and taps add others', async ({ page }) => {
    await open(page, { pane: 'arrange' });
    const hold = async (name: string) => {
      const b = (await nameOf(page, name).boundingBox())!, cdp = await page.context().newCDPSession(page), touchPoints = [{ x: b.x + 25, y: b.y + b.height / 2 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
      await page.waitForTimeout(600);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await hold('Lead');
    const chosen = page.getByRole('group', { name: 'Chosen tracks' });
    await expect(chosen).toContainText('1 track');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await nameOf(page, 'Pad').tap();
    await expect(chosen).toContainText('2 tracks');
    await shot(page, 'phone-chosen');
    for (const b of await chosen.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await actions(page, 'Folder', 'New folder');
    await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Folder', 'Lead', 'Pad', 'Violin', 'Bells']);
    // The first tap chooses it, and the second opens its menu.
    await nameOf(page, 'Violin').tap(); await page.waitForTimeout(400); await nameOf(page, 'Violin').tap();
    await item(page, 'Hide').click();
    await expect(page.getByRole('button', { name: '1 hidden track' })).toBeAttached();
    await shot(page, 'phone-folder');
    expect(await axe(page)).toEqual([]);
    const fold = head(page, 'Folder').getByRole('button', { name: 'Fold Folder' }), box = (await fold.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43.9);
    await fold.tap();
    await expect(heads(page)).toHaveText(['Chords', 'Bass', 'Drums', 'Folder', 'Bells']);
    // Nothing left: the same question, one choice below the other.
    await nameOf(page, 'Folder').tap();
    await item(page, 'Select its 2 tracks').click();
    for (const name of ['Chords', 'Bass', 'Drums', 'Bells']) await nameOf(page, name).tap();
    await actions(page, /^Delete/);
    await page.getByRole('button', { name: '1 hidden track' }).or(page.getByRole('button', { name: 'Show them' })).last().click();
    await expect(heads(page)).toHaveText(['Violin']);
    await nameOf(page, 'Violin').tap();
    await item(page, 'Delete track').click();
    await expect(page.getByRole('heading', { name: 'What do you want to begin with?' })).toBeVisible();
    await shot(page, 'phone-empty');
    expect(await axe(page, ['.toasts'])).toEqual([]);
  });
});
