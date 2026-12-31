// Exports measured on their samples: stems against the mix, ranges, file formats, and a package that is
// opened on a device that has nothing.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ importAudio, forgetAsset }, wav, schema, project, daw, { renderArrangement }, render, mix, registry, out, pack, archive, assets] = await Promise.all([
    '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/fx/registry.ts', '/src/features/io/exportAudio.ts', '/src/features/io/package.ts', '/src/features/io/archive.ts', '/src/state/assets.ts'].map(load));
  const rate = 48000, S = { rate, bits: 32, range: null, ring: true };
  const sound = async (name: string, seconds: number, l: (t: number, i: number) => number, r = l) => {
    const n = Math.round(rate * seconds), ch = [l, r].map((f) => Float32Array.from({ length: n }, (_, i) => f(i / rate, i)));
    return (await importAudio(await (await wav.encodeWav(ch, rate, 24)).arrayBuffer(), name, 'audio/wav')).info;
  };
  /** Three recordings, a band with loosened-up timing, a group bus with an effect and a reverb that is sent to. */
  const song = async (over = {}) => {
    const p = project.newProject(), t = (id: string, more = {}) => ({ ...project.newTrack('piano', id), id, kind: 'audio', volume: 0.8, ...more });
    const tone = (hz: number) => (x: number) => 0.2 * Math.sin(2 * Math.PI * hz * x) * (1 - (x * 3) % 1);
    const [a, b, c] = [await sound('a.wav', 3, tone(220), tone(330)), await sound('b.wav', 2, tone(700)), await sound('c.wav', 4, tone(110))];
    const chord = (root: number, i: number) => ({ id: `c${i}`, root, quality: 'maj', beats: 4 });
    return schema.parseProject({
      ...p, bpm: 120, name: 'Stems', tracks: [t('one', { pan: -0.4 }), t('two'), t('three', { pan: 0.3 })],
      sections: [{ ...p.sections[0], chords: [chord(0, 1), chord(5, 2)], notes: {}, bars: 2, repeat: 1 }], playback: { ...p.playback, drumsOn: true, humanize: true },
      clips: [daw.newClip({ trackId: 'one', name: 'a', asset: a.id, start: 0, length: 3 }), daw.newClip({ trackId: 'two', name: 'b', asset: b.id, start: 960, length: 2 }), daw.newClip({ trackId: 'three', name: 'c', asset: c.id, start: 0, length: 4 })],
      buses: [{ id: 'group', name: 'Group', colour: 0, volume: 0.9, pan: 0.1, mute: false, solo: false }, { id: 'verb', name: 'Reverb', colour: 0, volume: 0.7, pan: 0, mute: false, solo: false }],
      strips: {
        one: { inserts: [registry.newInsert('limiter', { gain: 6 })], sends: [{ bus: 'verb', level: 0.4, pre: false }], output: 'group' },
        two: { inserts: [], sends: [{ bus: 'verb', level: 0.3, pre: true }], output: 'group' },
        group: { inserts: [registry.newInsert('eq3', { low: -4 })], sends: [], output: 'master' }, verb: { inserts: [registry.newInsert('reverb', { mix: 100, decay: 1.2 })], sends: [], output: 'master' },
        drums: { inserts: [], sends: [{ bus: 'verb', level: 0.2, pre: false }], output: 'master' },
      },
      automation: [{ id: 'l', channel: 'one', target: 'volume', on: true, points: [{ id: 'p', tick: 0, value: 0.3, curve: 'linear' }, { id: 'q', tick: 3000, value: 0.9, curve: 'linear' }] }],
      master: { style: 'clean', volume: 0.8 }, ...over,
    });
  };
  const db = (x: number) => 20 * Math.log10(Math.max(1e-12, x));
  /** The channels of a WAV file of any depth, read by hand rather than by the code under test. */
  const read = async (blob: Blob) => {
    const v = new DataView(await blob.arrayBuffer()), tag = (at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => v.getUint8(at + i)));
    let at = 12, format = 0, bits = 0, sampleRate = 0;
    for (; tag(at) !== 'data'; at += 8 + v.getUint32(at + 4, true)) if (tag(at) === 'fmt ') { format = v.getUint16(at + 8, true); sampleRate = v.getUint32(at + 12, true); bits = v.getUint16(at + 22, true); }
    const frames = v.getUint32(at + 4, true) / 2 / (bits / 8), w = bits / 8;
    const one = (i: number) => (bits === 32 ? v.getFloat32(i, true) : bits === 16 ? v.getInt16(i, true) / 32767 : (v.getUint8(i) | (v.getUint8(i + 1) << 8) | (v.getInt8(i + 2) << 16)) / 8388607);
    return { format, bits, sampleRate, frames, whole: at + 8 + frames * 2 * w === v.byteLength, ch: [0, 1].map((c) => Float32Array.from({ length: frames }, (_, i) => one(at + 8 + (i * 2 + c) * w))) };
  };
  const unzip = async (blob: Blob) => { const e = await archive.openArchive(blob, { entries: 100, total: 2 ** 31 }); return Promise.all([...e.values()].map(async (x: { name: string }) => ({ name: x.name, blob: new Blob([await archive.readEntry(blob, x, 2 ** 31)]) }))); };
  /** Difference between a mix and the sum of files, against the level of the mix. */
  const against = (mixed: Float32Array[], parts: Float32Array[][]) => {
    let diff = 0, all = 0;
    for (const c of [0, 1]) for (let i = 0; i < mixed[c].length; i++) { let s = 0; for (const x of parts) s += x[c][i]; diff += (s - mixed[c][i]) ** 2; all += mixed[c][i] ** 2; }
    return db(Math.sqrt(diff / all));
  };
  Object.assign(window, { T: { S, sound, song, db, read, unzip, against, renderArrangement, ...render, ...mix, ...out, ...pack, ...assets, forgetAsset, encodeWav: wav.encodeWav, clip: daw.newClip, fx: registry.newInsert } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('track stems line up and add up to the mix', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await inPage(page, async (T) => {
    const p = await T.song(), arr = T.renderArrangement(p), m = await T.renderMix(p, arr, T.S);
    const z = await T.renderStems(p, arr, { ...T.S, kind: 'tracks', effects: true }), files = await T.unzip(z.blob);
    const wavs = await Promise.all(files.filter((f: { name: string }) => f.name.endsWith('.wav')).map((f: { blob: Blob }) => T.read(f.blob)));
    const dry = await T.unzip((await T.renderStems(p, arr, { ...T.S, kind: 'tracks', effects: false })).blob);
    const dryWavs = await Promise.all(dry.filter((f: { name: string }) => f.name.endsWith('.wav')).map((f: { blob: Blob }) => T.read(f.blob)));
    return { names: files.map((f: { name: string }) => f.name), frames: [m.pcm[0].length, ...wavs.map((w) => w.frames), ...dryWavs.map((w) => w.frames)], residual: T.against(m.pcm, wavs.map((w) => w.ch)), without: T.against(m.pcm, dryWavs.map((w) => w.ch)), text: await files.at(-1).blob.text() };
  });
  console.log(JSON.stringify({ residual: r.residual, without: r.without }));
  expect(r.names).toEqual(['01 Stems - Chords.wav', '02 Stems - Bass.wav', '03 Stems - Drums.wav', '04 Stems - one.wav', '05 Stems - two.wav', '06 Stems - three.wav', 'Read me.txt']);
  expect(new Set(r.frames).size).toBe(1);
  expect(r.residual).toBeLessThan(-60);
  // Without effects they are not the mix, and are not said to be.
  expect(r.without).toBeGreaterThan(-40);
  expect(r.text).toContain('make up the mix');
});

test('bus stems add up to the mix even with a compressor on a bus', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await inPage(page, async (T) => {
    const p = await T.song();
    p.strips.group.inserts.push(T.fx('compressor', { threshold: -30, ratio: 6 }));
    p.buses.push({ id: 'inner', name: 'Inner', colour: 0, volume: 0.9, pan: 0, mute: false, solo: false });
    p.strips.two = { ...p.strips.two, output: 'inner' }; p.strips.inner = { inserts: [], sends: [], output: 'group' };
    const arr = T.renderArrangement(p), m = await T.renderMix(p, arr, T.S), sum = async (kind: string) => {
      const files = (await T.unzip((await T.renderStems(p, arr, { ...T.S, kind, effects: true })).blob)).filter((f: { name: string }) => f.name.endsWith('.wav'));
      const outer = files.filter((f: { name: string }) => !f.name.includes('/'));
      return { names: files.map((f: { name: string }) => f.name), residual: T.against(m.pcm, (await Promise.all(outer.map((f: { blob: Blob }) => T.read(f.blob)))).map((w: { ch: Float32Array[] }) => w.ch)) };
    };
    return { buses: await sum('buses'), tracks: await sum('tracks') };
  });
  console.log(JSON.stringify(r));
  expect(r.buses.names).toEqual(['01 Stems - Group.wav', '02 Stems - Reverb.wav', 'Inside other buses/03 Stems - Inner.wav', '04 Stems - Chords.wav', '05 Stems - Bass.wav', '06 Stems - Drums.wav', '07 Stems - three.wav']);
  expect(r.buses.residual).toBeLessThan(-60);
  // This is what the dialog warns about.
  expect(r.tracks.residual).toBeGreaterThan(-60);
});

