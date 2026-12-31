// Long recordings read from the disk while they play: the same samples as from memory, at any place, and
// far less memory.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [buffers, long, { startClip }, { encodeWav }, project, schema, daw, { renderArrangement }, mix, { engine }, { releaseSong }] = await Promise.all([
    '/src/audio/clips/buffers.ts', '/src/audio/clips/long.ts', '/src/audio/clips/play.ts', '/src/audio/wav.ts', '/src/state/project.ts', '/src/state/schema.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/mix.ts', '/src/audio/engine.ts', '/src/app/health/release.ts'].map(load));
  const rate = 48000;
  /** Imports noise that is different for every seed. */
  const noise = async (seconds: number, seed: number) => {
    let a = seed;
    const x = Float32Array.from({ length: seconds * rate }, () => { a = (Math.imul(a, 1664525) + 1013904223) | 0; return a / 2 ** 33; });
    return (await buffers.importAudio(await (await encodeWav([x, x], rate, 24)).arrayBuffer(), `noise ${seed}`, 'audio/wav')).info;
  };
  const song = (clips: object[], bars = 40) => {
    const p = project.newProject(), ids = [...new Set(clips.map((c) => (c as { trackId: string }).trackId))];
    return { ...schema.parseProject({ ...p, bpm: 120, tracks: ids.map((id) => ({ ...project.newTrack('piano', id), id, kind: 'audio', volume: 1 })), sections: [{ ...p.sections[0], chords: [], notes: {}, bars, repeat: 1 }], playback: { ...p.playback, drumsOn: false, humanize: false }, master: { style: 'clean', volume: 1 } }), clips };
  };
  const opts = (p: never) => ({ bpm: 120, humanize: false, metronome: false, countIn: false, loop: null, mix: mix.mixLevels(p), desk: mix.deskOf(p) });
  Object.assign(window, { T: { rate, buffers, long, startClip, noise, song, opts, engine, releaseSong, arrange: renderArrangement, clip: daw.newClip, wait: (ms: number) => new Promise((ok) => { setTimeout(ok, ms); }) } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('a recording in pieces is the same recording, sample for sample', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { rate, buffers, long, clip, startClip } = T, info = await T.noise(50, 7), whole = await buffers.loadAsset(info.id, rate);
    const cut = await long.loadLong(info.id, rate, async () => whole);
    for (let k = 0; k * cut.size < cut.length; k++) await cut.load(k);
    const c = { ...clip({ trackId: 't', name: 'x', asset: info.id, start: 0, length: 40 }), offset: 1.2345, fadeIn: 0.5, fadeOut: 2 };
    const render = async (sound: unknown, time: number, into: number, seconds: number) => {
      const ctx = new OfflineAudioContext(2, rate * 45, rate);
      startClip(ctx, ctx.destination, c, sound, time, into, seconds);
      for (let at = 2; at < 45; at += 2) void ctx.suspend(at).then(async () => { await T.wait(4); await ctx.resume(); });
      return (await ctx.startRendering()).getChannelData(0);
    };
    const out: { diff: number; peak: number }[] = [];
    for (const [time, into, seconds] of [[0, 0, 60], [0.5, 0, 60], [1 / 3, 6.7, 60], [2, 6.7654, 17.3], [0.1, 31, 60]]) {
      // On a whole sample, where both ways begin at the same one.
      const at = Math.round(time * rate) / rate, from = (Math.round((into + c.offset) * rate) / rate) - c.offset;
      const a = await render(whole, at, from, seconds), b = await render(cut, at, from, seconds);
      let diff = 0, peak = 0;
      for (let i = 0; i < a.length; i++) { diff = Math.max(diff, Math.abs(a[i] - b[i])); peak = Math.max(peak, Math.abs(a[i])); }
      out.push({ diff, peak });
    }
    return out;
  });
  console.log(JSON.stringify(r));
  for (const x of r) { expect(x.peak).toBeGreaterThan(0.1); expect(x.diff).toBeLessThan(1e-6); }
});

