// Measures songs of 10, 50 and 100 tracks in under a minute, and writes docs/studio-5/BENCHMARKS.md.
// Run `npx vite build` first, then: PORT=4764 AUDIO_PORT=4765 node tests/bench/bench.mjs
// The interface is measured with the built app. Its songs end at 64 tracks, which is the limit of a song, so
// the last row there has 64. The audio engine has no such limit and is given 100.
import { spawn } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus, loadavg, totalmem } from 'node:os';
import { chromium } from '@playwright/test';

const PORT = Number(process.env.PORT ?? 4764), AUDIO_PORT = Number(process.env.AUDIO_PORT ?? 4765), RATE = 48000;
const began = Date.now(), before = loadavg()[0];
await access('dist/index.html').catch(() => { throw new Error('Run `npx vite build` first.'); });
const servers = [
  spawn('node', ['scripts/serve-dist.mjs', String(PORT)], { stdio: 'ignore' }),
  spawn('node', ['node_modules/vite/bin/vite.js', '--port', String(AUDIO_PORT), '--strictPort', '--open', 'false'], { stdio: 'ignore' }),
];
const visit = async (page, port) => { for (let i = 0; ; i++) try { await page.goto(`http://localhost:${port}/`); return; } catch (e) { if (i > 50) throw e; await new Promise((r) => setTimeout(r, 200)); } };

function wav(seconds) {
  const n = RATE * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 220 * i) / RATE) * (1 - (i % 24000) / 24000)), 44 + i * 2);
  return b;
}
const FX = ['eq8', 'compressor'], CLIPS = 16;
/** A song with this many tracks, each with sixteen regions and two effects, made from one that has a region. */
function grow(p, tracks) {
  const [t0] = p.tracks.slice(-1), [c0] = p.clips, bar = 1920, out = structuredClone(p);
  Object.assign(out, { id: `bench${tracks}`, name: `Bench ${tracks}`, tracks: [], clips: [], strips: {} });
  out.sections = [{ ...out.sections[0], repeat: Math.ceil(CLIPS / out.sections[0].bars) }];
  for (let t = 0; t < tracks; t++) {
    const id = `t${t}`;
    out.tracks.push({ ...t0, id, name: `Track ${t + 1}`, volume: 1 / tracks });
    for (let c = 0; c < CLIPS; c++) out.clips.push({ ...c0, id: `c${t}_${c}`, trackId: id, start: c * bar, length: 1.9 });
    out.strips[id] = { inserts: FX.map((type, i) => ({ id: `i${t}_${i}`, type, on: true, params: {} })), sends: [], output: 'master' };
  }
  return out;
}
const sorted = (x) => [...x].sort((a, b) => a - b), at = (x, share) => sorted(x)[Math.min(x.length - 1, Math.floor(x.length * share))];

async function audio(browser) {
  const page = await (await browser.newContext()).newPage();
  await visit(page, AUDIO_PORT);
  await page.locator('.topbar').waitFor();
  const rows = await page.evaluate(async ([fx, rate]) => {
    const load = (p) => import(/* @vite-ignore */ p), SECONDS = 1.5;
    const [{ importAudio }, { encodeWav }, project, schema, daw, { renderArrangement }, { mixLevels }, { renderPcm }, { newInsert }] = await Promise.all(['/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/project.ts', '/src/state/schema.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/mix.ts', '/src/audio/renderAudio.ts', '/src/audio/fx/registry.ts'].map(load));
    const x = Float32Array.from({ length: rate * SECONDS }, (_, i) => Math.sin(i * 0.03) * 0.3), { info } = await importAudio(await (await encodeWav([x, x], rate, 16)).arrayBuffer(), 'tone', 'audio/wav');
    const out = [];
    for (const kind of ['recordings', 'notes']) for (const n of [10, 50, 100]) {
      const p0 = project.newProject(), one = schema.parseProject({ ...p0, bpm: 120, sections: [{ ...p0.sections[0], chords: [], notes: {}, bars: 4, repeat: 1 }], playback: { ...p0.playback, drumsOn: false, humanize: false } });
      const ids = Array.from({ length: n }, (_, i) => `t${i}`), notes = kind === 'notes';
      const p = {
        ...one, tracks: ids.map((id) => ({ ...project.newTrack('piano', id), id, volume: 1 / n, ...(notes ? {} : { kind: 'audio' }) })),
        clips: notes ? [] : ids.map((trackId) => daw.newClip({ trackId, name: 'x', asset: info.id, start: 0, length: SECONDS })),
        strips: Object.fromEntries(ids.map((id) => [id, { inserts: fx.map((t) => newInsert(t)), sends: [], output: 'master' }])),
      };
      // Four notes at a time on every track, one chord on each beat.
      if (notes) p.sections = [{ ...p.sections[0], notes: Object.fromEntries(ids.map((id) => [id, Array.from({ length: SECONDS * 8 }, (_, k) => ({ id: `${id}${k}`, pitch: 48 + (k % 4) * 4, start: Math.floor(k / 4) * 480, dur: 460, vel: 90 }))])) }];
      const arr = renderArrangement(p), o = { bpm: 120, humanize: false, project: p, mix: mixLevels(p), range: { start: 0, end: SECONDS * 960 }, sampleRate: rate, bits: 24, tail: 0 };
      const taken = []; let peak = 0;
      // The smallest song goes first and loads the sounds for the others.
      for (let k = n === 10 ? 0 : 1; k < 3; k++) { const t = performance.now(), pcm = await renderPcm(arr, o); if (k) taken.push(performance.now() - t); peak = pcm[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0); }
      if (!(peak > 0.001)) throw new Error(`${kind} ${n} is silent`);
      out.push({ kind, tracks: p.tracks.length, seconds: SECONDS, ms: Math.min(...taken) });
    }
    return out;
  }, [FX, RATE]);
  await page.context().close();
  return rows;
}

