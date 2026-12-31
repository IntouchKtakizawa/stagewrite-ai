// Pitch correction, doubling, harmony, the tuner, amplifiers and cabinets as they run in the audio thread
// and in an exported song, and what they cost.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ importAudio }, { encodeWav }, schema, project, daw, { renderArrangement }, { renderPcm }, mix, registry, host, voices, types, kernels, native, chains] = await Promise.all([
    '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/fx/registry.ts', '/src/audio/fx/host.ts', '/src/audio/fx/kernels/testVoices.ts', '/src/audio/fx/types.ts', '/src/audio/fx/kernels/index.ts', '/src/audio/fx/native.ts', '/src/audio/fx/chains.ts'].map(load));
  const rate = 48000;
  /** Plays a sound through a channel of a song with these effects, and exports it. */
  const song = async (x: Float32Array, inserts: object[]) => {
    const info = (await importAudio(await (await encodeWav([x, x], rate, 24)).arrayBuffer(), 'voice', 'audio/wav')).info, p = project.newProject();
    const track = { ...project.newTrack('piano', 'Voice'), id: 't1', kind: 'audio', volume: 1 };
    const s = schema.parseProject({ ...p, bpm: 120, tracks: [track], sections: [{ ...p.sections[0], chords: [], notes: {}, bars: 2, repeat: 1 }], playback: { ...p.playback, drumsOn: false }, master: { style: 'clean', volume: 1 } });
    s.clips = [daw.newClip({ trackId: 't1', name: 'x', asset: info.id, start: 0, length: x.length / rate })];
    s.strips = { t1: { inserts, sends: [], output: 'master' } };
    return (await renderPcm(renderArrangement(s), { bpm: 120, humanize: false, mix: mix.mixLevels(s), sampleRate: rate, bits: 24, project: s })) as Float32Array[];
  };
  /** Runs one effect node over a sound. */
  const node = async (x: Float32Array, type: string, params: object = {}, during?: (ctx: OfflineAudioContext, fx: { apply(i: object, held: Set<string>): void; watch(fn: (v: number) => void): () => void }, insert: object) => void) => {
    const ctx = new OfflineAudioContext(2, x.length, rate), insert = registry.newInsert(type, params);
    await host.prepareFx(ctx, [insert]);
    const fx = host.makeFx(ctx, insert, (m: string) => { throw new Error(m); }), b = ctx.createBuffer(1, x.length, rate), src = ctx.createBufferSource();
    b.getChannelData(0).set(x); src.buffer = b; src.connect(fx.input); fx.output.connect(ctx.destination); src.start();
    during?.(ctx, fx, insert);
    const from = performance.now(), out = await ctx.startRendering();
    return { l: out.getChannelData(0), r: out.getChannelData(1), ms: performance.now() - from, latency: Math.round(fx.latency * rate) };
  };
  Object.assign(window, { T: { rate, song, node, voices, fx: registry.newInsert, types, kernels: kernels.KERNELS, native: native.NATIVE, chains: chains.CHAINS } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('a singer in an exported song is put in tune and stays in time', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { sing, centsOff, span, rmsDb } = T.voices, x = sing(T.rate, { seconds: 2, vowel: 'aFemale', breath: 0.1, hiss: 0.05, pitch: (t: number) => (t < 0.3 || t > 1.7 ? null : 64.35) });
    const [dry] = await T.song(x, []), [same] = await T.song(x, [T.fx('tune', { strength: 0 })]), [tuned] = await T.song(x, [T.fx('tune', { mode: 1, speed: 20 })]);
    const mean = (y: Float32Array) => centsOff(y, T.rate, 64, span(0.6, 1.5)).reduce((a: number, b: number) => a + b, 0) / 90;
    return { dry: mean(dry), tuned: mean(tuned), untouched: rmsDb(same.map((v: number, i: number) => v - dry[i]), 0, 90000), consonant: rmsDb(tuned.map((v: number, i: number) => v - dry[i]), 0, 13000), level: rmsDb(tuned, 30000, 70000) - rmsDb(dry, 30000, 70000) };
  });
  console.log(JSON.stringify(r));
  expect(r.dry).toBeGreaterThan(33);
  expect(Math.abs(r.tuned)).toBeLessThan(2);
  // Desk and song line the late effect up with the rest, to the sample.
  expect(r.untouched).toBeLessThan(-110);
  expect(r.consonant).toBeLessThan(-110);
  expect(Math.abs(r.level)).toBeLessThan(1.5);
});

