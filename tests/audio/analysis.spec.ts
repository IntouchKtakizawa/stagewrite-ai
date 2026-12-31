// Attacks, tempo and key of real files, decoded by the browser and heard in the worker.
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('finds the same things in a file as in the samples it was made from', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const paths = ['/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/audio/analysis/run.ts', '/src/audio/analysis/testSounds.ts', '/src/features/sampler/actions.ts', '/src/features/sampler/library.ts'];
    const [{ importAudio, loadAsset }, { encodeWav }, { analyse }, T, { analyseAsset }, { changeSound }] = await Promise.all(paths.map((p) => import(/* @vite-ignore */ p)));
    let workers = 0;
    const Real = Worker;
    window.Worker = class extends Real { constructor(...a: ConstructorParameters<typeof Worker>) { super(...a); workers++; } };
    const keep = async (x: Float32Array, name: string) => (await importAudio(await (await encodeWav([x, x], 44100, 16)).arrayBuffer(), name, 'audio/wav')).info;
    const out = { workers: 0, loops: [] as { bpm: number; found: number | undefined; missed: number; worst: number }[], key: null as unknown, cached: 0, corrected: null as unknown };
    for (const [bpm, pattern] of [[96, 'rock'], [122, 'house'], [140, 'swung']] as const) {
      const { x, onsets } = T.drumLoop(bpm, 4, T.PATTERNS[pattern], { loose: 0.004 }), info = await keep(x, `loop ${bpm}`);
      // Decoded at another rate than the file has.
      const buffer = await loadAsset(info.id, 48000), attacks: { at: number }[] = await analyse(buffer, { kind: 'attacks', sensitivity: 0.5 });
      const off = onsets.map((o: number) => Math.min(...attacks.map((a) => Math.abs(a.at * buffer.duration - o / 44100))));
      out.loops.push({ bpm, found: (await analyseAsset(info.id)).tempo?.bpm, missed: off.filter((d: number) => d > 0.01).length, worst: Math.max(...off.filter((d: number) => d <= 0.01)) });
      if (bpm === 96) {
        const t = performance.now(); await analyseAsset(info.id); out.cached = performance.now() - t;
        await changeSound(info.id, () => ({ bpm: 48 }));
        out.corrected = (await analyseAsset(info.id)).tempo;
      }
    }
    const song = await keep(T.progression(9, [[0, true], [5, true], [7, false], [0, true]]), 'song');
    out.key = (await analyseAsset(song.id)).key;
    out.workers = workers;
    return out;
  });
  expect(r.workers).toBe(1);
  for (const l of r.loops) { expect(Math.abs(l.found! - l.bpm)).toBeLessThan(0.2); expect(l.missed).toBe(0); expect(l.worst).toBeLessThan(0.002); }
  expect(r.key).toMatchObject({ tonic: 9, mode: 'minor', estimated: true });
  expect(r.cached).toBeLessThan(400);
  expect(r.corrected).toMatchObject({ bpm: 48, estimated: false });
});

test('hears a compressed file too', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const paths = ['/src/audio/clips/buffers.ts', '/src/audio/analysis/run.ts', '/src/audio/analysis/testSounds.ts'];
    const [{ importAudio }, { analyse }, T] = await Promise.all(paths.map((p) => import(/* @vite-ignore */ p)));
    const ctx = new AudioContext(), { x, onsets } = T.drumLoop(125, 3, T.PATTERNS.rock);
    await ctx.resume();
    const b = ctx.createBuffer(1, x.length, 44100); b.copyToChannel(x, 0);
    const to = ctx.createMediaStreamDestination(), src = ctx.createBufferSource(), rec = new MediaRecorder(to.stream), parts: Blob[] = [];
    src.buffer = b; src.connect(to);
    rec.ondataavailable = (e) => parts.push(e.data);
    const over = new Promise((ok) => { rec.onstop = ok; });
    rec.start(); src.start();
    await new Promise((ok) => { src.onended = ok; });
    rec.stop(); await over; await ctx.close();
    const { buffer } = await importAudio(await new Blob(parts).arrayBuffer(), 'loop.webm', parts[0].type);
    const a = await analyse(buffer, { kind: 'describe' }), attacks = await analyse(buffer, { kind: 'attacks', sensitivity: 0.5 });
    return { bpm: a.tempo?.bpm, alternatives: a.tempo?.alternatives, attacks: attacks.length, made: onsets.length };
  });
  expect(Math.abs(r.bpm! - 125)).toBeLessThan(1);
  // The recording may lose its very first or last moment.
  expect(Math.abs(r.attacks - r.made)).toBeLessThanOrEqual(2);
});

test('a sound is previewed at the level that is set, and stops', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const paths = ['/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/features/sampler/preview.ts', '/src/audio/engine.ts'];
    const [{ importAudio }, { encodeWav }, { playPreview, stopPreview, setPreviewLevel }, { engine }] = await Promise.all(paths.map((p) => import(/* @vite-ignore */ p)));
    const x = Float32Array.from({ length: 44100 * 4 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / 44100));
    const { info } = await importAudio(await (await encodeWav([x], 44100, 24)).arrayBuffer(), 'tone', 'audio/wav');
    const ctx: AudioContext = engine.ensure(); await ctx.resume();
    const meter = ctx.createAnalyser(); meter.fftSize = 2048; engine.channelInput('preview').connect(meter);
    // By the clock of the sound: on a busy computer it can stand still for longer than any wait.
    const level = async () => { const until = ctx.currentTime + 0.35; while (ctx.currentTime < until) await new Promise((ok) => setTimeout(ok, 20)); const d = new Float32Array(2048); meter.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); };
    setPreviewLevel(1); const ok = await playPreview(info.id), loud = await level();
    setPreviewLevel(0.25); const quiet = await level();
    stopPreview(); const off = await level();
    return { ok, loud, quiet, off, missing: await playPreview('0'.repeat(32)) };
  });
  expect(r.ok).toBe(true); expect(r.loud).toBeCloseTo(0.5, 1); expect(r.quiet / r.loud).toBeCloseTo(0.25, 1); expect(r.off).toBeLessThan(0.001); expect(r.missing).toBe(false);
});