test('a range is exactly its part of the song, and can end on the bar line', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const q = await T.song({ strips: {}, buses: [], automation: [] });
    q.sections[0].chords = []; q.playback.drumsOn = false; q.tempo = [{ id: 't', tick: 1920, bpm: 60 }];
    const arr = T.renderArrangement(q), whole = await T.renderMix(q, arr, T.S), part = await T.renderMix(q, arr, { ...T.S, range: { start: 960, end: 2400 }, ring: false });
    let worst = 0; for (let i = 100; i < part.pcm[0].length - 300; i++) worst = Math.max(worst, Math.abs(part.pcm[0][i] - whole.pcm[0][48000 + i]));
    return { seconds: part.pcm[0].length / 48000, worst: T.db(worst), length: T.lengthOf(q, arr, { range: { start: 960, end: 2400 }, ring: false }) };
  });
  // Half a bar at 120 and a quarter of a bar at 60.
  expect(r.seconds).toBe(2);
  expect(r.length).toEqual({ music: 2, tail: 0 });
  expect(r.worst).toBeLessThan(-90);
});

test('a clean master goes above full scale, says by how much, and float keeps it', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const p = await T.song({ strips: {}, buses: [], automation: [], master: { style: 'clean', volume: 1 } });
    p.sections[0].chords = []; p.playback.drumsOn = false; p.clips.forEach((c: { gain: number }) => { c.gain = 6; });
    const arr = T.renderArrangement(p), m = await T.renderMix(p, arr, T.S);
    const float = await T.read(await T.mixFile(m, T.S)), short = await T.read(await T.mixFile(m, { ...T.S, bits: 16 })), fitted = await T.read(await T.mixFile(m, { ...T.S, bits: 24 }, T.FIT_PEAK / m.peak));
    const top = (x: Float32Array[]) => Math.max(...x.map((c) => c.reduce((a, b) => Math.max(a, Math.abs(b)), 0)));
    let worst = 0; for (let i = 0; i < float.frames; i++) worst = Math.max(worst, Math.abs(float.ch[0][i] - m.pcm[0][i]));
    const stems = await T.renderStems(p, arr, { ...T.S, bits: 16, kind: 'tracks', effects: true });
    // And the browser agrees about what is in the float file.
    const heard = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await (await T.mixFile(m, T.S)).arrayBuffer());
    return { peak: m.peak, over: m.over, format: [float.format, float.bits, float.whole], short: [short.format, short.bits, short.whole], worst, float: top(float.ch), cut: top(short.ch), fitted: top(fitted.ch), loud: stems.loud, stemPeak: stems.peak, heard: heard.getChannelData(0).reduce((a, b) => Math.max(a, Math.abs(b)), 0) };
  });
  console.log(JSON.stringify(r));
  expect(r.peak).toBeGreaterThan(1.2);
  expect(r.over).toBeGreaterThan(100);
  expect([r.format, r.short]).toEqual([[3, 32, true], [1, 16, true]]);
  expect(r.worst).toBe(0);
  expect(r.float).toBeCloseTo(r.peak, 6);
  expect(r.heard).toBeGreaterThan(1.1);
  expect(r.cut).toBeLessThanOrEqual(1.0001);
  expect(r.fitted).toBeLessThan(1);
  expect(r.fitted).toBeGreaterThan(0.98);
  expect(r.loud.length).toBeGreaterThan(0);
});

