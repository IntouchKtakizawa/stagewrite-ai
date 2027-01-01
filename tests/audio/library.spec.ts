// Recorded instruments of the library: how cleanly they are brought to a pitch, whether playback and export choose
// the same recordings, and whether anything clicks when a note is cut short, goes round or is joined half way.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [catalogue, lib, voice, tempo, { encodeWav }, project, notes, arrange, render, mix, eng, quality, perf] = await Promise.all(['/src/audio/library/catalogue.ts', '/src/audio/library/load.ts', '/src/audio/library/voice.ts', '/src/music/tempo.ts', '/src/audio/wav.ts', '/src/state/project.ts', '/src/music/notes.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/engine.ts', '/src/audio/quality.ts', '/src/audio/performance/index.ts'].map(load));
  const RATE = 48000, files = new Map<string, ArrayBuffer>(), real = window.fetch.bind(window);
  window.fetch = (async (url: RequestInfo | URL, o?: RequestInit) => { const f = files.get(String(url).split('/').pop()!); return f && String(url).includes('/test@') ? new Response(f.slice(0)) : real(url, o); }) as typeof fetch;
  /** An instrument made of these sounds, which are calculated here. */
  const give = async (zones: { file: string; root: number; lo: number; hi: number; x: Float32Array }[], sound = {}) => {
    for (const z of zones) files.set(z.file, await (await encodeWav([z.x, z.x], RATE, 32)).arrayBuffer());
    catalogue.addInfo({ ...catalogue.LIBRARY[0], id: 'test', rev: 1, sound: { level: 0, release: 0.1, sense: 0, voices: 32, ...sound } });
    lib.giveZones('test', zones.map((z) => ({ ...z, x: undefined })));
  };
  const sine = (hz: number, seconds: number, loud = 0.5) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => loud * Math.sin((2 * Math.PI * hz * i) / RATE));
  const patch = { type: 'samples', set: 'test', name: 'test', params: {} };
  /** Notes straight from the voices, without a desk. `made` says whether they are brought to their pitch beforehand, as in an export. */
  const play = async (list: object[], seconds: number, made: boolean, then?: (voices: { stop(t: number, fade?: number): void; release(t: number): void }[], ctx: OfflineAudioContext) => void) => {
    const ctx = new OfflineAudioContext(2, seconds * RATE, RATE), all = list.map((n) => ({ tick: 0, dur: 9600, vel: 1, channel: 't', instrument: 'piano', ...n })), owner = {};
    const needs = await lib.prepareLibrary({ notes: all, patches: { t: patch } }, new tempo.TempoMap(120), ctx, owner, { full: true, ...(made ? {} : { room: 0 }) });
    const voices = all.flatMap((n) => voice.startLibrary(ctx, ctx.destination, patch, { time: 0, tier: 3, ...n, dur: (n as { seconds?: number }).seconds ?? 2 }));
    then?.(voices, ctx);
    const out = (await ctx.startRendering()).getChannelData(0);
    lib.unpin(owner); lib.dropUnused();
    return { out, needs };
  };
  /** dB between a tone and everything that is not it, and its level. */
  const clean = (x: Float32Array, hz: number, a: number, b: number) => {
    const w = (2 * Math.PI * hz) / RATE, from = Math.round(a * RATE), to = Math.round(b * RATE);
    let ss = 0, cc = 0, sc = 0, xs = 0, xc = 0, tone = 0, rest = 0;
    for (let i = from; i < to; i++) { const s = Math.sin(w * i), c = Math.cos(w * i); ss += s * s; cc += c * c; sc += s * c; xs += x[i] * s; xc += x[i] * c; }
    const det = ss * cc - sc * sc, p = (xs * cc - xc * sc) / det, q = (xc * ss - xs * sc) / det;
    for (let i = from; i < to; i++) { const y = p * Math.sin(w * i) + q * Math.cos(w * i); tone += y * y; rest += (x[i] - y) ** 2; }
    return { snr: 10 * Math.log10(tone / rest), level: 20 * Math.log10(Math.hypot(p, q)) };
  };
  /** The sharpest corner in a stretch: a click is one, and a slow sine has none. */
  const corner = (x: Float32Array, a: number, b: number) => { let m = 0; for (let i = Math.max(1, Math.round(a * RATE)); i < Math.min(x.length - 1, b * RATE); i++) m = Math.max(m, Math.abs(x[i + 1] - 2 * x[i] + x[i - 1])); return m; };
  Object.assign(window, { T: { RATE, give, sine, play, clean, corner, patch, lib, project, notes, arrange, render, mix, engine: eng.engine, quality, perf, tempo } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('a note a semitone away is clean and as bright as it was recorded', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const res: Record<string, { snr: number; level: number }[]> = {};
    for (const hz of [1000, 4000, 8000, 12000]) {
      await T.give([{ file: `tone${hz}.wav`, root: 60, lo: 0, hi: 127, x: T.sine(hz, 3) }]);
      // Begins between two samples, as notes of a song do.
      const note = [{ pitch: 61, time: 0.1 + 0.4 / T.RATE }], after = hz * 2 ** (1 / 12);
      res[hz] = [T.clean((await T.play(note, 2, false)).out, after, 0.3, 1.5), T.clean((await T.play(note, 2, true)).out, after, 0.3, 1.5)];
    }
    return res;
  });
  for (const [hz, [before, now]] of Object.entries(r)) {
    console.log(`${hz} Hz: ${before.snr.toFixed(1)} dB and ${before.level.toFixed(2)} dB as browsers do it, ${now.snr.toFixed(1)} dB and ${now.level.toFixed(2)} dB made for it`);
    expect(now.snr, hz).toBeGreaterThan(80);
    expect(now.snr - before.snr, hz).toBeGreaterThan(20);
    expect(Math.abs(now.level - r[1000][1].level), hz).toBeLessThan(0.1);
  }
  expect(r[8000][0].snr).toBeLessThan(40);
});

