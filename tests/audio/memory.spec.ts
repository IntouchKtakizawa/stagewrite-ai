// What stays in memory when songs change, and waveforms drawn beside the page.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const SECONDS = 60, SIZE = SECONDS * 48000 * 2 * 4;
const mode = (page: Page, name: 'Projects' | 'Studio') => page.getByRole('button', { name, exact: true }).first().click();

test('changing songs gives the memory of the last one back', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio' })); });
  await page.goto('/'); await page.locator('.topbar').waitFor();
  // Three songs, each with a minute of its own.
  await page.keyboard.press('ControlOrMeta+e'); await page.getByRole('radio', { name: /Song file/ }).check();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const base = JSON.parse(await readFile((await (await waiting).path())!, 'utf8')) as { projects: Record<string, unknown>[] };
  const projects = await page.evaluate(async ([seconds, song]) => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [buffers, { encodeWav }, daw, { newTrack }] = await Promise.all(['/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/daw.ts', '/src/state/project.ts'].map(load)), out = [];
    for (let k = 0; k < 3; k++) {
      const x = Float32Array.from({ length: seconds * 48000 }, (_, i) => Math.sin(i * 0.02 * (k + 1)) * 0.3);
      const { info } = await buffers.importAudio(await (await encodeWav([x, x], 48000, 16)).arrayBuffer(), `tone ${k}`, 'audio/wav');
      out.push({ ...song, id: `mem${k}`, name: `Memory ${k}`, tracks: [{ ...newTrack('piano', 'Take'), id: 't', kind: 'audio' }], clips: [daw.newClip({ trackId: 't', name: 'x', asset: info.id, start: 0, length: 8 })] });
    }
    buffers.forgetSong();
    return out;
  }, [SECONDS, base.projects[0]] as const);
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles({ name: 'songs.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...base, projects })) });
  await page.getByRole('button', { name: 'Import 3 songs' }).click();
  await mode(page, 'Projects');
  await expect(page.locator('[data-song]').filter({ hasText: 'Memory' })).toHaveCount(3, { timeout: 10_000 });

  const cdp = await page.context().newCDPSession(page);
  /** After everything that can go has gone: how much sound is alive, however it is held. */
  const alive = async () => {
    await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.collectGarbage');
    const proto = await cdp.send('Runtime.evaluate', { expression: 'AudioBuffer.prototype' });
    const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto.result.objectId! });
    const sum = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId!, returnByValue: true, functionDeclaration: 'function () { return this.filter((b) => b.duration > 30).reduce((n, b) => n + b.length * b.numberOfChannels * 4, 0); }' });
    await cdp.send('Runtime.releaseObject', { objectId: objects.objectId! });
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return { long: sum.result.value as number, heap: usedSize };
  };
  const seen: { long: number; heap: number }[] = [];
  for (let i = 0; i < 9; i++) {
    await mode(page, 'Projects');
    await page.locator('[data-song]').filter({ hasText: `Memory ${i % 3}` }).dblclick();
    await expect(page.locator('.arr-clip').first()).toBeVisible();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Stop', exact: true }).first()).toBeVisible();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Stop', exact: true }).first().click();
    await page.waitForTimeout(500);
    seen.push(await alive());
  }
  console.log(JSON.stringify(seen.map((s) => ({ longMB: +(s.long / 2 ** 20).toFixed(1), heapMB: +(s.heap / 2 ** 20).toFixed(1) }))));
  // The song that is open, and nothing of the eight before it.
  for (const s of seen) { expect(s.long).toBeGreaterThan(SIZE * 0.9); expect(s.long).toBeLessThan(SIZE * 1.1); }
  // From the second round on nothing grows. Each song opens the same way every time.
  expect(seen[8].heap - seen[2].heap).toBeLessThan(6 * 2 ** 20);
});

test('a waveform drawn by the worker is the same as one drawn by the page, and holds the page up less', async ({ page }) => {
  await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(500);
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p), [{ makePeaks }, { peaksOf }] = await Promise.all(['/src/audio/clips/peaks.ts', '/src/audio/clips/peaksRun.ts'].map(load));
    // Not a whole number of steps or parts.
    const b = new AudioBuffer({ numberOfChannels: 2, length: 600 * 48000 + 777, sampleRate: 48000 });
    let a = 1;
    for (const c of [0, 1]) { const x = b.getChannelData(c); for (let i = 0; i < x.length; i++) { a = (Math.imul(a, 1664525) + 1013904223) | 0; x[i] = a / 2 ** 31; } }
    let made = 0;
    const real = window.Worker; window.Worker = class extends real { constructor(u: string | URL, o?: WorkerOptions) { super(u, o); made++; } };
    /** The longest time that nothing else could happen, best of three. */
    const held = async (work: () => unknown) => {
      let best = Infinity, out: unknown;
      for (let k = 0; k < 3; k++) {
        let last = performance.now(), gap = 0, on = true;
        const c = new MessageChannel(); c.port1.onmessage = () => { const t = performance.now(); gap = Math.max(gap, t - last); last = t; if (on) c.port2.postMessage(0); };
        c.port2.postMessage(0); await new Promise((ok) => { setTimeout(ok, 50); }); gap = 0;
        out = await work(); await new Promise((ok) => { setTimeout(ok, 20); }); on = false; best = Math.min(best, gap);
      }
      return { best, out };
    };
    const page = await held(() => makePeaks([b.getChannelData(0), b.getChannelData(1)])), worker = await held(() => peaksOf(b));
    type P = { per: number; channels: Int8Array[] };
    const x = page.out as P, y = worker.out as P, same = x.per === y.per && x.channels.every((c, i) => c.length === y.channels[i].length && c.every((v, k) => v === y.channels[i][k]));
    return { same, made, page: page.best, worker: worker.best };
  });
  console.log(JSON.stringify(r));
  expect(r.same).toBe(true); expect(r.made).toBe(3);
  expect(r.worker).toBeLessThan(r.page / 2);
});