test('the pitch that is heard is reported from the audio thread', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const x = T.voices.sing(T.rate, { seconds: 3, vowel: 'uMale', pitch: () => 52.2 }), out: Record<string, number[]> = {};
    for (const type of ['tune', 'tuner', 'harmoniser']) { const seen: number[] = []; await T.node(x, type, {}, (c: OfflineAudioContext, fx: { watch(fn: (v: number) => void): void }) => {
      // The request to report goes to the audio thread as a message, which an export would outrun.
      void c.suspend(0.05).then(async () => { fx.watch((v) => seen.push(v)); await new Promise((ok) => setTimeout(ok, 100)); void c.resume(); });
    }); await new Promise((ok) => setTimeout(ok, 50)); out[type] = [seen.length, seen.at(-1) ?? 0]; }
    return out;
  });
  console.log(JSON.stringify(r));
  for (const [count, last] of Object.values(r)) { expect(count).toBeGreaterThan(20); expect(last).toBeCloseTo(52.2, 1); }
});

test('cabinets shape the sound at once, take a file of the user, and change without a click', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const n = T.rate, { levelAt, clicks, rmsDb } = T.voices, click = new Float32Array(n / 2); click[1000] = 1;
    const first = (x: Float32Array) => x.findIndex((v) => Math.abs(v) > 0.005);
    const a = await T.node(click, 'cab', { cabinet: 2 }), b = await T.node(click, 'cab', { cabinet: 4 });
    const at = (x: Float32Array, hz: number) => { let c = 0, s = 0; x.forEach((v, i) => { c += v * Math.cos((2 * Math.PI * hz * i) / n); s += v * Math.sin((2 * Math.PI * hz * i) / n); }); return 20 * Math.log10(Math.hypot(c, s)); };
    // A response of the user's: silence, then two clicks 100 samples apart.
    const cab = T.native.find((e: { id: string }) => e.id === 'cab'), ctx = new OfflineAudioContext(2, n / 2, n), file = ctx.createBuffer(1, 4000, n), src = ctx.createBufferSource(), sound = ctx.createBuffer(1, n / 2, n);
    file.getChannelData(0)[700] = 0.5; file.getChannelData(0)[800] = 0.25; sound.getChannelData(0).set(click); src.buffer = sound;
    const parts = cab.build(ctx, T.types.fillParams(cab.params, { lowcut: 20, highcut: 20000 }), file); src.connect(parts.input); parts.output.connect(ctx.destination); src.start();
    const own = (await ctx.startRendering()).getChannelData(0);
    // Turning a knob in the middle of a tone.
    const tone = Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / n));
    const turned = await T.node(tone, 'cab', { cabinet: 1 }, (c: OfflineAudioContext, fx: { apply(i: object, held: Set<string>): void }, insert: { params: object }) => { void c.suspend(0.5).then(async () => { fx.apply({ ...insert, params: { ...insert.params, cabinet: 4, level: -6 } }, new Set()); await new Promise((ok) => setTimeout(ok, 200)); void c.resume(); }); });
    // Dragging a knob: a new place every 100 ms.
    const dragged = await T.node(tone, 'cab', { cabinet: 1 }, (c: OfflineAudioContext, fx: { apply(i: object, held: Set<string>): void }, insert: { params: object }) => { for (let k = 1; k <= 8; k++) void c.suspend(0.1 * k).then(async () => { fx.apply({ ...insert, params: { ...insert.params, position: k * 10 } }, new Set()); await new Promise((ok) => setTimeout(ok, 100)); void c.resume(); }); });
    let dip = 0; for (let i = 4800; i < 46000; i += 240) dip = Math.min(dip, rmsDb(dragged.l, i, i + 654) - rmsDb(dragged.l, 3000, 4308));
    // Every control through the real node, from one end to the other.
    const cabParams = T.native.find((e: { id: string }) => e.id === 'cab').params, pink = T.voices.pluck(n, [28, 40, 52], 0.5), idle: string[] = [];
    for (const d of cabParams) { const [lo, hi] = [(await T.node(pink, 'cab', { [d.id]: d.min })).l, (await T.node(pink, 'cab', { [d.id]: d.max })).l], diff = rmsDb(lo.map((v: number, i: number) => v - hi[i])) - rmsDb(lo); if (!(diff > -30)) idle.push(`${d.id} ${diff.toFixed(0)}`); }
    const cutLow = await T.node(click, 'cab', { lowcut: 500 }), cutHigh = await T.node(click, 'cab', { highcut: 1500 }), plain = await T.node(click, 'cab', {});
    const still = await T.node(tone, 'cab', { cabinet: 1 }), after = await T.node(tone, 'cab', { cabinet: 4, level: -6 });
    return { idle, dip, dragClicks: clicks(dragged.l, n, 2000), cuts: [at(cutLow.l, 100) - at(plain.l, 100), at(cutHigh.l, 5000) - at(plain.l, 5000)], starts: [first(a.l), first(b.l)], top: at(a.l, 10000), body: at(a.l, 150), bass: [at(a.l, 45), at(b.l, 45)], own: [own[1008], own[1108]].map((v) => v / own[1008]), ownAt: own.reduce((k, v, i) => (Math.abs(v) > Math.abs(own[k]) ? i : k), 0), clicks: [clicks(still.l, n, 2000), clicks(turned.l, n, 2000)], changed: levelAt(turned.l, n, 220, 36000, 48000) - levelAt(after.l, n, 220, 36000, 48000), quiet: rmsDb(turned.l, 24000, 26000) - rmsDb(still.l, 24000, 26000) };
  });
  console.log(JSON.stringify(r));
  expect(r.idle).toEqual([]); expect(r.cuts[0]).toBeLessThan(-15); expect(r.cuts[1]).toBeLessThan(-15);
  expect(r.dragClicks).toBeLessThan(-75); expect(r.dip).toBeGreaterThan(-4);
  for (const s of r.starts) { expect(s).toBeGreaterThanOrEqual(1000); expect(s).toBeLessThan(1006); }
  expect(r.top).toBeLessThan(r.body - 18); expect(r.bass[1] - r.bass[0]).toBeGreaterThan(5);
  // The silence in front of the user's response is cut off, all but eight samples.
  expect(r.ownAt).toBeGreaterThanOrEqual(1007); expect(r.ownAt).toBeLessThanOrEqual(1010); expect(r.own[1]).toBeCloseTo(0.5, 1);
  expect(r.clicks[1]).toBeLessThan(-75); expect(Math.abs(r.changed)).toBeLessThan(0.2); expect(r.quiet).toBeGreaterThan(-8);
});