test('a note at the pitch of its recording is the recording, sample for sample', async ({ page }) => {
  const worst = await inPage(page, async (T) => {
    const x = Float32Array.from({ length: 48000 }, (_, i) => 0.4 * Math.sin(i * i * 0.00003));
    await T.give([{ file: 'sweep.wav', root: 60, lo: 0, hi: 127, x }]);
    const { out } = await T.play([{ pitch: 60, time: 0.25 + 0.3 / T.RATE }], 1, true);
    let worst = 0;
    for (let i = 0; i < 30000; i++) worst = Math.max(worst, Math.abs(out[12000 + i] - x[i]));
    return worst;
  });
  expect(worst).toBeLessThan(1e-6);
});

test('a held note goes round without a seam, also when it is joined half way', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    // Seven rounds of 37 periods in eight seconds, and the loop ends between two samples.
    const hz = 441.7, from = 0.5, to = from + 37 / hz, x = T.sine(hz, 0.9);
    await T.give([{ file: 'loop.wav', root: 60, lo: 0, hi: 127, loop: [from, to], x }]);
    const whole = (await T.play([{ pitch: 62, time: 0, seconds: 6 }], 5, true)).out, half = (await T.play([{ pitch: 62, time: 0.1, offset: 3.21, seconds: 3 }], 2, true)).out;
    const after = hz * 2 ** (2 / 12);
    return { whole: T.clean(whole, after, 0.2, 1.2).snr, corner: T.corner(whole, 0.1, 4.8), half: T.corner(half, 0.0, 1.9), smooth: 0.5 * (2 * Math.PI * after / T.RATE) ** 2, late: Math.max(...whole.subarray(4.5 * T.RATE, 4.8 * T.RATE)) };
  });
  // The pitch of a loop may be off by a fraction of a cent, which a fit over a second sees but nobody hears.
  expect(r.whole).toBeGreaterThan(20);
  expect(r.late).toBeGreaterThan(0.45);
  expect(r.corner).toBeLessThan(r.smooth * 1.2);
  expect(r.half).toBeLessThan(r.smooth * 1.5);
});

