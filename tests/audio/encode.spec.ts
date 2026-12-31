// Files made by the worker and read back by the browser's own decoders.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [wav, flac, run, lossy, out, schema, project, arrange, loudness, audio, archive, daw] = await Promise.all(['/src/audio/wav.ts', '/src/audio/encode/flac.ts', '/src/audio/encode/run.ts', '/src/audio/encode/lossy.ts', '/src/features/io/exportAudio.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/audio/arrange.ts', '/src/audio/fx/loudness.ts', '/src/audio/clips/buffers.ts', '/src/features/io/archive.ts', '/src/state/daw.ts'].map(load));
  const dice = (seed: number) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  /** Something like music: tones that come and go, noise, both sides alike but not the same. */
  const music = (rate: number, seconds: number, level = 0.3) => {
    const d = dice(5), n = Math.round(rate * seconds), l = new Float32Array(n), r = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / rate, e = 1 - ((t * 4) % 1), x = e * (Math.sin(2 * Math.PI * 220 * t) + 0.5 * Math.sin(2 * Math.PI * 1330 * t)), h = (d() - 0.5) * 0.3 * ((t * 2) % 1 < 0.1 ? 1 : 0.02); l[i] = level * (x + h); r[i] = level * (0.8 * x - h); }
    return [l, r];
  };
  const hear = async (b: Blob, rate: number) => { const a = await new OfflineAudioContext(2, 1, rate).decodeAudioData(await b.arrayBuffer()); return [0, 1].map((c) => a.getChannelData(c)); };
  /** Places by which `b` comes later than `a`, by where they agree most. */
  const lag = (a: Float32Array, b: Float32Array, from: number, most = 3000) => {
    let best = -Infinity, at = 0;
    for (let k = -most; k <= most; k++) { let s = 0, e = 1e-9; for (let i = from; i < from + 6000; i++) { const y = b[i + k] ?? 0; s += a[i] * y; e += y * y; } s /= Math.sqrt(e); if (s > best) { best = s; at = k; } }
    return at;
  };
  const song = (over = {}) => {
    const p = project.newProject(), t = project.newTrack('piano', 'Keys'), note = (pitch: number, start: number, i: number) => ({ id: `n${pitch}-${i}`, pitch, start, dur: 700, vel: 100 });
    const part = (name: string, low: number) => ({ ...p.sections[0], id: name, name, chords: [], bars: 1, repeat: name === 'Chorus' ? 2 : 1, notes: { k: [0, 1, 2, 3].map((i) => note(low + i * 3, i * 480, i)) } });
    return schema.parseProject({ ...p, name: 'Three parts', bpm: 120, tracks: [{ ...t, id: 'k' }], sections: [part('Verse', 50), part('Chorus', 60), part('End', 55)], playback: { ...p.playback, drumsOn: false, humanize: false }, master: { style: 'clean', volume: 0.8 }, ...over });
  };
  const unzip = async (blob: Blob) => { const e = await archive.openArchive(blob, { entries: 100, total: 2 ** 31 }); return Promise.all([...e.values()].map(async (x: { name: string }) => ({ name: x.name, blob: new Blob([await archive.readEntry(blob, x, 2 ** 31)]) }))); };
  Object.assign(window, { T: { ...wav, ...flac, ...run, ...lossy, ...out, ...loudness, ...arrange, dice, music, hear, lag, song, unzip, importAudio: audio.importAudio, newClip: daw.newClip } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('the browser reads back every sample of a FLAC file', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const out: { bits: number; rate: number; wrong: number; lengths: number[]; share: number }[] = [];
    for (const rate of [44100, 48000]) for (const bits of [16, 24]) {
      const x = T.music(rate, 4.321), n = x[0].length, blob = T.encodeFlac(x, { rate, bits, random: T.dice(9), tags: { title: 'Ä' } });
      const pcm = T.encodePcm(x, 0, n, bits, T.dice(9)), got = await T.hear(blob, rate), w = bits / 8;
      let wrong = 0;
      for (let i = 0; i < n; i++) for (const c of [0, 1]) {
        const k = (i * 2 + c) * w, v = bits === 16 ? ((pcm[k] | (pcm[k + 1] << 8)) << 16) >> 16 : ((pcm[k] | (pcm[k + 1] << 8) | (pcm[k + 2] << 16)) << 8) >> 8;
        if (Math.round(got[c][i] * 2 ** (bits - 1)) !== v) wrong++;
      }
      out.push({ bits, rate, wrong, lengths: [n, got[0].length], share: blob.size / pcm.length });
    }
    return out;
  });
  console.log(JSON.stringify(r));
  expect(r).toHaveLength(4);
  for (const x of r) { expect(x.wrong).toBe(0); expect(x.lengths[0]).toBe(x.lengths[1]); expect(x.share).toBeLessThan(0.8); }
});

