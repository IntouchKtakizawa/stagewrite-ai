// Hands for tests of whole pieces of work: bringing files in, recording, exporting, and measuring what came out.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, type Browser, type Page } from '@playwright/test';
import { storedSong } from './song';
import { openStudio } from './studio';


export const RATE = 48000, PPQ = 480;
export interface Clip { id: string; name: string; trackId: string; start: number; length: number; stretch: number }
export interface Song {
  bpm: number; clips: Clip[]; automation: { channel: string; target: string; points: { tick: number; value: number }[] }[];
  tracks: { id: string; name: string; patch: { type: string; pads: unknown[] } | null }[]; sections: { notes: Record<string, { pitch: number; start: number }[]> }[];
  strips: Record<string, { inserts: { type: string; on: boolean }[] }>;
}
export const song = (page: Page) => storedSong<Song>(page, { clips: [], tracks: [], sections: [], automation: [], strips: {} });
export const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

/** A WAV of what `f` gives at each moment, 16-bit mono. */
export function wav(seconds: number, f: (t: number) => number): Buffer {
  const n = Math.round(RATE * seconds), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(32000 * f(i / RATE)), 44 + i * 2);
  return b;
}
export const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'audio/wav', buffer });
export const sine = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);

export async function studio(browser: Browser, editor = 'mixer') {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'] })).newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await openStudio(page, { mode: 'studio', editor, pane: 'editor' });
  return { page, errors };
}

/** Bring sound files into the open song. */
export async function bring(page: Page, files: Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0]) {
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles(files);
  await page.getByRole('button', { name: 'This song', exact: true }).click();
  await page.getByRole('button', { name: /^Import( \d+ files)?$/ }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}
export async function exportAs(page: Page, format: RegExp, prepare?: () => Promise<unknown>) {
  await page.keyboard.press('ControlOrMeta+e');
  await page.getByRole('radio', { name: format }).check();
  await prepare?.();
  const waiting = page.waitForEvent('download', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const d = await waiting;
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  return { name: d.suggestedFilename(), data: await readFile((await d.path())!) };
}
/** The left side of the finished song. */
export async function mixdown(page: Page) {
  const { data: b } = await exportAs(page, /Audio/, () => page.getByRole('button', { name: '32-bit float' }).click());
  expect([b.readUInt16LE(20), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt16LE(34)]).toEqual([3, 2, RATE, 32]);
  const at = b.indexOf('data') + 8;
  return Float32Array.from({ length: b.readUInt32LE(at - 4) / 8 }, (_, i) => b.readFloatLE(at + i * 8));
}
/** How much of one frequency there is between two times. */
export function tone(y: Float32Array, hz: number, from = 0, to = y.length / RATE) {
  let re = 0, im = 0;
  const a = Math.round(from * RATE), b = Math.min(y.length, Math.round(to * RATE));
  for (let i = a; i < b; i++) { const w = (2 * Math.PI * hz * i) / RATE; re += y[i] * Math.cos(w); im += y[i] * Math.sin(w); }
  return (2 * Math.hypot(re, im)) / (b - a);
}
export const loud = (y: Float32Array, from = 0, to = y.length / RATE) => { let s = 0; const a = Math.round(from * RATE), b = Math.round(to * RATE); for (let i = a; i < b; i++) s += y[i] * y[i]; return Math.sqrt(s / (b - a)); };
export const apart = (a: Float32Array, b: Float32Array) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - (b[i] ?? 0))), 0);

export async function effect(page: Page, channel: string, name: string) {
  await page.getByRole('button', { name: `Add an effect to ${channel}`, exact: true }).click();
  await page.getByRole('combobox', { name: 'Search effects' }).or(page.getByRole('searchbox', { name: 'Search effects' })).last().fill(name);
  await page.keyboard.press('Enter');
  await expect(page.locator('.fx-panel').getByRole('heading', { name })).toBeVisible();
}
/** Nothing but what this test adds is to be heard. */
export const muteBand = async (page: Page) => { for (const c of ['Chords', 'Bass', 'Drums']) await page.locator('.arr-head').getByRole('button', { name: `Mute ${c}` }).click(); };
export async function record(page: Page, ms: number) {
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect(page.locator('.arr-live')).toBeVisible();
  await page.waitForTimeout(ms);
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect(page.locator('.arr-live')).toHaveCount(0);
}
export const saved = (page: Page) => expect(page.getByText('Saved', { exact: true })).toBeVisible();