test('nothing clicks when a note is silenced, silenced again, let go or struck again', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    await T.give([{ file: 'low.wav', root: 48, lo: 0, hi: 127, x: T.sine(110, 4).map((v: number, i: number) => v * Math.min(1, i / 2400)) }]);
    const one = [{ pitch: 48, time: 0 }], at = async (then: unknown, list: object[] = one) => T.corner((await T.play(list, 2, true, then)).out, 0.05, 1.95);
    /** Silenced a second time while it sounds and the first has begun, as playback does it. */
    const under = (by: number) => ([v]: V, ctx: OfflineAudioContext) => { v.stop(1, 0.07); void ctx.suspend(1.02).then(() => { v.stop(1.02 + by, 0.018); return ctx.resume(); }); };
    type V = { stop(t: number, fade?: number): void; release(t: number): void }[];
    return {
      plain: 0.5 * (2 * Math.PI * 110 / T.RATE) ** 2,
      silenced: await at(([v]: V) => v.stop(1, 0.03)),
      twice: await at(([v]: V) => { v.stop(1, 0.07); v.stop(1.035, 0.018); }),
      'twice, a little ahead': await at(under(0.01)),
      'twice, at once': await at(under(0)),
      sooner: await at(([v]: V) => { v.stop(1, 0.07); v.stop(0.6, 0.018); }),
      'let go while it is silenced': await at(([v]: V) => { v.stop(1, 0.3); v.release(1.1); }),
      'let go and silenced': await at(([v]: V) => { v.release(1); v.stop(1.04, 0.018); }),
      'struck again': await at(undefined, [{ pitch: 48, time: 0 }, { pitch: 48, time: 1 }]),
      'bent and silenced': await at(([v]: V) => v.stop(0.5, 0.018), [{ pitch: 48, time: 0, play: { shift: 0, rr: 0, bend: [[0, 0], [0.4, 2]] } }]),
    };
  });
  const { plain, ...rest } = r;
  // The ends of an 18 ms fade are corners themselves, but a hundred times smaller than a jump.
  for (const [name, c] of Object.entries(rest)) expect(c, name).toBeLessThan(plain + 0.5 / (0.018 * 48000) * 2.2);
});

test('playback and export choose the same recordings', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    // Every recording is a steady level of its own, so what is played can be told from the sound itself.
    let level = 0;
    const zones = [55, 58, 61, 64].flatMap((root) => [[1, 60], [61, 127]].flatMap(([vlo, vhi]) => (root === 61 ? [0, 1, 2] : [0]).map((rr) => { level++; return { file: `l${level}.wav`, root, lo: root - 1, hi: root + 1, vlo, vhi, rr, x: new Float32Array(48000 * 2).fill(level / 64) }; })));
    await T.give(zones, { borrow: true });
    T.quality.setQuality({ sounds: 'high' });
    const base = T.project.emptyProject(), t = { ...T.project.newTrack('piano', 'T'), patch: T.patch };
    const list = Array.from({ length: 28 }, (_, i) => T.notes.makeNote({ pitch: 54 + ((i * 5) % 12), start: i * 120, dur: 100, vel: 20 + ((i * 37) % 105) }));
    const p = { ...base, bpm: 120, tracks: [t], sections: [{ ...T.project.emptySection('A', 2), notes: { [t.id]: list } }] }, arr = T.arrange.renderArrangement(p);
    let heard: string[] = [], plain = 0;
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...a: [number?, number?, number?]) {
      const b = this.buffer!;
      if (b.length > 4000) { heard.push(`${Math.round(b.getChannelData(0)[2000] * 64)}`); if (this.playbackRate.value !== 1) plain++; }
      return start.apply(this, a);
    };
    await T.render.renderPcm(arr, { bpm: 120, humanize: true, mix: T.mix.mixLevels(p), project: p, sampleRate: 48000, bits: 24 });
    const exported = heard, left = plain;
    const live = async () => {
      heard = []; plain = 0;
      const o = await T.engine.start(arr, { bpm: 120, loop: false, countIn: false, humanize: true, mix: T.mix.mixLevels(p), metronome: false }, 0);
      await new Promise((ok) => { setTimeout(ok, 4300); });
      T.engine.stop();
      return { heard, plain, started: o.started };
    };
    const first = await live(), second = await live();
    AudioBufferSourceNode.prototype.start = start;
    return { exported, left, first, second };
  });
  expect(r.first.started).toBe(true);
  expect(new Set(r.exported).size).toBeGreaterThan(8);
  expect(r.left, 'an export plays everything at its own speed').toBe(0);
  expect(r.first.heard).toEqual(r.exported);
  expect(r.second.heard).toEqual(r.exported);
  expect(r.second.plain, 'by now all of them are ready').toBe(0);
});

