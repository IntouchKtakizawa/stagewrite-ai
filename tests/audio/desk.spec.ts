// What comes out of the desk, measured on exported samples: recordings, effects, sends, buses,
// automation and delay compensation.
import { expect, test, type Page } from '@playwright/test';

// The app stops the engine when it opens its song, so wait until it has.
test.beforeEach(async ({ page }) => { await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300); await page.evaluate(setup); });

/** Helpers that live in the page. Songs here have a clean master, so what goes in can be compared with what comes out. */
async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ importAudio }, { encodeWav }, schema, project, daw, { renderArrangement }, { renderPcm }, mix, registry] = await Promise.all([
    load('/src/audio/clips/buffers.ts'), load('/src/audio/wav.ts'), load('/src/state/schema.ts'), load('/src/state/project.ts'), load('/src/state/daw.ts'), load('/src/audio/arrange.ts'), load('/src/audio/renderAudio.ts'), load('/src/audio/mix.ts'), load('/src/audio/fx/registry.ts')]);
  const rate = 48000;
  const sound = async (name: string, seconds: number, l: (t: number, i: number) => number, r = l) => {
    const n = Math.round(rate * seconds), ch = [l, r].map((f) => Float32Array.from({ length: n }, (_, i) => f(i / rate, i)));
    return (await importAudio(await (await encodeWav(ch, rate, 24)).arrayBuffer(), name, 'audio/wav')).info;
  };
  const song = (tracks: number, over = {}) => {
    const p = project.newProject();
    const audio = Array.from({ length: tracks }, (_, i) => ({ ...project.newTrack('piano', `Audio ${i + 1}`), id: `t${i + 1}`, kind: 'audio', volume: 1 }));
    return schema.parseProject({ ...p, bpm: 120, tracks: audio, sections: [{ ...p.sections[0], chords: [], notes: {}, bars: 2, repeat: 1 }], playback: { ...p.playback, drumsOn: false }, master: { style: 'clean', volume: 1 }, ...over });
  };
  const render = async (p: never, o = {}) => (await renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mix.mixLevels(p), sampleRate: rate, bits: 24, project: p, ...o })) as Float32Array[];
  const rms = (x: Float32Array, a: number, b: number) => { let s = 0; const i0 = Math.round(a * rate), i1 = Math.round(b * rate); for (let i = i0; i < i1; i++) s += x[i] * x[i]; return Math.sqrt(s / (i1 - i0)); };
  const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
  Object.assign(window, { T: { sound, song, render, rms, db, rate, clip: daw.newClip, fx: registry.newInsert } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('a recording comes out where it was put, sample for sample', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    let seed = 7; const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 1073741823.5 - 1) * 0.5; };
    const keep: number[] = [], a = await T.sound('noise', 1, (_t: number, i: number) => (keep[i] = noise()), (t: number) => Math.sin(t * 900) * 0.3);
    const p = T.song(1); p.clips = [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 480, length: 0.5, offset: 0.25 })];
    const [l, rr] = await T.render(p);
    let worst = 0; for (let i = 200; i < 23800; i++) worst = Math.max(worst, Math.abs(l[24000 + i] - keep[12000 + i]));
    return { worst: T.db(worst), before: T.rms(l, 0, 0.499), after: T.rms(l, 1.01, 1.5), right: T.rms(rr, 0.55, 0.95), seconds: l.length / T.rate };
  });
  expect(r.worst).toBeLessThan(-100);
  expect([r.before, r.after]).toEqual([0, 0]);
  expect(r.right).toBeGreaterThan(0.15);
  expect(r.seconds).toBeCloseTo(6, 3);
});

