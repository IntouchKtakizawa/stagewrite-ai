// The signal path of a channel, measured: effects beside their own input, and lines that move an instrument,
// the switch of an effect and the mute of a channel. Exported samples, and what the engine plays.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ importAudio }, { encodeWav }, { parseProject }, { renderArrangement }, { renderPcm }, mix, registry, { engine }, instruments, types, mixer, { PRESETS }, frozen, { renderFreeze }, { freeze }, { registerSet }, { holdSound }] = await Promise.all([
    '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/fx/registry.ts', '/src/audio/engine.ts', '/src/audio/instruments/index.ts', '/src/audio/fx/types.ts', '/src/state/mixer.ts', '/src/audio/instruments/presets/index.ts', '/src/audio/frozen.ts', '/src/features/mixer/freeze.ts', '/src/state/freeze.ts', '/src/audio/instruments/sets.ts', '/src/audio/instruments/sounds.ts'].map(load));
  const rate = 48000;
  const sound = async (name: string, seconds: number, f: (i: number) => number, sr = rate) => { const x = Float32Array.from({ length: Math.round(sr * seconds) }, (_, i) => f(i)); return { info: (await importAudio(await (await encodeWav([x, x], sr, 24)).arrayBuffer(), name, 'audio/wav')).info, x }; };
  let seed = 7; const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 1073741823.5 - 1) * 0.2; };
  const n = (pitch: number, start: number, dur: number, vel = 100) => ({ pitch, start, dur, vel });
  const synth = (preset: string, params = {}) => ({ type: 'synth', preset, name: preset, params });
  const line = (target: string, pts: [number, number, string?][], channel = 't1') => ({ id: channel + target, channel, target, on: true, points: pts.map(([tick, value, curve = 'linear'], i) => ({ id: `q${i}`, tick, value, curve })) });
  const ins = (id: string, type: string, params = {}, over = {}) => ({ id, type, on: true, params, ...over });
  const strip = (o = {}) => ({ inserts: [], sends: [], output: 'master', ...o });
  const song = ({ patch = null as object | null, notes = [] as object[], bars = 2, inserts = [] as object[], track = {}, ...over }) => parseProject({
    schemaVersion: 5, bpm: 120, genre: 'pop', sections: [{ name: 'A', repeat: 1, bars, chords: [], notes: { t1: notes } }], playback: { drumsOn: false, humanize: false }, master: { style: 'clean', volume: 1 },
    tracks: [{ id: 't1', name: 't1', instrument: 'piano', volume: 1, pan: 0, ...(patch ? { patch } : { kind: 'audio' }), ...track }], strips: { t1: strip({ inserts }) }, ...over });
  const render = async (p: never, o = {}) => (await renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mix.mixLevels(p), sampleRate: rate, bits: 24, project: p, ...o })) as Float32Array[];
  const renderArr = async (arr: unknown, p: unknown, m: unknown) => (await renderPcm(arr, { bpm: 120, humanize: false, mix: m, sampleRate: rate, bits: 24, project: p })) as Float32Array[];
  const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
  const peak = (x: Float32Array, a = 0, b = x.length) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(x[i])); return m; };
  const rms = (x: Float32Array, a: number, b: number) => { let s = 0; const i0 = Math.round(a * rate), i1 = Math.round(b * rate); for (let i = i0; i < i1; i++) s += x[i] * x[i]; return Math.sqrt(s / (i1 - i0)); };
  /** Difference of two renders against the level of the first, in decibels. */
  const apart = (a: Float32Array, b: Float32Array) => { let d = 0, s = 0; const len = Math.max(a.length, b.length); for (let i = 0; i < len; i++) { d += ((a[i] ?? 0) - (b[i] ?? 0)) ** 2; s += (a[i] ?? 0) ** 2; } return 10 * Math.log10((d + 1e-20) / (s + 1e-20)); };
  /** Middle of the spectrum in Hz at a place in seconds, and where half of its strength lies. */
  const centroid = (x: Float32Array, at: number, size = 4096) => {
    const i0 = Math.round(at * rate), re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = (x[i0 + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    for (let i = 1, j = 0; i < size; i++) { let bit = size >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
    for (let len = 2; len <= size; len <<= 1) for (let i = 0; i < size; i += len) for (let k = 0; k < len / 2; k++) { const w = (-2 * Math.PI * k) / len, c = Math.cos(w), s = Math.sin(w), a = i + k, b = a + len / 2, r = re[b] * c - im[b] * s, q = re[b] * s + im[b] * c; re[b] = re[a] - r; im[b] = im[a] - q; re[a] += r; im[a] += q; }
    let num = 0, den = 0; for (let k = 1; k < size / 2; k++) { const m = Math.hypot(re[k], im[k]); num += m * k; den += m; }
    return den > 1e-3 ? ((num / den) * rate) / size : 0;
  };
  const opts = (p: { playback: object }, loop: object | null = null) => ({ bpm: 120, humanize: false, metronome: false, countIn: false, loop, mix: frozen.liveMix(p), desk: frozen.liveDesk(p) });
  const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
  // On a busy computer the clock that the recorder is told now and then stands still for a block, so no two share a place.
  /** What the engine plays from `from` on, as it leaves the master channel, and how many seconds of it came before the first note of the clock. */
  /** Wait until the song has played for so many seconds. The clock of the sound is not that of the page. */
  let zero = 0;
  const until = async (s: number) => { while (engine.ctx.currentTime < zero + s) await wait(5); };
  const live = async (p: never, seconds: number, { from = 0, loop = null as object | null, during = async () => {} } = {}) => {
    const url = URL.createObjectURL(new Blob(["registerProcessor('zz-tape', class extends AudioWorkletProcessor { process([i]) { this.at = Math.max(currentFrame, (this.at ?? -128) + 128); this.port.postMessage([this.at / sampleRate, i.map((c) => c.slice())]); return true; } })"], { type: 'text/javascript' }));
    await engine.start(renderArrangement(p), opts(p, loop), from);
    const { ctx } = engine; await ctx.audioWorklet.addModule(url);
    const tape = new AudioWorkletNode(ctx, 'zz-tape', { channelCount: 2, channelCountMode: 'explicit' }), got: [number, Float32Array[]][] = [];
    tape.port.onmessage = (e: MessageEvent) => { if (e.data[1]?.length) got.push(e.data); };
    // Started again with the recorder in place, so that the beginning is on it.
    engine.stop(); await wait(100); await engine.start(renderArrangement(p), opts(p, loop), from);
    engine.player.desk.channels.get('master').after.connect(tape); tape.connect(ctx.destination);
    const at = zero = engine.timeOf(from) as number;
    await Promise.all([during(), until(seconds + 0.1)]);
    // A busy page hears of the last blocks late.
    while (!got.length || got[got.length - 1][0] < at + seconds + 0.05) await wait(5);
    engine.stop();
    const out = new Float32Array(Math.round((seconds + 0.2) * ctx.sampleRate));
    for (const [t, ch] of got) { const i0 = Math.round(t * ctx.sampleRate) - Math.round(at * ctx.sampleRate); ch[0].forEach((v, i) => { if (i0 + i >= 0 && i0 + i < out.length) out[i0 + i] = v; }); }
    tape.disconnect();
    return { x: out, rate: ctx.sampleRate as number };
  };
  Object.assign(window, { T: { sound, noise, n, synth, line, ins, strip, song, render, renderArr, db, peak, rms, apart, centroid, live, wait, until, clean: { unison: 1, detune: 0, spread: 0, drift: 0, mix: 0, sub: 0, noise: 0, width: 0, reso: 0, fenv: 0, fkey: 0, fvel: 0, lfoFilter: 0, lfoPitch: 0, lfoAmp: 0, lfoMix: 0, morph: 0, sustain: 1, attack: 0.01, drive: 0, ftype: 0 }, rate, mix, registry, engine, instruments, types, mixer, PRESETS, frozen, renderFreeze, freeze, registerSet, holdSound, opts, arrange: renderArrangement } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;
const all = <T,>(x: T[]) => JSON.stringify(x);

test.describe('effects beside their own input', () => {
  test('an effect that changes nothing, however late it is, equals its input at every blend', async ({ page }) => {
    test.setTimeout(120_000);
    const r = await inPage(page, async (T) => {
      const out: [string, number, number, number][] = [];
      for (const sr of [44100, 48000]) {
        const a = await T.sound('noise', 1, T.noise, sr), clips = [{ id: 'c', trackId: 't1', name: 'x', asset: a.info.id, start: 0, length: 1, offset: 0 }];
        // The limiter has nothing to do at this level. The others are bypassed, where they keep their latency.
        for (const [type, on] of [['limiter', true], ['vibrato', false], ['denoise', false], ['harmoniser', false], ['tune', false], ['wam-vowel', false]]) for (const mix of [0, 0.5, 0.77]) {
          const { latency } = T.registry.effectOf(type), late = typeof latency === 'function' ? latency(sr, {}) : latency ?? 0, [l] = await T.render(T.song({ clips, inserts: [T.ins('i', type, {}, { on, mix })] }), { sampleRate: sr });
          let worst = 0; for (let i = 300; i < sr - 300; i++) worst = Math.max(worst, Math.abs(l[i] - a.x[i]));
          out.push([`${type} ${sr}`, mix, late, Math.round(T.db(worst) * 10) / 10]);
        }
      }
      return out;
    });
    console.log('null', all(r));
    for (const [name, mix, , worst] of r) expect(worst, `${name} at ${mix}`).toBeLessThan(-80);
  });

  test('a blend is the sum of both, all of it is no blend, and a line moves it', async ({ page }) => {
    const r = await inPage(page, async (T) => {
      const a = await T.sound('sine', 4, (i: number) => 0.1 * Math.sin((2 * Math.PI * 440 * i) / 48000)), clips = [{ id: 'c', trackId: 't1', name: 'x', asset: a.info.id, start: 0, length: 4, offset: 0 }];
      const go = async (over: object, automation: object[] = []) => (await T.render(T.song({ clips, inserts: [T.ins('i', 'gain', { gain: 12 }, over)], automation })))[0];
      const dry = T.rms(a.x, 1, 1.5), full = await go({}), half = await go({ mix: 0.5 }), swept = await go({}, [T.line('fx:i:~mix', [[0, 0], [3840, 1]])]), g = T.rms(full, 1, 1.5) / dry;
      return { g, half: T.rms(half, 1, 1.5) / dry, swept: [0.5, 1, 2, 3, 3.8].map((t) => [T.rms(swept, t - 0.02, t + 0.02) / dry, 1 + (g - 1) * (t / 4)]) };
    });
    expect(r.half).toBeCloseTo((1 + r.g) / 2, 2);
    for (const [is, should] of r.swept) expect(Math.abs(is / should - 1)).toBeLessThan(0.01);
  });

  test('turned while the song plays, it does not click', async ({ page }) => {
    const r = await inPage(page, async (T) => {
      const a = await T.sound('sine', 4, (i: number) => 0.3 * Math.sin((2 * Math.PI * 200 * i) / 48000)), clips = [{ id: 'c', trackId: 't1', name: 'x', asset: a.info.id, start: 0, length: 4, offset: 0 }];
      const base = T.song({ clips, inserts: [T.ins('i', 'limiter'), T.ins('j', 'gain', { gain: -12 })] });
      // Only the effects change: a recording that is a new one begins again.
      const at = (mix = 1) => T.mixer.setInsertMix(T.mixer.setInsertMix(base, 'i', mix), 'j', mix), arr = T.arrange(base);
      const got = await T.live(at(), 2.6, { during: async () => { for (const m of [0.5, 0.1, 1, undefined, 0.3]) { await T.wait(420); T.engine.update(T.opts(at(m)), arr); } } });
      // A sine bends by a known amount from sample to sample. A click bends far more.
      const w = (2 * Math.PI * 200) / got.rate, from = Math.round(0.3 * got.rate), to = Math.round(2.4 * got.rate); let bend = 0;
      for (let i = from; i < to; i++) bend = Math.max(bend, Math.abs(got.x[i - 1] - 2 * got.x[i] + got.x[i + 1]));
      return { bend: bend / (0.3 * w * w), low: T.peak(got.x, from, to) };
    });
    console.log('blend click', all([r]));
    expect(r.low).toBeGreaterThan(0.05);
    expect(r.bend).toBeLessThan(1.6);
  });
});

test.describe('switches on lines', () => {
  test('bypass and mute go in steps, on time and without a click', async ({ page }) => {
    test.setTimeout(90_000);
    const r = await inPage(page, async (T) => {
      const a = await T.sound('sine', 4, (i: number) => 0.2 * Math.sin((2 * Math.PI * 200 * i) / 48000)), clips = [{ id: 'c', trackId: 't1', name: 'x', asset: a.info.id, start: 0, length: 4, offset: 0 }];
      const w = (2 * Math.PI * 200) / 48000, bend = (x: Float32Array, top: number) => { let m = 0; for (let i = 4800; i < 180000; i++) m = Math.max(m, Math.abs(x[i - 1] - 2 * x[i] + x[i + 1])); return m / (top * w * w); };
      const steps: [number, number, string][] = [[0, 1, 'hold'], [960, 0, 'hold'], [1920, 1, 'hold']], look = (x: Float32Array) => [0.5, 0.98, 1.05, 1.5, 1.98, 2.05, 3].map((t) => T.rms(x, t - 0.01, t + 0.01) / (0.2 * Math.SQRT1_2));
      const out: Record<string, { levels: number[]; bend: number }> = {};
      // One effect of each way of being built: gain is made of the browser's own nodes or a kernel, the vowel is hosted.
      for (const [type, params] of [['gain', { gain: -12 }], ['eq3', { low: -12 }], ['limiter', { gain: 6 }], ['wam-vowel', {}]]) for (const on of [true, false]) { const [x] = await T.render(T.song({ clips, inserts: [T.ins('i', type, params, { on })], automation: [T.line('fx:i:~on', steps)] })); out[`${type} ${on}`] = { levels: look(x), bend: bend(x, 0.2) }; }
      for (const mute of [false, true]) {
        const [x] = await T.render(T.song({ clips, track: { mute }, automation: [T.line('mute', steps)] })); out[`mute ${mute}`] = { levels: look(x), bend: bend(x, 0.2) };
        const [y] = await T.render(T.song({ clips, track: { mute, volume: 0 }, buses: [{ id: 'b', name: 'b', colour: 0, volume: 1, pan: 0, mute: false, solo: false }], strips: { t1: T.strip({ sends: [{ bus: 'b', level: 1, pre: true }] }) }, automation: [T.line('mute', steps)] })); out[`pre-fader ${mute}`] = { levels: look(y), bend: bend(y, 0.2) };
      }
      return out;
    });
    console.log('switch', JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, [v.levels.map((x) => Math.round(x * 1000) / 1000), Math.round(v.bend * 100) / 100]]))));
    for (const [name, { levels: [a, b, c, d, e, f, g], bend }] of Object.entries(r)) {
      const moved = /mute|pre/.test(name), off = [c, d, e], on = [a, b, f, g];
      if (moved) { on.forEach((x) => expect(x, name).toBeLessThan(0.001)); off.forEach((x) => expect(x, name).toBeGreaterThan(0.99)); } else { off.forEach((x) => expect(x, name).toBeCloseTo(1, 2)); on.forEach((x) => expect(Math.abs(x - 1), name).toBeGreaterThan(0.05)); }
      // A hard step of a whole sine would bend some thousand times as much as the sine itself.
      expect(bend, name).toBeLessThan(60);
    }
    expect(r['gain true'].levels[0]).toBeCloseTo(r['gain false'].levels[0], 4);
    expect(r['mute true'].levels[3]).toBeCloseTo(r['mute false'].levels[3], 4);
  });
});

test.describe('lines that move an instrument', () => {
  test('a line that stands still sounds as the knob does in that place', async ({ page }) => {
    test.setTimeout(300_000);
    const r = await inPage(page, async (T) => {
      const s = await T.sound('tone', 2, (i: number) => 0.3 * Math.sin(i * 0.0576) + 0.2 * Math.sin(i * 0.3) + 0.1 * Math.sin(i * 0.9)), ref = `asset:${s.info.id}`;
      const zone = { id: 'z1', sound: ref, root: 60, low: 0, high: 127, soft: 0, loud: 127, tune: 0, gain: 0.8, pan: 0.2, loopStart: 0, loopEnd: 0 };
      const notes = [T.n(48, 0, 900), T.n(64, 480, 900, 60), T.n(72, 1440, 400, 120)], lfo = { lfoRate: 4, lfoFilter: 6, lfoPitch: 0.2, lfoAmp: 20, fenv: 18, cutoff: 1500, reso: 6, fkey: 40, fvel: 10, mix: 40, sub: 20, noise: 10 };
      // An instrument that is fetched, made here instead of there.
      const made = new AudioBuffer({ length: s.x.length, sampleRate: T.rate, numberOfChannels: 1 }); made.copyToChannel(s.x, 0);
      T.registerSet({ id: 'test-set', name: 'Set', category: 'Keys', credit: '', base: '', files: [{ name: 'a', bytes: 1, hash: '' }], zones: [{ file: 'a', root: 60, lo: 0, hi: 127, gain: -3 }], params: { attack: 0.02 } }); T.holdSound('set:test-set:a', T.rate, made);
      const first = (engine: string) => T.PRESETS.find((p: { engine: string }) => p.engine === engine).id;
      const patches: [string, object][] = [['analog', T.synth(first('analog'), lfo)], ['analog hp', T.synth(first('analog'), { ...lfo, ftype: 2 })], ['analog bp', T.synth(first('analog'), { ...lfo, ftype: 3 })], ['fm', T.synth(first('fm'), { lfoRate: 4 })], ['string', T.synth(first('string'), {})], ['modal', T.synth(first('modal'), {})],
        ['sampler', { type: 'sampler', name: 's', sound: ref, params: {} }], ['zones', { type: 'zones', name: 'z', zones: [zone], params: {} }], ['samples', { type: 'samples', name: 'x', set: 'test-set', params: {} }]];
      const out: [string, number, number, boolean, number][] = [];
      for (const [name, patch] of patches) {
        const p0 = T.song({ patch, notes }), made = p0.tracks[0].patch;
        for (const d of T.instruments.movable(made)) for (const u of [0.1, 0.5, 0.85]) {
          const v = T.types.fromUnit(d, u), still = T.song({ patch: { ...made, params: { ...made.params, [d.id]: v } }, notes }), led = T.song({ patch, notes, automation: [T.line(`inst:${d.id}`, [[0, u]])] });
          const [a] = await T.render(still), [b] = await T.render(led);
          if (T.peak(a) > 1e-4) out.push([`${name} ${d.id}`, u, Math.round(T.apart(a, b)), !!T.instruments.liveOf(made, d.id), Math.round(T.db(T.peak(a.map((v: number, i: number) => v - b[i]))))]);
        }
      }
      return out;
    });
    const worst = [...r].sort((a, b) => b[2] - a[2]);
    console.log('flat lines', r.length, 'cases; worst live', all(worst.filter((x) => x[3]).slice(0, 12)), 'worst at the start', all(worst.filter((x) => !x[3]).slice(0, 6)));
    // A knob stops at 20 Hz after keys and touch have moved it, and a line does not: -90 dB at the very bottom.
    for (const [name, u, d, , most] of r) if (most > -85) expect(d, `${name} at ${u}`).toBeLessThan(-60);
  });

  test('a filter on a line sweeps a note that is held, and playing it, from anywhere, is what the export has', async ({ page }) => {
    test.setTimeout(120_000);
    const r = await inPage(page, async (T) => {
      const patch = T.synth('bass-reese', { ...T.clean, cutoff: 800 }), notes = [T.n(36, 0, 3800)];
      const d = T.instruments.movable(T.song({ patch }).tracks[0].patch).find((x: { id: string }) => x.id === 'cutoff'), u = (hz: number) => T.types.toUnit(d, hz);
      const p = T.song({ patch, notes, automation: [T.line('inst:cutoff', [[0, u(200)], [3840, u(8000)]])] }), [x] = await T.render(p), at = [0.3, 0.8, 1.3, 1.8, 2.3, 2.8, 3.3];
      // What the same note has with the knob standing where the line is at that moment.
      const should: number[] = []; for (const t of at) { const [y] = await T.render(T.song({ patch: { ...patch, params: { ...patch.params, cutoff: 200 * 40 ** ((t + 0.043) / 4) } }, notes })); should.push(T.centroid(y, t)); }
      const played = await T.live(p, 3.7), middle = await T.live(p, 1.6, { from: 1920 }), loop = await T.live(p, 2.9, { from: 960, loop: { start: 960, end: 1920 } });
      const part = await T.render(p, { from: 1920 }).catch(() => null);
      return { rate: played.rate, is: at.map((t) => T.centroid(x, t)), should, played: at.map((t) => T.centroid(played.x, t)), middle: [0.3, 0.8, 1.3].map((t) => T.centroid(middle.x, t)), part: part && [0.3, 0.8, 1.3].map((t) => T.centroid(part[0], t)), loop: [0.3, 0.8, 1.3, 1.8, 2.3].map((t) => T.centroid(loop.x, t)) };
    });
    console.log('sweep', JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? v.map(Math.round) : v]))));
    const near = (a: number, b: number, by: number, what: string) => expect(Math.abs(a / b - 1), what).toBeLessThan(by);
    r.is.forEach((v, i) => { near(v, r.should[i], 0.12, `line at ${i}`); near(r.played[i], v, 0.12, `played at ${i}`); });
    expect(r.is.at(-1)! / r.is[0]).toBeGreaterThan(4);
    // From the middle of the song and of the note, and round after round of a loop from its second second.
    [4, 5, 6].forEach((i, n) => near(r.middle[n], r.is[i], 0.12, `from the middle, ${n}`));
    [2, 3, 2, 3, 2].forEach((i, n) => near(r.loop[n], r.is[i], 0.12, `loop, ${n}`));
  });

  test('a line that appears, moves and goes while a note is held is heard in that note', async ({ page }) => {
    const r = await inPage(page, async (T) => {
      const patch = T.synth('bass-reese', { ...T.clean, cutoff: 300 }), notes = [T.n(36, 0, 3800)], p = T.song({ patch, notes }), led = T.song({ patch, notes, automation: [T.line('inst:cutoff', [[0, 0.9]])] });
      const got = await T.live(p, 3.2, { during: async () => { await T.until(0.8); T.engine.update(T.opts(led), T.arrange(led)); await T.until(1.6); T.engine.update(T.opts(p), T.arrange(p)); await T.until(2.3); T.engine.grip('t1', 'inst:cutoff', 0.8); await T.until(2.8); T.engine.letGo('t1', 'inst:cutoff'); } });
      return [0.4, 1.3, 2.1, 2.65, 3.05].map((t) => T.centroid(got.x, t));
    });
    console.log('hand', all(r.map(Math.round)));
    expect(r[1]).toBeGreaterThan(r[0] * 3); expect(r[2]).toBeLessThan(r[0] * 1.3); expect(r[3]).toBeGreaterThan(r[0] * 2.5); expect(r[4]).toBeLessThan(r[0] * 1.3);
  });

  test('the instrument can be changed after one of its knobs had a line', async ({ page }) => {
    const r = await inPage(page, async (T) => {
      const notes = [T.n(36, 0, 3800)], patch = T.synth('bass-reese', { ...T.clean, cutoff: 300 }), other = { type: 'samples', name: 'x', set: 'piano', params: {} };
      const led = T.song({ patch, notes, automation: [T.line('inst:cutoff', [[0, 0.9]])] }), bare = T.song({ patch, notes }), swapped = T.song({ patch: other, notes }), said: string[] = [];
      const change = (p: never) => { try { T.engine.update(T.opts(p), T.arrange(p)); } catch (e) { said.push(String(e)); } };
      const got = await T.live(led, 1.6, { during: async () => { await T.until(0.4); change(bare); await T.until(0.8); change(swapped); change(swapped); await T.until(1.2); change(bare); } });
      return { said, end: T.centroid(got.x, 0.2) };
    });
    expect(r.said).toEqual([]); expect(r.end).toBeGreaterThan(0);
  });

  test('what only a beginning can take is read there, and tempo, freezing and bouncing keep the line', async ({ page }) => {
    const r = await inPage(page, async (T) => {
      const base = { ...T.clean, cutoff: 2000, decay: 0.1, release: 0.05 }, notes = [T.n(48, 0, 800), T.n(48, 1920, 800)], id = 'bass-reese', go = async (o: object, r = {}) => (await T.render(T.song({ patch: T.synth(id, base), notes, ...o }), r))[0];
      const line = T.line('inst:attack', [[0, 0, 'hold'], [1920, 0.75, 'hold']]), d = T.instruments.movable(T.song({ patch: T.synth(id) }).tracks[0].patch).find((x: { id: string }) => x.id === 'attack');
      const led = await go({ automation: [line] }), a = await go({ patch: T.synth(id, { ...base, attack: T.types.fromUnit(d, 0) }) }), b = await go({ patch: T.synth(id, { ...base, attack: T.types.fromUnit(d, 0.75) }) }), half = 2 * T.rate - 200;
      const sweep = T.line('inst:cutoff', [[0, 0.2], [3840, 0.9]]), song = T.song({ patch: T.synth(id, { ...base, fenv: 0 }), notes: [T.n(36, 0, 3800)], automation: [sweep] }), [whole] = await T.render(song), bounced = T.mixer.bounceSong(song, 't1'), [alone] = await T.render(bounced);
      const slow = { ...song, tempo: [{ id: 'x', tick: 1920, bpm: 60 }] }, [late] = await T.render(slow).catch(() => [new Float32Array(0)]);
      return { first: T.apart(a.subarray(0, half), led.subarray(0, half)), second: T.apart(b.subarray(half), led.subarray(half)), differ: T.apart(a.subarray(half), led.subarray(half)), bounce: T.apart(whole, alone), before: [T.centroid(whole, 1), T.centroid(late, 1)], after: [T.centroid(whole, 3), T.centroid(late, 4)], long: [whole.length, late.length] };
    });
    console.log('start', JSON.stringify(r));
    expect(r.first).toBeLessThan(-60); expect(r.second).toBeLessThan(-60); expect(r.differ).toBeGreaterThan(-25);
    expect(r.bounce).toBeLessThan(-80);
    expect(Math.abs(r.before[1] / r.before[0] - 1)).toBeLessThan(0.05); expect(Math.abs(r.after[1] / r.after[0] - 1)).toBeLessThan(0.1);
    expect(r.long[1]).toBeGreaterThan(r.long[0] * 1.3);
  });

  test('a frozen channel sounds as it did, with a line for each new thing', async ({ page }) => {
    const r = await inPage(page, async (T) => {
      const steps: [number, number, string][] = [[0, 0, 'hold'], [960, 1, 'hold'], [1920, 0, 'hold']], sweep = T.line('inst:cutoff', [[0, 0.3], [3840, 0.9]]);
      const p = T.song({ patch: T.synth('bass-reese', { ...T.clean, cutoff: 800 }), notes: [T.n(36, 0, 1800), T.n(48, 1900, 1800)], inserts: [T.ins('i', 'distortion', { drive: 12 }, { mix: 0.4 }), T.ins('j', 'eq3', { low: -12 }, { on: false })],
        automation: [sweep, T.line('inst:attack', [[0, 0, 'hold'], [1800, 0.5, 'hold']]), T.line('fx:i:~mix', [[0, 1], [3840, 0]]), T.line('fx:j:~on', steps), T.line('mute', [[0, 0, 'hold'], [2400, 1, 'hold'], [2880, 0, 'hold']])] });
      const [whole] = await T.render(p), f = T.freeze(p, 't1', await T.renderFreeze(p, 't1', { sampleRate: T.rate })), spec = T.frozen.liveDesk(f);
      const [live] = await T.renderArr(T.frozen.liveArrangement(f), { ...f, strips: spec.strips, automation: spec.lanes }, T.frozen.liveMix(f));
      // At the edges of the mute the frozen sound has no effect to wait for, so its curve of 3 ms is a millisecond off.
      const parts = [0, 0.5, 1, 1.5, 2, 3.1, 3.5].map((t) => Math.round(T.apart(whole.subarray(t * T.rate, t * T.rate + 14000), live.subarray(t * T.rate, t * T.rate + 14000))));
      const plain = T.song({ patch: T.synth('bass-reese', { ...T.clean, cutoff: 800 }), notes: [T.n(36, 0, 1800), T.n(48, 1900, 1800)] }), [bare] = await T.render(plain);
      return { parts, moved: T.apart(whole, bare), muted: T.rms(whole, 2.55, 2.95) };
    });
    console.log('freeze', JSON.stringify(r));
    for (const d of r.parts) expect(d).toBeLessThan(-100); expect(r.moved).toBeGreaterThan(-20); expect(r.muted).toBeLessThan(1e-5);
  });
});
