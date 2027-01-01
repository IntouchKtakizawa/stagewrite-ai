// Blending an effect with its input, and lines for an instrument, a bypass and a mute, in the built app.
import { expect, test, type Page } from '@playwright/test';
import { seedJournal, storedSong } from './song';
import { axe } from './studio';

interface Song { strips: Record<string, { inserts: { id: string; on: boolean; mix?: number }[] }>; automation: { channel: string; target: string; on: boolean; points: { tick: number; value: number; curve: string }[] }[]; tracks: { id: string; mute: boolean; patch?: { params: Record<string, number> } }[] }
const song = (page: Page) => storedSong<Song>(page);
const panel = (page: Page) => page.locator('.fx-panel');
const play = (page: Page) => page.locator('.t-btn.play').click();

async function open(page: Page, level = 'studio', over = {}) {
  const project = {
    schemaVersion: 5, id: 'e2e', name: 'Path', bpm: 120, genre: 'pop', playback: { drumsOn: false },
    tracks: [{ id: 't', name: 'Lead', instrument: 'piano', volume: 0.8, pan: 0, patch: { type: 'synth', preset: 'bass-reese', name: 'Reese', params: {} } }],
    strips: { t: { inserts: [{ id: 'i', type: 'limiter', on: true, params: {} }, { id: 'j', type: 'reverb', on: true, params: {} }], sends: [], output: 'master' } },
    sections: [{ id: 's', name: 'A', repeat: 1, bars: 4, chords: [], notes: { t: [{ id: 'n', pitch: 48, start: 0, dur: 7000, vel: 90 }] } }], createdAt: 1, updatedAt: Date.now(), ...over,
  };
  await page.addInitScript(([p, l]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('stagewrite3:journal', p); localStorage.setItem('stagewrite3:current', 'e2e');
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', level: l, editor: 'mixer', inspectorOpen: true, trackId: 't', insertId: 'i' }));
  }, [seedJournal(project), level] as const);
  await page.goto('/');
  await expect(level === 'simple' ? page.locator('.topbar') : page.locator('.mixer')).toBeVisible();
}
const effect = (page: Page, name: string) => page.locator('.mix-strips').getByRole('button', { name, exact: true }).or(page.locator('.strip .slot-name', { hasText: name })).first().click();

test('an effect is blended with its input, in one step to undo, and only where it has no mix of its own', async ({ page }, info) => {
  await open(page);
  await effect(page, 'Limiter');
  const blend = panel(page).getByRole('slider', { name: 'Blend' });
  await expect(blend).toHaveAttribute('aria-valuetext', /^100/);
  await blend.scrollIntoViewIfNeeded();
  const r = (await blend.boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.down(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2 + 60, { steps: 6 }); await page.mouse.up();
  await expect.poll(async () => (await song(page)).strips.t.inserts[0].mix ?? 1).toBeLessThan(0.9);
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: info.outputPath('blend.png') });
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => 'mix' in (await song(page)).strips.t.inserts[0]).toBe(false);
  await expect(blend).toHaveAttribute('aria-valuetext', /^100/);
  await panel(page).getByRole('button', { name: 'More about this effect' }).click();
  await page.getByRole('menuitem', { name: 'Show automation of' }).click();
  await page.getByRole('menuitem', { name: 'Blend', exact: true }).click();
  await expect(page.getByRole('slider', { name: /^Blend automation of Lead/ })).toBeVisible();
  await effect(page, 'Reverb');
  await expect(panel(page).getByRole('heading', { name: 'Reverb' })).toBeVisible();
  await expect(panel(page).getByRole('slider', { name: 'Blend' })).toHaveCount(0);
});

