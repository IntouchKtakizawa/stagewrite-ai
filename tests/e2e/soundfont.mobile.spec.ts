import { expect, test } from '@playwright/test';
import { makeSf2, sine } from '../soundfont';
import { axe, openStudio, overflow } from './studio';

test('a SoundFont is imported and its parts are chosen on a phone', async ({ page }) => {
  // 88 parts, each on one key: far too narrow to hit with a finger.
  const font = makeSf2({ samples: [{ name: 'Tone', rate: 22050, data: sine(441, 22050, 4000), pitch: 69 }], instruments: [Array.from({ length: 88 }, (_, i) => ({ gens: [[43, [21 + i, 21 + i]]], use: 0 }))], presets: [{ name: 'Narrow', parts: [{ use: 0 }] }] });
  await openStudio(page, { mode: 'studio', pane: 'editor', editor: 'sampler' });
  await page.getByRole('button', { name: 'Menu', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'View' }).tap();
  await page.getByRole('menuitemcheckbox', { name: 'Sounds, instruments and effects' }).tap();
  await page.getByRole('tab', { name: 'Instruments' }).tap();
  await page.getByLabel('SoundFont file').setInputFiles({ name: 'narrow.sf2', mimeType: 'application/octet-stream', buffer: Buffer.from(font) });
  await page.getByRole('button', { name: /Narrow/ }).tap();
  await page.getByRole('button', { name: 'Add to song' }).tap();
  await expect(page.getByRole('dialog', { name: 'Import from a SoundFont' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close' }).first().tap();
  const editor = page.getByRole('region', { name: 'Instrument editor' });
  await expect(editor.getByText('Part 1 of 88')).toBeVisible();
  await editor.getByRole('button', { name: 'Next part' }).tap();
  await expect(editor.getByText('Part 2 of 88')).toBeVisible();
  for (const name of ['Lowest key', 'Highest key', 'Softest velocity', 'Loudest velocity']) { const b = (await editor.getByRole('slider', { name }).boundingBox())!; expect(Math.min(b.width, b.height), name).toBeGreaterThanOrEqual(44); }
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
  expect(await overflow(page)).toBe(0);
  expect(await editor.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  // No value is cut off in its field.
  expect(await editor.locator('.zn-fields .num').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.getAttribute('aria-label')))).toEqual([]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/zones-touch.png` });
  expect(await axe(page)).toEqual([]);
});