test('the worker gives the same file as the page, hands the sound back, and leaves the page alone', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const x = T.music(48000, 60), copy = x.map((c: Float32Array) => c.slice()), file = { type: 'flac', rate: 48000, bits: 24, kbps: 192 };
    const here = new Uint8Array(await T.encodeFlac(copy, { rate: 48000, bits: 24 }).arrayBuffer());
    let worst = 0, last = performance.now();
    const tick = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 5);
    const steps: number[] = [], began = performance.now();
    const { answer, channels } = await T.process(x, { kind: 'file', file }, { onProgress: (s: number) => steps.push(s) });
    const took = performance.now() - began;
    clearInterval(tick);
    const there = new Uint8Array(await answer.arrayBuffer());
    const stop = new AbortController(), gone = T.process(channels, { kind: 'file', file }, { signal: stop.signal }).catch((e: Error) => e.name);
    const back = channels[1].every((v: number, i: number) => v === copy[1][i]);
    setTimeout(() => stop.abort(), 30);
    return { same: here.length === there.length && here.every((v, i) => v === there[i]), back, took, worst, steps: steps.length, handed: x[0].length, name: await gone };
  });
  console.log(JSON.stringify(r));
  expect(r).toMatchObject({ same: true, back: true, name: 'AbortError', handed: 0 });
  expect(r.steps).toBeGreaterThan(10);
  // The page itself would be stuck for as long as it took.
  expect(r.worst).toBeLessThan(Math.max(150, r.took / 3));
});

for (const type of ['m4a', 'opus'] as const) test(`a small ${type} file is as long as the song, in time and at its level`, async ({ page }) => {
  const r = await page.evaluate(async (type) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const T = (window as any).T, out: unknown[] = [];
    for (const rate of type === 'opus' ? [48000] : [44100, 48000]) for (const kbps of [128, 192, 256]) {
      const x = T.music(rate, 5.4321), n = x[0].length, source = x.map((c: Float32Array) => c.slice());
      const { answer } = await T.process(x, { kind: 'file', file: { type, rate, bits: 16, kbps, gain: 0.5, tags: { title: 'Lied', artist: 'Zoë', bpm: 92 } } });
      const got = await T.hear(answer, rate), late = [T.lag(source[0], got[0], 20000), T.lag(source[1], got[1], n - 30000)];
      let diff = 0, all = 0;
      for (const c of [0, 1]) for (let i = 0; i < n; i++) { const s = source[c][i] * 0.5; diff += ((got[c][i + late[0]] ?? 0) - s) ** 2; all += s * s; }
      let end = 0, own = 0;
      for (let i = n - 1500; i < n; i++) { end += (got[0][i] - source[0][i] * 0.5) ** 2; own += (source[0][i] * 0.5) ** 2; }
      out.push({ rate, kbps, late, end: 10 * Math.log10(end / own), longer: got[0].length - n, noise: 10 * Math.log10(diff / all), rateOfFile: (answer.size * 8) / (n / rate) / 1000 });
    }
    return { type: await T.lossyType(), out };
  }, type) as { type: string; out: { late: number[]; end: number; longer: number; noise: number; kbps: number; rateOfFile: number }[] };
  console.log(JSON.stringify(r));
  expect(r.type).toBe('m4a');
  for (const x of r.out) {
    expect(x.late.map(Math.abs).every((l) => l <= 2)).toBe(true);
    expect(Math.abs(x.longer)).toBeLessThanOrEqual(1100);
    expect(x.noise).toBeLessThan(-20);
    // Up to the very last sample.
    expect(x.end).toBeLessThan(-12);
    expect(x.rateOfFile).toBeLessThan(x.kbps * 1.3);
  }
});