test('effects change the sound that is exported, and bypassing brings the original back', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const a = await T.sound('two tones', 2, (t: number) => 0.4 * Math.sin(2 * Math.PI * 60 * t) + 0.4 * Math.sin(2 * Math.PI * 1000 * t));
    const run = async (inserts: object[]) => { const p = T.song(1); p.clips = [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 0, length: 2 })]; p.strips = { t1: { inserts, sends: [], output: 'master' } }; return T.render(p); };
    const level = (x: Float32Array, hz: number) => { let re = 0, im = 0; const n = 48000; for (let i = 0; i < n; i++) { const w = (2 * Math.PI * hz * i) / T.rate; re += x[24000 + i] * Math.cos(w); im += x[24000 + i] * Math.sin(w); } return T.db((2 * Math.hypot(re, im)) / n); };
    const [dry] = await run([]), [eq] = await run([T.fx('eq3', { low: -18, lowHz: 250 })]), [off] = await run([{ ...T.fx('eq3', { low: -18 }), on: false }]);
    const [comp] = await run([T.fx('compressor', { threshold: -30, ratio: 8 })]), [verb] = await run([T.fx('reverb', { decay: 4, mix: 50 })]), [lim] = await run([T.fx('limiter', { gain: 18, ceiling: -3 })]);
    let diff = 0; for (let i = 0; i < dry.length; i++) diff = Math.max(diff, Math.abs(dry[i] - off[i]));
    let peak = 0; for (const x of lim) peak = Math.max(peak, Math.abs(x));
    return { dry60: level(dry, 60), eq60: level(eq, 60), eq1k: level(eq, 1000), dry1k: level(dry, 1000), diff, comp: T.db(T.rms(comp, 1, 1.9)) - T.db(T.rms(dry, 1, 1.9)), ring: T.db(T.rms(verb, 2.5, 3)), dryRing: T.db(T.rms(dry, 2.5, 3)), verbSeconds: verb.length / T.rate, peak: T.db(peak), louder: T.db(T.rms(lim, 1, 1.9)) - T.db(T.rms(dry, 1, 1.9)) };
  });
  console.log(JSON.stringify(r));
  expect(r.eq60 - r.dry60).toBeLessThan(-16);
  expect(Math.abs(r.eq1k - r.dry1k)).toBeLessThan(0.6);
  expect(r.diff).toBeLessThan(1e-6);
  expect(r.comp).toBeLessThan(-10);
  expect(r.ring).toBeGreaterThan(-50);
  expect(r.dryRing).toBeLessThan(-150);
  expect(r.verbSeconds).toBeGreaterThan(8);
  expect(r.peak).toBeLessThanOrEqual(-2.95);
  // The tones peak at -1.9 dB and the ceiling is -3: held steadily just under it, not pumped down.
  expect(Math.abs(r.louder + 1)).toBeLessThan(0.3);
});

test('late effects do not smear parallel paths', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const click = await T.sound('click', 0.5, (_t: number, i: number) => (i === 4800 ? 0.5 : 0));
    const p = T.song(2), clip = (t: string) => T.clip({ trackId: t, name: 'x', asset: click.id, start: 0, length: 0.5 });
    p.clips = [clip('t1'), clip('t2')];
    p.buses = [{ id: 'b', name: 'B', colour: 0, volume: 1, pan: 0, mute: false, solo: false }];
    // One path is plain. The other goes through a limiter, then partly through a bus with another one.
    p.strips = { t2: { inserts: [T.fx('limiter')], sends: [{ bus: 'b', level: 0.5, pre: false }], output: 'master' }, b: { inserts: [T.fx('limiter')], sends: [], output: 'master' } };
    const [l] = await T.render(p), hits: [number, number][] = [];
    l.forEach((x: number, i: number) => { if (Math.abs(x) > 0.001) hits.push([i, x]); });
    return hits;
  });
  expect(r).toHaveLength(1);
  expect(r[0][0]).toBe(4800);
  expect(r[0][1]).toBeCloseTo(1.25, 2);
});