test('in the lighter qualities playback makes nothing, and lets go of what an export has made', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    await T.give([{ file: 'a.wav', root: 60, lo: 0, hi: 127, x: T.sine(300, 3) }]);
    const notes = [{ tick: 0, dur: 960, pitch: 63, vel: 1, channel: 't', instrument: 'piano' }], ctx = new OfflineAudioContext(2, 4800, 48000), map = new T.tempo.TempoMap(120), owner = {};
    const ask = (o = {}) => T.lib.prepareLibrary({ notes, patches: { t: T.patch } }, map, ctx, owner, o), settle = () => new Promise((ok) => { setTimeout(ok, 500); });
    T.quality.setQuality({ sounds: 'balanced' });
    await ask(); await settle();
    const light = T.lib.heldBytes();
    T.quality.setQuality({ sounds: 'high' });
    await ask(); await settle();
    const high = T.lib.heldBytes(), { bytes } = await ask({ full: true });
    T.lib.unpin(owner); T.lib.dropUnused();
    return { light, high, bytes, end: T.lib.heldBytes() };
  });
  expect(r.high).toBeGreaterThan(r.light * 1.3);
  expect(r.bytes).toBe(r.high);
  expect(r.end).toBe(0);
});

test('the concert grand is exported from what was made for its notes, and played from the same recordings', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    T.quality.setQuality({ sounds: 'high' });
    const base = T.project.emptyProject(), t = { ...T.project.newTrack('piano', 'T'), patch: { type: 'samples', set: 'grand-salamander', name: 'Grand', params: {} } };
    // The hammers of three loudnesses, and keys between those that were recorded. The pedal is down for the first bar.
    const list = [[40, 40], [47, 70], [55, 100], [59, 30], [62, 90], [64, 64], [71, 120], [74, 80], [79, 50], [86, 110], [50, 92], [67, 36]].map(([pitch, vel], i) => T.notes.makeNote({ pitch, vel, start: i * 300, dur: 280 }));
    const pedal = [{ control: 64, tick: 0, value: 1 }, { control: 64, tick: 1800, value: 0 }];
    const p = { ...base, bpm: 120, tracks: [t], sections: [{ ...T.project.emptySection('A', 2), notes: { [t.id]: list }, controls: { [t.id]: pedal } }] }, arr = T.arrange.renderArrangement(p);
    let heard: string[] = [], plain = 0;
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...a: [number?, number?, number?]) {
      const b = this.buffer!, x = b.getChannelData(0);
      // Long ones are notes and sounds of letting go. A few of its samples tell a recording from every other.
      if (b.length > 4000) { heard.push([500, 1500, 3000].map((i) => x[i].toFixed(5)).join(' ')); if (this.playbackRate.value !== 1) plain++; }
      return start.apply(this, a);
    };
    await T.render.renderPcm(arr, { bpm: 120, humanize: true, mix: T.mix.mixLevels(p), project: p, sampleRate: 48000, bits: 24 });
    const exported = heard, left = plain, runs: { heard: string[]; plain: number }[] = [];
    // The player of the page may run at another rate than the file, and then its recordings have other samples.
    const rate = T.engine.ensure().sampleRate;
    for (let i = 0; i < 2; i++) {
      heard = []; plain = 0;
      await T.engine.start(arr, { bpm: 120, loop: false, countIn: false, humanize: true, mix: T.mix.mixLevels(p), metronome: false }, 0);
      await new Promise((ok) => { setTimeout(ok, 4300); });
      T.engine.stop();
      runs.push({ heard, plain });
    }
    AudioBufferSourceNode.prototype.start = start;
    return { exported, left, runs, rate };
  });
  expect(r.exported.length).toBeGreaterThan(20);
  expect(r.left).toBe(0);
  expect(r.rate).toBe(48000);
  expect(r.runs[1].plain).toBe(0);
  expect(r.runs[1].heard).toEqual(r.exported);
});