test('an amplifier and a cabinet make a guitar in an exported song sound like one', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const x = T.voices.pluck(T.rate, [40, 47, 52], 2), chain = T.chains.find((c: { name: string }) => c.name === 'Classic Rock').inserts.filter((i: { type: string }) => ['amp', 'cab'].includes(i.type));
    const [dry] = await T.song(x, []), [wet] = await T.song(x, chain.map((i: { type: string; params: object }) => T.fx(i.type, i.params)));
    const { rmsDb } = T.voices, first = (y: Float32Array) => y.findIndex((v) => Math.abs(v) > 0.02);
    return { fall: [rmsDb(dry, 60000, 90000) - rmsDb(dry, 3000, 12000), rmsDb(wet, 60000, 90000) - rmsDb(wet, 3000, 12000)], starts: [first(dry), first(wet)], level: rmsDb(wet, 3000, 90000) };
  });
  console.log(JSON.stringify(r));
  // Distortion holds a note longer than the string does.
  expect(r.fall[1] - r.fall[0]).toBeGreaterThan(5);
  expect(Math.abs(r.starts[0] - r.starts[1])).toBeLessThan(60);
  expect(r.level).toBeGreaterThan(-24);
});

test('none of it is too heavy for real time', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const seconds = 12, voice = T.voices.sing(T.rate, { seconds, vowel: 'aMale', breath: 0.1, hiss: 0.05, pitch: (t: number) => (t % 1 < 0.15 ? null : 45 + 4 * Math.sin(t)) }), out: Record<string, number[]> = {};
    const best = async (type: string, p: object) => Math.min((await T.node(voice, type, p)).ms, (await T.node(voice, type, p)).ms);
    const nothing = await best('gain', {});
    const cases: [string, string, Record<string, number>][] = [['gain', 'gain', {}], ['tune', 'tune', { transpose: 3, range: 2 }], ['tune soprano', 'tune', { transpose: 3, range: 0 }], ['doubler 4', 'doubler', { voices: 1 }], ['harmoniser', 'harmoniser', { second: 3 }], ['tuner', 'tuner', {}], ['amp clean', 'amp', { model: 0 }], ['amp high gain', 'amp', { model: 2 }], ['wah', 'wah', { mode: 1 }], ['octaver', 'octaver', {}], ['cab', 'cab', {}]];
    for (const [name, type, p] of cases) {
      const ms = await best(type, p), k = T.kernels.find((e: { id: string }) => e.id === type);
      // The slowest blocks: work that comes in bursts can break up the sound although the average is low.
      const times: number[] = [];
      if (k) { const kernel = k.create(T.rate), params = T.types.fillParams(k.params, p), a = new Float32Array(128), b = new Float32Array(128), c = new Float32Array(128), d = new Float32Array(128); for (let i = 0; i + 128 <= voice.length; i += 128) { a.set(voice.subarray(i, i + 128)); b.set(a); const t = performance.now(); kernel.process(a, b, c, d, 128, params); times.push(performance.now() - t); } times.sort((x, y) => x - y); }
      out[name] = [ms / (seconds * 10), (ms - nothing) / (seconds * 10), times.length ? times[Math.floor(times.length * 0.999)] : 0];
    }
    return out;
  });
  console.log('% of real time in the audio thread, % above an effect that does nothing, slowest block in a thousand (ms of 2.67):\n' + Object.entries(r).map(([k, v]) => `  ${k}: ${v.map((x) => x.toFixed(2)).join(' | ')}`).join('\n'));
  // Generous: other programs may be keeping this computer busy.
  for (const [name, [all]] of Object.entries(r)) expect(all, name).toBeLessThan(25);
});
