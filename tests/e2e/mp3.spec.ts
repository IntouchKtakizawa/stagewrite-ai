// The MP3 encoder in the built app, under the security policy it is served with: fetched when it is asked
// for and not before, and there without a network afterwards.
import { readFileSync, readdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const assets = () => readdirSync('dist/assets');

/** Makes a second of sound into a file with the worker of the export, which is asked here without its dialog. */
const make = (page: Page, type: string) => page.evaluate(async ({ worker, type }) => {
  const w = new Worker(worker, { type: 'module' });
  const next = () => new Promise<{ step?: number; answer?: Blob; error?: string }>((ok, no) => { w.onmessage = (e) => ok(e.data); w.onerror = () => no(new Error('no worker')); });
  await next();
  const x = Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000));
  w.postMessage({ channels: [x, x.slice()], job: { kind: 'file', file: { type, rate: 48000, bits: 16, kbps: 192, tags: { title: 'Rain' } } } });
  let m = await next();
  while ('step' in m) m = await next();
  w.terminate();
  if (!m.answer) return { error: m.error };
  const sound = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await m.answer.arrayBuffer());
  return { length: sound.length, peak: sound.getChannelData(0).reduce((p, v) => Math.max(p, Math.abs(v)), 0) };
}, { worker: `/assets/${assets().find((f) => f.startsWith('worker-') && readFileSync(`dist/assets/${f}`, 'utf8').includes('LAME3.100'))}`, type });

test('the encoder is fetched for the first MP3, and then works offline', async ({ page, context }) => {
  const asked: string[] = [], wrong: string[] = [];
  context.on('request', (r) => { asked.push(new URL(r.url()).pathname); });
  page.on('console', (m) => { if (/Content Security Policy|Refused/.test(m.text())) wrong.push(m.text()); });
  const served = await page.goto('/');
  expect(served!.headers()['content-security-policy']).toContain("connect-src 'self'");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  const encoder = `/assets/${assets().find((f) => /^mp3-.*\.wasm$/.test(f))}`;
  expect((await make(page, 'flac')).length).toBe(48000);
  expect(asked).not.toContain(encoder);
  await context.setOffline(true);
  expect((await make(page, 'mp3')).error).toMatch(/Connect to the internet/);
  await context.setOffline(false);
  const first = await make(page, 'mp3');
  expect(first.length).toBe(48000);
  expect(Math.abs(first.peak! - 0.5)).toBeLessThan(0.01);
  expect(asked).toContain(encoder);

  await expect.poll(() => page.evaluate(async (url) => !!(await caches.match(url)), encoder)).toBe(true);
  await context.setOffline(true);
  expect(await make(page, 'mp3')).toEqual(first);
  expect(asked.filter((path) => path.includes('/source/'))).toEqual([]);
  expect(await page.evaluate(async () => { const all = await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url))); return all.flat().filter((u) => u.includes('/source/')); })).toEqual([]);
  expect(wrong).toEqual([]);
});

test('no script carries the encoder in itself, and notices and source are served beside the app', async ({ request }) => {
  const inside = readFileSync('node_modules/wasm-media-encoders/wasm/mp3.wasm').toString('base64').slice(0, 400);
  for (const f of assets().filter((name) => name.endsWith('.js'))) expect(readFileSync(`dist/assets/${f}`, 'utf8').includes(inside), f).toBe(false);
  expect(readFileSync(`dist/assets/${assets().find((f) => /^mp3-.*\.wasm$/.test(f))}`).equals(readFileSync('node_modules/wasm-media-encoders/wasm/mp3.wasm'))).toBe(true);
  const notices = await (await request.get('/licences.txt')).text(), named = [...notices.matchAll(/source\/\S+\.tar\.gz/g)].map(([path]) => path);
  expect(named).toHaveLength(2);
  for (const path of named) expect((await (await request.get(`/${path}`)).body()).subarray(0, 2), path).toEqual(Buffer.from([0x1f, 0x8b]));
});
