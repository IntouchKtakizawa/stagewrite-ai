// Measures how much work each effect and each kind of voice is, and writes src/app/health/costs.json. The
// numbers only put tracks in order, heaviest first, so what counts is how they compare with each other.
// Run: AUDIO_PORT=4765 node tests/bench/costs.mjs
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const PORT = Number(process.env.AUDIO_PORT ?? 4531);
const server = spawn('node', ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort', '--open', 'false'], { stdio: 'ignore' });
let browser;
try {
  browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--disable-audio-output', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  for (let i = 0; ; i++) try { await page.goto(`http://localhost:${PORT}/`); break; } catch (e) { if (i > 50) throw e; await new Promise((r) => setTimeout(r, 200)); }
  await page.locator('.topbar').waitFor();
  const got = await page.evaluate(async () => {
    const load = (p) => import(/* @vite-ignore */ p), RATE = 48000, SECONDS = 4, TRIES = 5, COPIES = 4, NOTES = 16;
    const [registry, host, presets, instruments, voices] = await Promise.all(['/src/audio/fx/registry.ts', '/src/audio/fx/host.ts', '/src/audio/instruments/presets/index.ts', '/src/audio/instruments/index.ts', '/src/audio/voices.ts'].map(load));
    const noise = new AudioBuffer({ numberOfChannels: 2, length: RATE * SECONDS, sampleRate: RATE });
    for (const c of [0, 1]) { const x = noise.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] = (Math.random() - 0.5) * 0.4; }
    /** Milliseconds of work, the least of several tries: whatever else the computer does only adds to it. */
    const time = async (build) => {
      let best = Infinity;
      for (let k = 0; k < TRIES; k++) {
        const ctx = new OfflineAudioContext(2, RATE * SECONDS, RATE);
        await build(ctx);
        const t = performance.now();
        await ctx.startRendering();
        best = Math.min(best, performance.now() - t);
      }
      return best;
    };
    const chain = (inserts) => async (ctx) => {
      const src = ctx.createBufferSource(); src.buffer = noise; src.start();
      await host.prepareFx(ctx, inserts);
      let at = src;
      for (const i of inserts) { const n = host.makeFx(ctx, i, () => {}); if (!n) throw new Error(i.type); n.apply(i, new Set()); at.connect(n.input); at = n.output; }
      at.connect(ctx.destination);
    };
    const round = (x) => Math.max(0.1, +x.toFixed(1)), effects = {}, engines = {}, skipped = [];
    const empty = await time(chain([])), kernels = await time(chain([registry.newInsert('gain')])).catch(() => empty);
    // The shifter only copies the sound until it is told to move it.
    for (const e of registry.EFFECTS) try {
      const ms = await time(chain(Array.from({ length: COPIES }, () => registry.newInsert(e.id, e.id === 'shifter' ? { pitch: 5 } : {}))));
      effects[e.id] = round((ms - Math.min(empty, kernels)) / COPIES / SECONDS);
    } catch { skipped.push(e.id); }
    const none = await time(async (ctx) => { const s = ctx.createBufferSource(); s.buffer = noise; s.connect(ctx.destination); s.start(); });
    const band = (play) => time(async (ctx) => { await play(ctx); });
    const byEngine = new Map();
    for (const p of presets.PRESETS) { const list = byEngine.get(p.engine) ?? []; if (list.length < 4) list.push(p); byEngine.set(p.engine, list); }
    for (const [engine, list] of byEngine) {
      let sum = 0;
      for (const p of list) sum += await band(async (ctx) => { const patch = presets.presetPatch(p); await instruments.loadPatches([patch], ctx); for (let n = 0; n < NOTES; n++) instruments.startPatch(ctx, ctx.destination, patch, { pitch: 48 + n, time: 0.01, dur: SECONDS - 0.2, vel: 0.8 }); });
      engines[engine] = round((sum / list.length - none) / NOTES / SECONDS);
    }
    const { loadSamples, instrumentPaths } = await load('/src/audio/samples.ts');
    engines.recorded = round((await band(async (ctx) => { await loadSamples(instrumentPaths('piano'), ctx); for (let n = 0; n < NOTES; n++) voices.startNote(ctx, ctx.destination, { instrument: 'piano', pitch: 48 + n, time: 0.01, dur: SECONDS - 0.2, vel: 0.8 }); }) - none) / NOTES / SECONDS);
    return { effects, voices: engines, skipped };
  });
  if (got.skipped.length) console.log('Not measured:', got.skipped.join(', '));
  await writeFile('src/app/health/costs.json', `${JSON.stringify({ effects: got.effects, voices: got.voices }, null, 1)}\n`);
  console.log(got);
} finally { await browser?.close(); server.kill(); }