async function screen(browser) {
  const rows = [];
  let base;
  for (const tracks of [10, 50, 64]) {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), cdp = await page.context().newCDPSession(page);
    await page.addInitScript(() => { delete window.showSaveFilePicker; localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', editor: 'mixer', pane: 'editor' })); });
    await visit(page, PORT);
    await page.getByTestId('arrange-scroll').waitFor();
    const choose = async (file) => { await page.keyboard.press('ControlOrMeta+i'); await page.getByLabel('File to import').setInputFiles(file); await page.getByRole('button', { name: 'Import', exact: true }).click(); };
    await choose({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wav(2) });
    await page.locator('.arr-clip').first().waitFor();
    if (!base) {
      await page.keyboard.press('ControlOrMeta+e'); await page.getByRole('radio', { name: /Song file/ }).check();
      const waiting = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      base = JSON.parse(await readFile(await (await waiting).path(), 'utf8'));
    }
    await choose({ name: 'bench.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...base, projects: [grow(base.projects[0], tracks)] })) });
    await page.getByText(`Bench ${tracks}`).first().waitFor();
    const loads = [];
    for (let k = 0; k < 2; k++) { const t = Date.now(); await page.reload(); await page.locator('.arr-clip').first().waitFor(); loads.push(Date.now() - t); }
    // Read back from the page, because a song may be cut down to the limits on its way in.
    const heads = await page.locator('.strip').count();
    const drawn = await page.locator('.arr-clip').count();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.getByRole('button', { name: 'Stop', exact: true }).first().waitFor();
    await page.waitForTimeout(1000);
    const frames = await page.evaluate(() => new Promise((done) => { const t = []; const f = (x) => { t.push(x); if (x - t[0] < 2000) requestAnimationFrame(f); else done(t.slice(1).map((y, i) => y - t[i])); }; requestAnimationFrame(f); }));
    await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.collectGarbage');
    const heap = (await cdp.send('Runtime.getHeapUsage')).usedSize / 2 ** 20;
    rows.push({ tracks, strips: heads, regions: tracks * CLIPS, drawn, load: Math.min(...loads), mid: at(frames, 0.5), slow: at(frames, 0.95), heap });
    await page.context().close();
  }
  return rows;
}

let browser;
try {
  browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--disable-audio-output', '--autoplay-policy=no-user-gesture-required'] });
  const sound = await audio(browser), looks = await screen(browser), took = (Date.now() - began) / 1000;
  const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => ' ---: |').join('')}`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
  const text = `# Benchmarks

Written by \`tests/bench/bench.mjs\`. Run it again with \`npx vite build && node tests/bench/bench.mjs\`.

- When: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, in ${took.toFixed(0)} s
- Where: ${cpus()[0].model}, ${cpus().length} cores, ${Math.round(totalmem() / 2 ** 30)} GB, Chrome ${browser.version()}, headless
- Other work on the computer: load average ${before.toFixed(1)} before and ${loadavg()[0].toFixed(1)} after. Above ${cpus().length} the numbers are worse than those of an idle computer.

## Working out the sound

${sound[0].seconds} seconds of a song at 48 kHz, with an equaliser and a compressor on every track. Best of two, with the sounds loaded before. "Times real time" is how much faster than playback it is: below 1 a song could not be played. Playback works in small steps against a deadline, so it needs a good deal more than 1.

${table(['Tracks', 'What is on them', 'Time, ms', 'Times real time'], sound.map((r) => [r.tracks, r.kind === 'notes' ? 'Piano, four notes at a time' : 'One recording each', r.ms.toFixed(0), ((r.seconds * 1000) / r.ms).toFixed(1)]))}

## The interface

The built app at 1440 by 900 with the mixer open, ${CLIPS} regions and two effects on every track. Frames are timed for two seconds while the song plays. A song holds at most 64 tracks, so the last row is not 100. The memory is that of the program itself. Decoded sound comes on top of it: 22 MB for a minute in stereo.

${table(['Tracks', 'Regions in the song', 'Regions drawn', 'Open the song, ms', 'Frame, middle, ms', 'Frame, slowest 5%, ms', 'JavaScript memory, MB'], looks.map((r) => [r.tracks, r.regions, r.drawn, r.load, r.mid.toFixed(1), r.slow.toFixed(1), r.heap.toFixed(0)]))}
`;
  for (const r of looks) if (r.strips < r.tracks) throw new Error(`Only ${r.strips} of ${r.tracks} tracks came through.`);
  await mkdir('docs/studio-5', { recursive: true });
  await writeFile('docs/studio-5/BENCHMARKS.md', text);
  console.log(text);
} finally { await browser?.close(); servers.forEach((s) => s.kill()); }