test('an effect that is not available stops the export', async ({ page }) => {
  const message = await inPage(page, async (T) => {
    const p = await T.song();
    p.strips.three = { inserts: [{ id: 'x', type: 'vendor-echo', on: true, params: {} }], sends: [], output: 'master' };
    try { await T.renderMix(p, T.renderArrangement(p), T.S); return ''; } catch (e) { return (e as Error).message; }
  });
  expect(message).toContain('vendor-echo');
});

test('a package opened in an empty database sounds the same, sample for sample', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await inPage(page, async (T) => {
    const far = (a: Float32Array[], b: Float32Array[]) => { let worst = a[0].length === b[0].length ? 0 : 9; for (const c of [0, 1]) for (let i = 0; i < a[c].length; i++) worst = Math.max(worst, Math.abs(a[c][i] - b[c][i])); return worst; };
    const hear = async (p: unknown) => (await T.renderMix(p, T.renderArrangement(p), T.S)).pcm;
    const full = await T.song(), one = { ...await T.song({ strips: { three: { inserts: [T.fx('compressor')], sends: [], output: 'master' } }, buses: [], automation: [] }) };
    one.sections[0].chords = []; one.playback.drumsOn = false; one.clips = one.clips.slice(2);
    const before = [await hear(full), await hear(one)], again = await hear(full), packs = [await T.packSong(full), await T.packSong(one)];
    const ids = (await T.listAssets()).map((a: { id: string }) => a.id);
    await T.deleteAssets(ids); ids.forEach(T.forgetAsset);
    const gone = (await T.missingAssets(ids)).length, out = [];
    for (const [i, { blob, assets }] of packs.entries()) {
      const found = await T.readPackage(blob), [q] = T.relinked(found.songs, await T.storeAssets(blob, found));
      out.push({ assets, warnings: found.warnings, worst: far(before[i], await hear(q)) });
    }
    return { gone, full: out[0], one: out[1], twice: far(before[0], again), peak: before[1][0].reduce((a: number, b: number) => Math.max(a, b), 0) };
  });
  console.log(JSON.stringify(r));
  expect(r.gone).toBe(3);
  expect(r.one).toEqual({ assets: 1, warnings: [], worst: 0 });
  expect(r.peak).toBeGreaterThan(0.05);
  // A full song is not the same to the last bit even when it is rendered twice without a package in
  // between (`twice` in the log, up to -95 dB on a busy machine), so here the limit is what can be heard.
  expect(r.full).toMatchObject({ assets: 3, warnings: [] });
  expect(r.full.worst).toBeLessThan(1e-4);
});
