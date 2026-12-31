// Measures the built app with a small and a large song: loading, drawing while it plays, memory, and how
// fast an export runs. Chrome can slow down the page to stand in for a weaker laptop, but not its audio thread:
// how much room that has is read from the speed of the export instead.
// Run `npm run build` first, then: node scripts/benchmark.mjs [slowdown, 4 by default]
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const PORT = 4799, SLOW = Number(process.argv[2] ?? 4), RATE = 48000;
const server = spawn('node', ['scripts/serve-dist.mjs', String(PORT)], { stdio: 'ignore' });

function wav(seconds) {
  const n = RATE * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 220 * i) / RATE) * (1 - (i % 24000) / 24000)), 44 + i * 2);
  return b;
}
const FX = ['eq8', 'compressor', 'delay', 'chorus'];
/** The song with the sound in it, made into a bigger one. */
function grow(p, tracks, clips, effects) {
  const [t0] = p.tracks.slice(-1), [c0] = p.clips, bar = 1920, out = structuredClone(p);
  out.id = `bench${tracks}`; out.name = `Bench ${tracks}`; out.tracks = []; out.clips = []; out.strips = {};
  for (let t = 0; t < tracks; t++) {
    const id = `t${t}`;
    out.tracks.push({ ...t0, id, name: `Track ${t + 1}`, volume: 0.3 });
    for (let c = 0; c < clips; c++) out.clips.push({ ...c0, id: `c${t}_${c}`, trackId: id, start: c * bar, length: 1.9 });
    out.strips[id] = { inserts: FX.slice(0, effects).map((type, i) => ({ id: `i${t}_${i}`, type, on: true, params: {} })), sends: [], output: 'master' };
  }
  return out;
}

const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'] });
try {
  const rows = [];
  for (const [tracks, clips, effects] of [[4, 8, 2], [16, 16, 3], [24, 32, 4]]) {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), cdp = await page.context().newCDPSession(page);
    await page.addInitScript(() => { delete window.showSaveFilePicker; localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', editor: 'mixer', pane: 'editor' })); });
    for (let i = 0; ; i++) try { await page.goto(`http://localhost:${PORT}/`); break; } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 200)); }
    const choose = async (file) => { await page.keyboard.press('ControlOrMeta+i'); await page.getByLabel('File to import').setInputFiles(file); };
    const save = async (kind, set) => {
      await page.keyboard.press('ControlOrMeta+e'); await page.getByRole('radio', { name: kind }).check(); await set?.();
      const t = Date.now(), waiting = page.waitForEvent('download', { timeout: 300_000 });
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      const d = await waiting; return { ms: Date.now() - t, data: await readFile(await d.path()) };
    };
    await choose({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wav(2) });
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.locator('.arr-clip').first().waitFor();
    const base = JSON.parse((await save(/Song file/)).data.toString()), song = grow(base.project ?? base.song ?? base, tracks, clips, effects);
    await choose({ name: 'bench.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(base.project ? { ...base, project: song } : base.song ? { ...base, song } : song)) });
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByText(`Bench ${tracks}`).first().waitFor();
    const quick = await save(/Audio/), seconds = (quick.data.length - 44) / (RATE * 2 * 3);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
    const t0 = Date.now(); await page.reload(); await page.locator('.arr-clip').first().waitFor(); const load = Date.now() - t0;
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.waitForTimeout(1500);
    const frames = await page.evaluate(() => new Promise((done) => { const at = []; const f = (t) => { at.push(t); if (t - at[0] < 5000) requestAnimationFrame(f); else done(at.slice(1).map((x, i) => x - at[i]).sort((a, b) => a - b)); }; requestAnimationFrame(f); }));
    const heap = await page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576));
    rows.push({ tracks, regions: tracks * clips, effects: tracks * effects, 'load ms (slowed)': load, 'frame ms, middle': +frames[frames.length >> 1].toFixed(1), 'frame ms, 95%': +frames[Math.floor(frames.length * 0.95)].toFixed(1), 'heap MB': heap, 'song s': +seconds.toFixed(0), 'export s': +(quick.ms / 1000).toFixed(1), 'export, times real time': +(seconds / (quick.ms / 1000)).toFixed(1) });
    await page.context().close();
  }
  console.log(`Processor slowed ${SLOW} times for loading and drawing, not for exporting.`);
  console.table(rows);
} finally { await browser.close(); server.kill(); }