test('with few controls there is no blend', async ({ page }) => {
  await open(page, 'simple');
  await expect(page.getByText('Lead', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Blend' })).toHaveCount(0);
});

test('mute and bypass are recorded in steps, and their buttons follow the line', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^Automation of all channels/ }).click();
  await page.getByRole('menuitemcheckbox', { name: /^Latch:/ }).click();
  const strip = page.getByRole('group', { name: 'Lead', exact: true }).and(page.locator('.strip')), mute = strip.getByRole('button', { name: 'Mute Lead' }), on = strip.getByRole('button', { name: 'Limiter on' });
  await play(page); await page.waitForTimeout(700);
  await mute.click(); await on.click(); await page.waitForTimeout(700);
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await play(page);
  await expect.poll(async () => (await song(page)).automation.map((l) => l.target).sort()).toEqual(['fx:i:~on', 'mute']);
  const s = await song(page);
  for (const l of s.automation) expect(l.points.every((q) => q.curve === 'hold' && (q.value === 0 || q.value === 1))).toBe(true);
  expect(s.tracks[0].mute).toBe(false); expect(s.strips.t.inserts[0].on).toBe(true);
  await page.keyboard.press('Home'); await play(page);
  await expect(mute).toHaveAttribute('aria-pressed', 'false', { timeout: 500 });
  await expect(mute).toHaveAttribute('aria-pressed', 'true'); await expect(on).toHaveAttribute('aria-pressed', 'false');
});

test('a knob of an instrument is recorded, and the list offers what can be moved', async ({ page }, info) => {
  await open(page, 'advanced');
  await page.getByRole('button', { name: /^Automation of all channels/ }).click();
  await page.getByRole('menuitemcheckbox', { name: /^Touch:/ }).click();
  await page.keyboard.press('b');
  await page.getByRole('tab', { name: 'Instruments' }).click();
  const sound = page.getByRole('region', { name: 'Sound of Lead' });
  await sound.getByRole('button', { name: /^Lead/ }).click();
  const knob = sound.getByRole('slider', { name: 'Filter: Cutoff' });
  await knob.scrollIntoViewIfNeeded();
  await play(page); await page.waitForTimeout(500);
  const r = (await knob.boundingBox())!, x = r.x + r.width / 2, y = r.y + r.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y - 50, { steps: 10 }); await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('knob.png') });
  await page.mouse.up(); await page.waitForTimeout(500); await play(page);
  await expect.poll(async () => (await song(page)).automation.map((l) => l.target)).toEqual(['inst:cutoff']);
  const s = await song(page);
  expect(s.automation[0].points.length).toBeGreaterThan(3); expect(s.tracks[0].patch!.params.cutoff).toBeUndefined();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await song(page)).automation).toEqual([]);
  await page.getByRole('button', { name: 'Show automation' }).click();
  const names = await page.getByLabel('Control to automate on Lead').locator('option').allTextContents();
  for (const n of ['Mute', 'Cutoff', 'Blend', 'On']) expect(names).toContain(n);
  expect(names).not.toContain('Voices');
});

test('in Touch a press of mute stays until the song stops, by button and by key', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^Automation of all channels/ }).click();
  await page.getByRole('menuitemcheckbox', { name: /^Touch:/ }).click();
  const mute = page.getByRole('group', { name: 'Lead', exact: true }).and(page.locator('.strip')).getByRole('button', { name: 'Mute Lead' });
  await play(page); await page.waitForTimeout(600);
  await mute.click(); await page.waitForTimeout(1200);
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Alt+m');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(700); await play(page);
  await expect.poll(async () => (await song(page)).automation[0]?.points.map((q) => q.value).filter((v, i, a) => v !== a[i - 1])).toEqual([0, 1, 0]);
  expect((await song(page)).tracks[0].mute).toBe(false);
  const at = (await song(page)).automation[0].points, from = at.find((q) => q.value === 1)!.tick;
  expect(at.find((q) => q.value === 0 && q.tick > from)!.tick - from).toBeGreaterThan(900);
});

test('the button of a folder mutes what is inside, also while moves are kept', async ({ page }) => {
  await open(page, 'studio', { stacks: [{ id: 'f', name: 'Box', colour: 1, closed: true }], looks: { t: { stack: 'f' } } });
  await page.getByRole('button', { name: /^Automation of all channels/ }).click();
  await page.getByRole('menuitemcheckbox', { name: /^Latch:/ }).click();
  await play(page); await page.waitForTimeout(400);
  await page.getByTitle('Mute the folder').click();
  await expect.poll(async () => (await song(page)).tracks[0].mute).toBe(true);
  expect((await song(page)).automation).toEqual([]);
});
