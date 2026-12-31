// The sound of clips after stretching, tuning, reversing and warping, measured on the samples.
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('stretching keeps pitch, tuning keeps length, and beats land where they should', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const path = '/src/audio/clips/buffers.ts', wavPath = '/src/audio/wav.ts';
    const { importAudio, loadBuffer } = await import(/* @vite-ignore */ path);
    const { encodeWav } = await import(/* @vite-ignore */ wavPath);
    const rate = 48000, n = rate * 4;
    const file = async (fn: (t: number) => number) => { const l = Float32Array.from({ length: n }, (_, i) => fn(i / rate)); return (await encodeWav([l, l], rate, 24)).arrayBuffer(); };
    // A 440 Hz tone, and a noise burst at the start of every half second.
    const tone = (await importAudio(await file((t) => 0.5 * Math.sin(2 * Math.PI * 440 * t)), 'tone', 'audio/wav')).info;
    let seed = 1; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
    const beat = (await importAudio(await file((t) => ((t + 1e-7) % 0.5 < 0.02 && t > 0.4 ? noise() * 0.8 : 0)), 'beat', 'audio/wav')).info;
    const base = { reverse: false, mono: false, stretch: 1, pitch: 0, warp: [] };
    const hz = (b: AudioBuffer) => { const x = b.getChannelData(0), a = Math.floor(x.length * 0.3), e = Math.floor(x.length * 0.7); let c = 0, first = 0, last = 0; for (let i = a; i < e; i++) if (x[i - 1] < 0 && x[i] >= 0) { if (!c) first = i; last = i; c++; } return (c - 1) / ((last - first) / b.sampleRate); };
    const rms = (b: AudioBuffer) => { const x = b.getChannelData(0); let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / x.length); };
    // Middle of the energy of each burst.
    const hits = (b: AudioBuffer) => { const x = b.getChannelData(0), w = 480, e: number[] = []; for (let i = 0; i + w < x.length; i += w) { let s = 0; for (let k = i; k < i + w; k++) s += x[k] * x[k]; e.push(s); } const top = Math.max(...e), out: number[] = []; for (let i = 0; i < e.length; i++) if (e[i] > top * 0.1) { let s = 0, m = 0; while (i < e.length && e[i] > top * 0.02) { s += e[i]; m += e[i] * (i + 0.5); i++; } out.push((m / s) * w / b.sampleRate); } return out; };
    const get = (asset: string, o: object) => loadBuffer({ ...base, asset, ...o }, rate) as Promise<AudioBuffer>;
    const slow = await get(tone.id, { stretch: 1.5 }), up = await get(tone.id, { pitch: 7 }), rev = await get(beat.id, { reverse: true });
    return {
      dry: { hz: hz(await get(tone.id, {})), rms: rms(await get(tone.id, {})) },
      slow: { hz: hz(slow), seconds: slow.duration, rms: rms(slow) }, up: { hz: hz(up), seconds: up.duration, rms: rms(up) },
      beat: hits(await get(beat.id, {})), beatSlow: hits(await get(beat.id, { stretch: 1.25 })), beatFast: hits(await get(beat.id, { stretch: 0.5 })),
      warped: hits(await get(beat.id, { warp: [{ src: 1, dst: 1.2 }, { src: 1.5, dst: 1.6 }, { src: 2, dst: 2.1 }, { src: 3, dst: 2.8 }] })), rev: hits(rev), channels: slow.numberOfChannels,
    };
  });
  console.log(JSON.stringify(r));
  expect(r.dry.hz).toBeCloseTo(440, 0);
  expect(r.slow.seconds).toBeCloseTo(6, 3);
  expect(Math.abs(r.slow.hz - 440)).toBeLessThan(2);
  expect(r.up.seconds).toBeCloseTo(4, 3);
  expect(Math.abs(r.up.hz - 440 * 2 ** (7 / 12))).toBeLessThan(4);
  for (const x of [r.slow.rms, r.up.rms]) expect(Math.abs(20 * Math.log10(x / r.dry.rms))).toBeLessThan(1.5);
  const near = (got: number[], want: number[], by: number) => { expect(got).toHaveLength(want.length); got.forEach((g, i) => expect(Math.abs(g - want[i])).toBeLessThan(by)); };
  near(r.beatSlow, r.beat.map((t) => t * 1.25), 0.02);
  near(r.beatFast, r.beat.map((t) => t * 0.5), 0.02);
  near(r.warped, [0.61, 1.21, 1.61, 2.11, 2.46, 2.81, 3.31], 0.025);
  near(r.rev, r.beat.map((t) => 4 - t).reverse(), 0.012);
});

test('reads AIFF and stores the same file once', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const path = '/src/audio/clips/buffers.ts', assetsPath = '/src/state/assets.ts';
    const { importAudio, loadPeaks } = await import(/* @vite-ignore */ path);
    const { listAssets, assetsPersist, damagedAssets } = await import(/* @vite-ignore */ assetsPath);
    const frames = 22050, v = new DataView(new ArrayBuffer(54 + frames * 2));
    const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'FORM'); v.setUint32(4, 46 + frames * 2); text(8, 'AIFFCOMM'); v.setUint32(16, 18); v.setUint16(20, 1); v.setUint32(22, frames); v.setUint16(26, 16);
    v.setUint16(28, 16383 + 15); v.setUint32(30, 44100 << 16 >>> 0); text(38, 'SSND'); v.setUint32(42, 8 + frames * 2);
    for (let i = 0; i < frames; i++) v.setInt16(54 + i * 2, Math.round(16384 * Math.sin((2 * Math.PI * 220 * i) / 44100)));
    const a = await importAudio(v.buffer.slice(0), 'a.aiff', 'audio/aiff'), b = await importAudio(v.buffer.slice(0), 'again.aiff', 'audio/aiff');
    const x = a.buffer.getChannelData(0); let peak = 0; for (const s of x) peak = Math.max(peak, Math.abs(s));
    const peaks = await loadPeaks(a.info.id);
    return { same: a.info.id === b.info.id, stored: (await listAssets()).length, seconds: a.buffer.duration, peak, persist: await assetsPersist(), bad: await damagedAssets([a.info.id]), top: Math.max(...peaks.channels[0]) };
  });
  expect(r).toMatchObject({ same: true, stored: 1, persist: true, bad: [] });
  expect(r.seconds).toBeCloseTo(0.5, 3);
  expect(r.peak).toBeCloseTo(0.5, 2);
  expect(r.top).toBeGreaterThan(60);
});

test('the attack of a drum at the start of a file is not softened', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ startClip }, { newClip }] = await Promise.all([load('/src/audio/clips/play.ts'), load('/src/state/daw.ts')]);
    const first = async (offset: number) => {
      const ctx = new OfflineAudioContext(1, 4800, 48000), b = ctx.createBuffer(1, 4800, 48000);
      b.getChannelData(0).fill(0.5);
      startClip(ctx, ctx.destination, newClip({ trackId: 't', name: 'x', asset: 'x', start: 0, length: 0.05, offset }), b, 0.01, 0, 1);
      return (await ctx.startRendering()).getChannelData(0)[481];
    };
    return { whole: await first(0), cut: await first(0.01) };
  });
  expect(r.whole).toBeCloseTo(0.5, 3);
  expect(r.cut).toBeLessThan(0.05);
});
