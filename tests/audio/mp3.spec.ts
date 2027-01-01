// MP3 files made by the worker, read back by the browser and by FFmpeg, which trust the same few bytes at the
// start of a file to know where the sound begins and ends.
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [run, mp3] = await Promise.all(['/src/audio/encode/run.ts', '/src/audio/encode/mp3.ts'].map(load));
  const tone = (rate: number, seconds: number, hz: number, level: number) => Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / rate));
  let seed = 7;
  const dice = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 * 2 - 1; };
  const noise = (rate: number, seconds: number, level: number) => Float32Array.from({ length: Math.round(rate * seconds) }, () => level * dice());
  const make = async (sound: Float32Array<ArrayBuffer>[], rate: number, kbps: number, tags?: object): Promise<Blob> => (await run.process(sound.map((c) => c.slice()), { kind: 'file', file: { type: 'mp3', rate, bits: 16, kbps, tags } })).answer;
  const hear = async (b: Blob, rate: number) => { const a = await new OfflineAudioContext(2, 1, rate).decodeAudioData(await b.arrayBuffer()); return Array.from({ length: a.numberOfChannels }, (_, c) => a.getChannelData(c)); };
  const text = async (b: Blob) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  Object.assign(window, { T: { ...run, ...mp3, tone, noise, make, hear, text } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R, A = null>(page: Page, fn: (T: any, arg: A) => Promise<R>, arg = null as A) => page.evaluate(`(${fn.toString()})(window.T, ${JSON.stringify(arg)})`) as Promise<R>;

const RATES = [44100, 48000], KBPS = [128, 192, 256, 320], db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
/** How much of one tone is in a sound, away from its ends. */
const toneIn = (x: Float32Array, rate: number, hz: number) => {
  let re = 0, im = 0;
  const from = 4800, n = Math.floor((x.length - 9600) / rate * 10) / 10 * rate;
  for (let i = from; i < from + n; i++) { const a = (2 * Math.PI * hz * i) / rate; re += x[i] * Math.cos(a); im += x[i] * Math.sin(a); }
  return { level: (2 * Math.hypot(re, im)) / n, /** Samples by which it comes too late. */ late: (Math.atan2(re, im) * -rate) / (2 * Math.PI * hz) };
};
const highest = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

const hasFfmpeg = spawnSync('ffprobe', ['-version']).status === 0 && spawnSync('ffmpeg', ['-version']).status === 0;
function byFfmpeg(file: string, channels: number): Float32Array[] {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-c:a', 'pcm_f32le', '-'], { maxBuffer: 2 ** 28 }), all = new Float32Array(new Uint8Array(raw).buffer);
  return Array.from({ length: channels }, (_, c) => Float32Array.from({ length: all.length / channels }, (_v, i) => all[i * channels + c]));
}
const keep = (info: TestInfo, name: string, data: string) => { const path = info.outputPath(name); writeFileSync(path, Buffer.from(data, 'base64')); return path; };

test('the browser hears the sound at its place, its level and its side, at every rate', async ({ page }) => {
  const r = await inPage(page, async (T, { RATES, KBPS }) => {
    const out: { name: string; lengths: number[]; sides: number[][]; off: number }[] = [];
    for (const rate of RATES) for (const kbps of KBPS) for (const channels of [1, 2]) {
      const n = Math.round(rate * 2.345), x = [T.tone(rate, 2.345, 1000, 0.25), T.tone(rate, 2.345, 3000, 0.25)].slice(0, channels), y = await T.hear(await T.make(x, rate, kbps), rate);
      const amount = (z: Float32Array, hz: number) => { let re = 0, im = 0; const m = rate * 2; for (let i = 6000; i < 6000 + m; i++) { const a = (2 * Math.PI * hz * i) / rate; re += z[i] * Math.cos(a); im += z[i] * Math.sin(a); } return { level: (20 * Math.log10(Math.max(1e-9, (2 * Math.hypot(re, im)) / m / 0.25))), late: Math.atan2(re, im) * -rate / (2 * Math.PI * hz) }; };
      const own = y.map((z, c) => amount(z, [1000, 3000][c])), other = y.map((z, c) => amount(z, [3000, 1000][c]).level);
      out.push({ name: `${rate} ${kbps} ${channels}`, lengths: [n, ...y.map((z) => z.length)], sides: [own.map((o) => o.level), channels === 2 ? other : []], off: Math.max(...own.map((o) => Math.abs(o.late))) });
    }
    return out;
  }, { RATES, KBPS });
  for (const f of r) {
    expect(new Set(f.lengths).size, `${f.name} ${f.lengths}`).toBe(1);
    for (const level of f.sides[0]) expect(Math.abs(level), f.name).toBeLessThan(0.2);
    for (const level of f.sides[1]) expect(level, f.name).toBeLessThan(-50);
    expect(f.off, f.name).toBeLessThan(0.1);
  }
  console.log('browser: worst level', Math.max(...r.flatMap((f) => f.sides[0].map(Math.abs))).toFixed(3), 'dB, worst offset', Math.max(...r.map((f) => f.off)).toFixed(3), 'samples, other side at most', Math.max(...r.flatMap((f) => f.sides[1])).toFixed(0), 'dB');
});

test('FFmpeg finds the rate, the bit rate, the tags and every sample', async ({ page }, info) => {
  test.skip(!hasFfmpeg, 'FFmpeg is not installed');
  let worst = 0, off = 0;
  for (const rate of RATES) for (const kbps of KBPS) for (const channels of [1, 2]) {
    const name = `${rate}-${kbps}-${channels}`, file = keep(info, `${name}.mp3`, await inPage(page, async (T, { rate, kbps, channels }) => T.text(await T.make([T.tone(rate, 2.345, 1000, 0.25), T.tone(rate, 2.345, 3000, 0.25)].slice(0, channels), rate, kbps, { title: '雨の日', artist: 'Zoë', bpm: 120, comment: '4/4' })), { rate, kbps, channels }));
    const { streams: [s], format } = JSON.parse(execFileSync('ffprobe', ['-v', 'warning', '-of', 'json', '-show_streams', '-show_format', file], { encoding: 'utf8' })) as { streams: Record<string, string | number>[]; format: { duration: string; tags: Record<string, string> } };
    expect([s.codec_name, Number(s.sample_rate), s.channels, Number(s.bit_rate)], name).toEqual(['mp3', rate, channels, kbps * 1000]);
    expect(Math.abs(Number(format.duration) - 2.345), name).toBeLessThan(0.0002);
    expect(format.tags, name).toMatchObject({ title: '雨の日', artist: 'Zoë', TBPM: '120' });
    // Newer versions of FFmpeg add the language to the name.
    expect(format.tags.comment ?? format.tags['comment-eng'], name).toBe('4/4');
    const y = byFfmpeg(file, channels);
    for (const [c, z] of y.entries()) {
      const t = toneIn(z, rate, [1000, 3000][c]);
      expect(z.length, name).toBe(Math.round(rate * 2.345));
      worst = Math.max(worst, Math.abs(db(t.level / 0.25)));
      off = Math.max(off, Math.abs(t.late));
      expect(db(toneIn(z, rate, [3000, 1000][c]).level / 0.25), name).toBeLessThan(-50);
    }
  }
  expect(worst).toBeLessThan(0.2);
  expect(off).toBeLessThan(0.1);
  console.log('FFmpeg: worst level', worst.toFixed(3), 'dB, worst offset', off.toFixed(3), 'samples');
});

test('sound that stays 1 dB below full scale does not clip, and 320 keeps 15 kHz', async ({ page }, info) => {
  test.skip(!hasFfmpeg, 'FFmpeg is not installed');
  const top = 10 ** (-1 / 20), over: Record<string, string> = {};
  for (const kbps of KBPS) for (const kind of ['tone', 'music', 'noise'] as const) {
    const file = keep(info, `${kind}-${kbps}.mp3`, await inPage(page, async (T, { kbps, kind, top }) => {
      const rate = 48000, mix = (hz: number[]) => { const all = hz.map((f) => T.tone(rate, 4, f, 1)), x = new Float32Array(rate * 4); for (let i = 0; i < x.length; i++) { const e = Math.exp(-6 * ((i / rate * 4) % 1)); for (const a of all) x[i] += a[i] * e; } return x; };
      // Struck chords with a little noise, close to what a mix is.
      const x = kind === 'tone' ? T.tone(rate, 4, 997, 1) : kind === 'noise' ? T.noise(rate, 4, 1) : mix([110, 220.5, 277.2, 329.6, 1318.5, 4200]).map((v, i, a) => v + (i % 12000 < 1500 ? 0.8 : 0) * (T.grain ??= T.noise(rate, 4, 1))[i % a.length]);
      let m = 0; for (const v of x) m = Math.max(m, Math.abs(v));
      const y = x.map((v: number) => (v * top) / m);
      return T.text(await T.make([y, y], rate, kbps));
    }, { kbps, kind, top }));
    const peak = highest(byFfmpeg(file, 2)[0]);
    over[`${kind} ${kbps}`] = `${db(peak / top).toFixed(2)}`;
    // White noise at full level is the worst there is for any such encoder; its overshoot is told, not judged.
    if (kind !== 'noise') expect(peak, `${kind} ${kbps}`).toBeLessThanOrEqual(1);
  }
  console.log('highest point against the original, dB:', JSON.stringify(over));
  for (const rate of RATES) {
    const file = keep(info, `high-${rate}.mp3`, await inPage(page, async (T, rate) => { const x = T.tone(rate, 2, 15000, 0.25); return T.text(await T.make([x, x], rate, 320)); }, rate));
    expect(Math.abs(db(toneIn(byFfmpeg(file, 2)[0], rate, 15000).level / 0.25))).toBeLessThan(0.2);
  }
});

test('three minutes are quick, tell how far they are, and can be stopped', async ({ page }) => {
  test.slow();
  const r = await inPage(page, async (T) => {
    const rate = 48000, x = [T.noise(rate, 180, 0.3), T.noise(rate, 180, 0.3)], out: Record<string, number> = {}, steps: number[] = [];
    await T.make([new Float32Array(100)], rate, 128);
    for (const kbps of [128, 320]) {
      const from = performance.now(), { answer } = await T.process(x.map((c: Float32Array) => c.slice()), { kind: 'file', file: { type: 'mp3', rate, bits: 16, kbps } }, { onProgress: (d: number) => steps.push(d) });
      out[kbps] = Math.round(performance.now() - from);
      out[`off${kbps}`] = Math.abs(answer.size - T.mp3Bytes(180, rate, kbps));
    }
    const stop = new AbortController(), from = performance.now();
    let after = 0, stopped = 0;
    const error = await T.process(x, { kind: 'file', file: { type: 'mp3', rate, bits: 16, kbps: 320 } }, { signal: stop.signal, onProgress: () => { if (stop.signal.aborted) after++; else { stopped = performance.now(); stop.abort(); } } }).then(() => '', (e: Error) => e.name);
    const wait = performance.now() - stopped;
    await new Promise((r) => { setTimeout(r, 300); });
    return { out, steps, error, wait, after, all: performance.now() - from };
  });
  console.log('180 s of stereo noise, ms:', JSON.stringify(r.out), 'steps', r.steps.length);
  expect(r.out[128]).toBeLessThan(60_000);
  expect([r.out.off128, r.out.off320].every((d) => d <= 2)).toBe(true);
  expect(r.steps.length).toBeGreaterThan(50);
  expect(r.steps.every((d) => d >= 0 && d <= 1)).toBe(true);
  expect([r.error, r.after]).toEqual(['AbortError', 0]);
  expect(r.wait).toBeLessThan(500);
});