test('a song that is too big for memory plays from the disk, also after a jump, and gives everything back', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { engine, buffers } = T, MB = 2 ** 20;
    buffers.budget.bytes = 40 * MB;
    const files = [];
    for (let i = 0; i < 4; i++) files.push(await T.noise(60, i + 1));
    const p = T.song(files.map((f: { id: string }, i: number) => T.clip({ trackId: `t${i}`, name: 'x', asset: f.id, start: 0, length: 60 })));
    // Another song was open until now.
    T.releaseSong();
    const empty = buffers.heldBytes(), started = await engine.start(T.arrange(p), T.opts(p), 0);
    /** The quietest twentieth of a second of the next `seconds`. */
    const quietest = async (seconds: number) => { let low = 9; for (let i = 0; i < seconds * 20; i++) { await T.wait(50); low = Math.min(low, engine.levels('master', 0.02).peak); } return low; };
    await T.wait(500);
    // Over the seam between the first two pieces.
    const first = await quietest(9), use = { ...buffers.memoryUse(), held: buffers.heldBytes() / MB };
    engine.seek(480 * 2 * 45.5);
    await T.wait(400);
    const jumped = await quietest(4), tick = engine.tick;
    engine.stop();
    T.releaseSong();
    return { started, empty, first, jumped, tick, use, after: buffers.heldBytes(), streamed: buffers.memoryUse().streamed };
  });
  console.log(JSON.stringify(r));
  expect(r.started).toMatchObject({ started: true, missing: [] });
  expect(r.empty).toBe(0);
  // Four files of 22 MB: one fits, three are read from the disk.
  expect(r.use.streamed).toBe(3);
  expect(r.use.held).toBeLessThan(75);
  // Each of the four reaches 0.25, so above 0.75 all of them are heard.
  expect(r.first).toBeGreaterThan(0.76); expect(r.jumped).toBeGreaterThan(0.76);
  expect(r.tick).toBeGreaterThan(480 * 2 * 47);
  expect(r.after).toBe(0); expect(r.streamed).toBe(0);
});

test('exports of a song that plays from the disk are whole, also when another song is opened meanwhile', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { engine, buffers, rate } = T, { renderPcm } = await import(/* @vite-ignore */ '/src/audio/renderAudio.ts' as string);
    const files: { id: string }[] = [];
    for (let i = 0; i < 4; i++) files.push(await T.noise(60, i + 1));
    const p = T.song(files.map((f, i) => T.clip({ trackId: `t${i}`, name: 'x', asset: f.id, start: 0, length: 60 }))), arr = T.arrange(p);
    const render = () => renderPcm(arr, { ...T.opts(p), project: p, sampleRate: rate, bits: 24, tail: 0 }) as Promise<Float32Array[]>;
    const want = (await render())[0], off = (x: Float32Array) => { let d = Math.abs(x.length - want.length); for (let i = 0; i < want.length; i++) d = Math.max(d, Math.abs(x[i] - want[i])); return d; };
    T.releaseSong();
    buffers.budget.bytes = 40 * 2 ** 20;
    // Playing first is what puts the recordings on the disk.
    const t = performance.now(); await engine.start(arr, T.opts(p), 0); const cut = performance.now() - t, { streamed } = buffers.memoryUse(); engine.stop();
    const t2 = performance.now(); await engine.start(arr, T.opts(p), 0); const again = performance.now() - t2; engine.stop();
    const small = off((await render())[0]);
    T.releaseSong();
    const going = render(); await T.wait(30); T.releaseSong();
    return { streamed, cut, again, peak: want.reduce((m, x) => Math.max(m, Math.abs(x)), 0), small, switched: off((await going)[0]) };
  });
  console.log(JSON.stringify(r));
  expect(r.streamed).toBe(3); expect(r.peak).toBeGreaterThan(0.5);
  expect(r.small).toBeLessThan(1e-6); expect(r.switched).toBeLessThan(1e-6);
});

test('a song that fits is held in memory as before, and looped recordings always are', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { buffers, rate } = T, a = await T.noise(50, 1), b = await T.noise(50, 2), use = (x: object[]) => buffers.loadShapes(x, rate).then((bad: string[]) => ({ bad, ...buffers.memoryUse() }));
    const clip = (f: { id: string }, o = {}) => ({ ...T.clip({ trackId: 't', name: 'x', asset: f.id, start: 0, length: 50 }), ...o });
    const fits = await use([clip(a), clip(b)]);
    buffers.budget.bytes = 2 ** 20;
    const looped = await use([clip(a, { loopLength: 2 }), clip(b)]), turned = await use([clip(a, { reverse: true }), clip(b)]);
    return { fits, looped, turned };
  });
  expect(r.fits).toMatchObject({ bad: [], streamed: 0 });
  expect(r.looped).toMatchObject({ bad: [], streamed: 1 });
  expect(r.turned).toMatchObject({ bad: [], streamed: 1 });
});