test('buses, solo, mute and automation decide what is heard', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const tone = await T.sound('tone', 4, (t: number) => 0.5 * Math.sin(2 * Math.PI * 440 * t));
    const make = (over: object) => { const p = T.song(2, over); p.clips = [T.clip({ trackId: 't1', name: 'x', asset: tone.id, start: 0, length: 4 })]; return p; };
    const bus = (o = {}) => ({ id: 'b', name: 'B', colour: 0, volume: 0.5, pan: 0, mute: false, solo: false, ...o });
    const at = async (p: never, a = 1, b = 1.5) => { const [l] = await T.render(p); return T.db(T.rms(l, a, b) / 0.35355); };
    const strips = (output: string, sends: object[] = []) => ({ t1: { inserts: [], sends, output } });
    const p = (o: object) => Object.assign(make({}), o);
    const lane = (target: string, points: [number, number, string?][]) => ({ id: target, channel: 't1', target, on: true, points: points.map(([tick, value, curve = 'linear'], i) => ({ id: `${i}`, tick, value, curve })) });
    const fade = p({ automation: [lane('volume', [[0, 1], [7680 / 2, 0]])] }), step = p({ automation: [lane('volume', [[0, 1, 'hold'], [960, 0.25, 'hold']])] });
    const eq = T.fx('gain'), fx = p({ strips: { t1: { inserts: [eq], sends: [], output: 'master' } }, automation: [lane(`fx:${eq.id}:gain`, [[0, 0.6, 'hold'], [960, 0.5, 'hold']])] });
    const range = await T.render(p({}), { range: { start: 480, end: 960 }, tail: 0 });
    return {
      plain: await at(p({})), bus: await at(p({ buses: [bus()], strips: strips('b') })), send: await at(p({ buses: [bus()], strips: strips('master', [{ bus: 'b', level: 1, pre: false }]) })),
      busMuted: await at(p({ buses: [bus({ mute: true })], strips: strips('b') })), otherSolo: await at(p({ tracks: make({}).tracks.map((t: { id: string }) => ({ ...t, solo: t.id === 't2' })) })),
      busSolo: await at(p({ buses: [bus({ solo: true })], strips: strips('master', [{ bus: 'b', level: 1, pre: false }]) })),
      fade: [await at(fade, 0.9875, 1.0125), await at(fade, 1.9875, 2.0125), await at(fade, 2.9875, 3.0125)], step: [await at(step, 0.5, 0.99), await at(step, 1.01, 1.5)], fx: [await at(fx, 0.5, 0.99), await at(fx, 1.02, 1.5)], range: range[0].length / T.rate,
    };
  });
  console.log(JSON.stringify(r));
  const near = (a: number, b: number, by = 0.1) => expect(Math.abs(a - b)).toBeLessThan(by);
  near(r.plain, 0); near(r.bus, -6.02); near(r.send, 3.52); near(r.busSolo, -6.02);
  expect(r.busMuted).toBeLessThan(-120); expect(r.otherSolo).toBeLessThan(-120);
  near(r.fade[0], 20 * Math.log10(0.75)); near(r.fade[1], -6.02); near(r.fade[2], 20 * Math.log10(0.25), 0.2);
  near(r.step[0], 0); near(r.step[1], -12.04);
  near(r.fx[0], 0); near(r.fx[1], -6);
  expect(r.range).toBeCloseTo(0.5, 4);
});

test('playback sounds like the export', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ engine }, { renderArrangement }, mix] = await Promise.all([load('/src/audio/engine.ts'), load('/src/audio/arrange.ts'), load('/src/audio/mix.ts')]);
    const tone = await T.sound('tone', 4, (t: number) => 0.5 * Math.sin(2 * Math.PI * 440 * t));
    const p = T.song(1); p.clips = [T.clip({ trackId: 't1', name: 'x', asset: tone.id, start: 0, length: 4 })];
    p.strips = { t1: { inserts: [T.fx('gain', { gain: -6 }), T.fx('limiter')], sends: [], output: 'master' } };
    const opts = (q: typeof p) => ({ bpm: 120, humanize: false, metronome: false, countIn: false, loop: null, mix: mix.mixLevels(q), desk: mix.deskOf(q) });
    const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
    const level = () => { const x = new Float32Array(1024); engine.analyser.getFloatTimeDomainData(x); return T.db(Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length) / 0.35355); };
    const started = await engine.start(renderArrangement(p), opts(p), 0);
    // The audio device takes its time to answer on a busy machine. From then on the song must keep time.
    for (let n = 0; n < 500 && engine.tick <= 0; n++) await wait(10);
    const from = engine.tick, at = engine.ctx.currentTime; await wait(600); const live = level(), tick = engine.tick - from, due = (engine.ctx.currentTime - at) * 960;
    // Joining in the middle, moving the clip away while it sounds, and putting it back.
    engine.seek(1920); await wait(400); const sought = level();
    const moved = { ...p, clips: [{ ...p.clips[0], start: 7000 }] }; engine.update(opts(moved), renderArrangement(moved)); await wait(300); const gone = level();
    engine.update(opts(p), renderArrangement(p)); await wait(300); const back = level();
    const quiet = { ...p, strips: { t1: { ...p.strips.t1, inserts: [{ ...p.strips.t1.inserts[0], params: { gain: -18 } }, p.strips.t1.inserts[1]] } } }; engine.update(opts(quiet), renderArrangement(quiet)); await wait(300); const turned = level();
    engine.stop(); await wait(200);
    return { started, live, tick, due, sought, gone, back, turned, stopped: level() };
  });
  console.log(JSON.stringify(r));
  expect(r.started).toMatchObject({ started: true, missing: [] });
  for (const x of [r.live, r.sought, r.back]) expect(Math.abs(x + 6)).toBeLessThan(0.4);
  expect(Math.abs(r.turned + 18)).toBeLessThan(0.4);
  expect(r.gone).toBeLessThan(-80); expect(r.stopped).toBeLessThan(-80);
  expect(r.due).toBeGreaterThan(300); expect(Math.abs(r.tick - r.due)).toBeLessThan(60);
});