test('one file for each section, which joined are the mix', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const p = T.song(), arr = T.renderArrangement(p), s = { type: 'flac', rate: 48000, bits: 24, range: null, ring: true, artist: 'Me' }, mix = await T.renderMix(p, arr, s);
    const parts = T.sectionsOf(p, arr), all = new Set(parts.map((x: { id: string }) => x.id));
    const whole = await T.hear(await T.mixFile(mix, s), 48000), { blob, count } = await T.sectionFiles(mix, p, arr, s, all), files = await T.unzip(blob);
    const heard = await Promise.all(files.map((f: { blob: Blob }) => T.hear(f.blob, 48000)));
    let at = 0, wrong = 0;
    for (const x of heard) { for (let i = 0; i < x[0].length; i++, at++) if (x[0][i] !== whole[0][at] || x[1][i] !== whole[1][at]) wrong++; }
    const one = await T.sectionFiles(mix, p, arr, s, new Set([parts[1].id])), only = await T.hear(one.blob, 48000);
    return { count, names: files.map((f: { name: string }) => f.name), lengths: heard.map((x) => x[0].length / 48000), at, whole: whole[0].length, wrong, peak: mix.peak, one: [one.count, only[0].length / 48000], tags: T.tagsOf(p, arr, s) };
  });
  console.log(JSON.stringify(r));
  expect(r.names).toEqual(['01 Three parts - Verse.flac', '02 Three parts - Chorus.flac', '03 Three parts - End.flac']);
  // The chorus is played twice, and the last one rings out.
  expect(r.lengths.slice(0, 2)).toEqual([2, 4]);
  expect(r.lengths[2]).toBeGreaterThan(3.9);
  expect([r.at, r.wrong]).toEqual([r.whole, 0]);
  expect(r.peak).toBeGreaterThan(0.05);
  expect(r.one).toEqual([1, 4]);
  expect(r.tags).toMatchObject({ title: 'Three parts', artist: 'Me', bpm: 120, places: [{ at: 0, name: 'Verse' }, { at: 2, name: 'Chorus' }, { at: 6, name: 'End' }] });
});

test('a file reaches the loudness that was asked for, or stops at the ceiling and says so', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const measure = async (mix: { pcm: Float32Array[] }, aim: unknown) => {
      const s = { type: 'wav', rate: 48000, bits: 24, range: null, ring: true }, { gain, missing } = T.gainFor(mix, aim), m = T.measureLoudness(await T.hear(await T.mixFile(mix, s, gain), 48000), 48000);
      return { loud: m.integrated, top: m.truePeak, missing };
    };
    const make = async (x: Float32Array[]) => { const { answer, channels } = await T.process(x, { kind: 'level', rate: 48000 }); return { ...answer, pcm: channels }; };
    const dense = await make(T.music(48000, 12, 0.6)), wide = T.music(48000, 12, 0.02);
    // One click far above the rest leaves no room to turn up.
    wide[0][300000] = 0.8;
    const thin = await make(wide);
    return { down: await measure(dense, -23), peak: await measure(dense, 'peak'), held: await measure(thin, -14) };
  });
  console.log(JSON.stringify(r));
  expect(r.down.loud).toBeCloseTo(-23, 1);
  expect(r.down.missing).toBe(0);
  expect(r.peak.top).toBeCloseTo(-1, 1);
  expect(r.held.top).toBeCloseTo(-1, 1);
  expect(r.held.missing).toBeGreaterThan(5);
  expect(r.held.loud).toBeCloseTo(-14 - r.held.missing, 1);
});

test('FLAC stems are the WAV stems, some can be left out, and the mix and the notes can come along', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const p = T.song(); p.tracks.push({ ...p.tracks[0], id: 'k2', name: 'More' }); for (const s of p.sections) s.notes.k2 = s.notes.k.map((n: { pitch: number; id: string }) => ({ ...n, id: `${n.id}b`, pitch: n.pitch + 12 }));
    const arr = T.renderArrangement(p), s = { rate: 48000, bits: 24, range: null, ring: false, kind: 'tracks', effects: true };
    const flac = await T.unzip((await T.renderStems(p, arr, { ...s, type: 'flac', extras: true, without: new Set(['not a part']) })).blob), wav = await T.unzip((await T.renderStems(p, arr, s)).blob), some = await T.unzip((await T.renderStems(p, arr, { ...s, without: new Set(['k']) })).blob);
    const [a, b, k, m] = [...await Promise.all([flac[0], wav[0], flac[1], flac[2]].map((f) => T.hear(f.blob, 48000)))];
    let worst = 0, sum = 0;
    for (let i = 0; i < a[0].length; i++) { worst = Math.max(worst, Math.abs(a[0][i] - b[0][i])); sum = Math.max(sum, Math.abs(a[0][i] + k[0][i] - m[0][i])); }
    return { flac: flac.map((f: { name: string }) => f.name), some: some.map((f: { name: string }) => f.name), worst, sum, all: await flac.at(-1).blob.text(), text: await some.at(-1).blob.text(), midi: await flac[3].blob.slice(0, 4).text() };
  });
  console.log(JSON.stringify(r));
  expect(r.flac).toEqual(['01 Three parts - Keys.flac', '02 Three parts - More.flac', 'Three parts - Mix.flac', 'Three parts - Notes.mid', 'Read me.txt']);
  expect(r.some).toEqual(['01 Three parts - More.wav', 'Read me.txt']);
  expect(r.worst).toBeLessThan(1e-4);
  expect(r.sum).toBeLessThan(1e-4);
  expect(r.text).toContain('not the whole song');
  expect(r.all).toContain('make up the mix');
  expect(r.midi).toBe('MThd');
});