test('a note that turns out longer than planned is still heard when its recording is gone', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    await T.give([{ file: 'long.wav', root: 60, lo: 0, hi: 127, x: T.sine(300, 20) }]);
    const ctx = new OfflineAudioContext(2, 48000, 48000), owner = {}, notes = [{ tick: 0, dur: 480, pitch: 63, vel: 1, channel: 't', instrument: 'piano' }], zone = T.lib.zonesOf('test')[0], speed = 2 ** (3 / 12);
    await T.lib.prepareLibrary({ notes, patches: { t: T.patch } }, new T.tempo.TempoMap(120), ctx, owner, { full: true });
    T.lib.dropUnused();
    const s = T.lib.soundFor('test', zone, 48000, speed, 9, false);
    return s && { speed: s.speed, seconds: s.buffer.duration };
  });
  expect(r?.speed).toBe(1);
  expect(r!.seconds).toBeLessThan(3);
});

test('a note sounds in full although one that was planned later on its string has been called off', async ({ page }) => {
  const ends = await inPage(page, async (T) => {
    const load = (p: string) => import(/* @vite-ignore */ p), { startLibrary } = await load('/src/audio/library/voice.ts');
    await T.give([{ file: 'a.wav', root: 60, lo: 0, hi: 127, x: T.sine(261.63, 3) }], { mono: 'all' });
    const ctx = new OfflineAudioContext(2, 2 * T.RATE, T.RATE), notes = [{ tick: 0, dur: 1920, pitch: 60, vel: 1, channel: 't', instrument: 'piano' }];
    await T.lib.prepareLibrary({ notes, patches: { t: T.patch } }, new T.tempo.TempoMap(120), ctx, {}, { full: true });
    const one = (time: number) => startLibrary(ctx, ctx.destination, T.patch, { time, tier: 3, pitch: 60, vel: 1, dur: 1 })[0];
    one(0.2).stop(0);
    return one(0.1).end as number;
  });
  expect(ends).toBeGreaterThan(1);
});

test('the sound of letting go comes from where the instrument stands', async ({ page }) => {
  const [left, right] = await inPage(page, async (T) => {
    const load = (p: string) => import(/* @vite-ignore */ p), { startLibrary } = await load('/src/audio/library/voice.ts');
    await T.give([{ file: 'a.wav', root: 60, lo: 0, hi: 127, x: T.sine(261.63, 3) }, { file: 'b.wav', root: 60, lo: 0, hi: 127, art: 'release', x: T.sine(1000, 1) }], { releaseLevel: 0 });
    const ctx = new OfflineAudioContext(2, 2 * T.RATE, T.RATE), patch = { ...T.patch, params: { pan: -1 } }, notes = [{ tick: 0, dur: 480, pitch: 60, vel: 1, channel: 't', instrument: 'piano' }];
    await T.lib.prepareLibrary({ notes, patches: { t: patch } }, new T.tempo.TempoMap(120), ctx, {}, { full: true });
    startLibrary(ctx, ctx.destination, patch, { time: 0, tier: 3, pitch: 60, vel: 1, dur: 0.5 });
    const out = await ctx.startRendering(), loud = (c: number) => { let m = 0; const x = out.getChannelData(c); for (let i = Math.round(0.9 * T.RATE); i < 1.2 * T.RATE; i++) m = Math.max(m, Math.abs(x[i])); return m; };
    return [loud(0), loud(1)];
  });
  expect(left).toBeGreaterThan(0.01);
  expect(right).toBeLessThan(left / 100);
});
