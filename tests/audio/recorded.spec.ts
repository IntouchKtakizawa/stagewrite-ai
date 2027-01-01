// The recorded instruments and kits, measured on what comes out: in tune, as loud as the other sounds,
// without a click where a loop begins again, and the same in playback and export.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [m, inst, recorded, hits, files, sounds, sets, samples, project, exporter, freeze, buffers] = await Promise.all([
    load('/tests/audio/measure.ts'), load('/src/audio/instruments/index.ts'), load('/src/audio/instruments/recorded.ts'), load('/src/audio/instruments/hits.ts'), load('/src/audio/instruments/recorded-files.ts'), load('/src/audio/instruments/sounds.ts'),
    load('/src/audio/instruments/sets.ts'), load('/src/audio/samples.ts'), load('/src/state/project.ts'), load('/src/audio/renderAudio.ts'), load('/src/features/mixer/freeze.ts'), load('/src/audio/clips/buffers.ts'),
  ]);
  const arrange = await load('/src/audio/arrange.ts');
  const note = (pitch: number, time: number, dur: number, vel = 0.8) => ({ pitch, time, dur, vel });
  /** How far the sound is from a smooth line. A click stands out of what is around it. */
  const bend = (x: Float32Array, a: number, b: number) => { let w = 0; for (let i = Math.max(2, Math.round(a * 48000)); i < Math.min(x.length, b * 48000); i++) w = Math.max(w, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2])); return w; };
  Object.assign(window, { T: { ...m, ...inst, ...recorded, ...hits, ...files, ...sounds, ...sets, ...samples, ...project, ...exporter, ...freeze, loadAsset: buffers.loadAsset, ...arrange, note, bend } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('the browser adds nothing before a recording, and every one starts within two milliseconds', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const ctx = new OfflineAudioContext(2, 1, 48000), out = [];
    for (const name of Object.keys(T.RECORDED_FILES)) {
      const b = await T.loadSample(name, ctx), x = b.getChannelData(0), y = b.getChannelData(b.numberOfChannels - 1);
      let on = 0, bad = 0;
      for (let i = 0; i < x.length; i++) if (!Number.isFinite(x[i] + y[i])) bad++;
      // Against the peak of the attack: later on, a file with a loop is louder than it will be heard.
      const top = Math.max(T.peak(x, 0, 0.1), T.peak(y, 0, 0.1));
      while (Math.max(Math.abs(x[on]), Math.abs(y[on])) < top * 0.05) on++;
      out.push({ name, ms: (on / 48000) * 1000, first: Math.abs(x[0]) / top, bad });
    }
    return out;
  });
  expect(r.length).toBeGreaterThan(100);
  console.log('latest start, ms', Math.max(...r.map((x) => x.ms)).toFixed(2), 'first', Math.min(...r.map((x) => x.ms)).toFixed(2));
  expect(r.filter((x) => x.ms > 2 || x.bad).map((x) => `${x.name} ${x.ms}`)).toEqual([]);
  expect(r.filter((x) => x.first > 0.06).map((x) => `${x.name} ${x.first}`)).toEqual([]);
});

test('every recording is within five cents of its key, before its loop and in it', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const out = [];
    for (const { set } of T.RECORDED) {
      const done = new Set();
      for (const z of set.zones) {
        if (done.has(z.file)) continue;
        done.add(z.file);
        const patch = { type: 'samples', set: set.id, name: 's', params: {} }, hz = 440 * 2 ** ((z.root - 69) / 12), vel = ((z.velLo ?? 1) + (z.velHi ?? 127)) / 254;
        await T.loadPatches([patch], new OfflineAudioContext(2, 1, 48000));
        const long = T.readySound(`set:${set.id}:${z.file}`, 48000).duration, goes = z.loop ? z.loop[0] * long : 0;
        const [x] = await T.play(patch, [T.note(z.root, 0, goes + 3, vel)], goes + 3.2);
        // Low notes need a second to be told apart to a cent. High ones are over by then.
        const first = Math.min(1.3, z.loop ? 1.3 : long * 0.8);
        out.push({ file: z.file, cents: T.tuning(x, hz, 0.1, first).cents, looped: z.loop ? T.tuning(x, hz, goes + 0.3, goes + 2.3).cents : 0 });
      }
    }
    return out;
  });
  const worst = (k: 'cents' | 'looped') => r.reduce((a, b) => (Math.abs(b[k]) > Math.abs(a[k]) ? b : a));
  console.log('furthest off, cents', JSON.stringify([worst('cents'), worst('looped')]));
  expect(r.length).toBe(78);
  expect(r.filter((x) => Math.abs(x.cents) > 5 || Math.abs(x.looped) > 5)).toEqual([]);
});

test('the piano and the guitar sound on every key, as loud as other instruments and louder when played harder', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const out = [];
    for (const { set } of T.RECORDED) for (let key = 28; key <= 100; key += 4) {
      const patch = { type: 'samples', set: set.id, name: 's', params: {} }, louds = [];
      let bad = 0, top = 0;
      for (const vel of [0.3, 0.8, 1]) { const ch = await T.play(patch, [T.note(key, 0, 1, vel)], 1.6); louds.push(T.loudness(ch)); for (const x of ch) { for (const v of x) if (!Number.isFinite(v)) bad++; top = Math.max(top, T.peak(x, 1.5)); } }
      const chord = await T.play(patch, [0, 4, 7].map((i) => T.note(key + i, 0, 1, 1)), 1.2);
      out.push({ id: set.id, key, louds, bad, left: T.db(top), chord: T.db(Math.max(T.peak(chord[0]), T.peak(chord[1]))) });
    }
    return out;
  });
  for (const id of ['recorded-epiano', 'recorded-guitar']) console.log(id, r.filter((x) => x.id === id).map((x) => `${x.key}:${x.louds.map((l) => l.toFixed(0)).join('/')}/${x.chord.toFixed(0)}`).join(' '));
  const wrong = (what: string, bad: (x: (typeof r)[number]) => boolean) => expect.soft(r.filter(bad).map((x) => `${x.id} ${x.key} ${x.louds.map((l) => l.toFixed(1))} ${x.chord.toFixed(1)} ${x.left.toFixed(0)}`), what).toEqual([]);
  wrong('broken samples', (x) => x.bad > 0);
  // The middle of the keyboard is where the app compares instruments. The ends may keep some of their own balance.
  wrong('within 3 dB of -23 in the middle', (x) => x.key >= 48 && x.key <= 72 && Math.abs(x.louds[1] + 23) > 3);
  wrong('within 6 dB of -23 anywhere', (x) => Math.abs(x.louds[1] + 23) > 6);
  wrong('softer when played softly', (x) => x.louds[1] - x.louds[0] < 3 || x.louds[1] - x.louds[0] > 16);
  wrong('louder when played hard', (x) => x.louds[2] < x.louds[1]);
  wrong('three keys at full velocity stay below full scale', (x) => x.chord > -0.3);
  wrong('nothing left half a second after the key', (x) => x.left > -60);
});

test('from one recording to the next the piano gets louder without a jump', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const patch = { type: 'samples', set: 'recorded-epiano', name: 's', params: {} }, out = [];
    for (const key of [35, 52, 64, 76, 88]) { const l = []; for (const v of [20, 47, 48, 72, 73, 95, 96, 111, 112, 127]) l.push(T.loudness(await T.play(patch, [T.note(key, 0, 0.6, v / 127)], 0.8))); out.push({ key, l }); }
    return out;
  });
  for (const { key, l } of r) for (let i = 1; i < l.length; i++) { expect(l[i] - l[i - 1], `key ${key}, step ${i}`).toBeGreaterThan(-1.5); if (i % 2 === 0) expect(l[i] - l[i - 1], `key ${key}, change ${i}`).toBeLessThan(2); }
});

test('a held key goes round without a click and dies away', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const out = [];
    for (const { set } of T.RECORDED) for (const z of set.zones) {
      if (!z.loop) continue;
      const patch = { type: 'samples', set: set.id, name: 's', params: {} }, vel = ((z.velLo ?? 1) + (z.velHi ?? 127)) / 254;
      await T.loadPatches([patch], new OfflineAudioContext(2, 1, 48000));
      const long = T.readySound(`set:${set.id}:${z.file}`, 48000).duration, turn = long * z.loop[1], back = turn - long * z.loop[0];
      const [x] = await T.play(patch, [T.note(z.root, 0, turn + 8, vel)], turn + 8);
      // Each of the first four returns against the sound between them.
      let click = 0;
      for (let k = 0; k < 4; k++) { const t = turn + k * back; click = Math.max(click, T.bend(x, t - 0.002, t + 0.002) / Math.max(1e-7, T.bend(x, t + 0.003, t + Math.max(0.03, back - 0.003)))); }
      const level = (t: number) => T.db(T.rms(x, t, t + 0.3));
      out.push({ file: z.file, click: T.db(click), /* A tenth of a second either side: over longer ones a string beats with itself. */ step: T.db(T.rms(x, turn, turn + 0.1)) - T.db(T.rms(x, turn - 0.1, turn)), dies: level(turn) - level(turn + 7.5), noise: T.db(T.peak(x, turn, turn + 0.5)) });
    }
    return out;
  });
  const top = [...r].sort((a, b) => b.click - a.click).slice(0, 4);
  console.log('loudest returns, dB over the sound beside them', top.map((x) => `${x.file} ${x.click.toFixed(1)}`).join(', '));
  expect(r.filter((x) => x.click > 3).map((x) => `${x.file} ${x.click.toFixed(1)}`)).toEqual([]);
  expect(r.filter((x) => Math.abs(x.step) > 2).map((x) => `${x.file} ${x.step.toFixed(1)}`)).toEqual([]);
  expect(r.filter((x) => x.dies < 15).map((x) => `${x.file} ${x.dies.toFixed(1)}`)).toEqual([]);
});

test('the kits sound on every pad, as loud as the synthesised ones, and other recordings answer harder strokes', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const out = [];
    for (const { id, patch } of T.RECORDED_KITS) for (const p of patch.pads) {
      const louds = [], tops = [];
      let bad = 0;
      for (const vel of [0.25, 0.8, 1]) { const ch = await T.play(patch, [T.note(p.note, 0, 0.1, vel)], 3.5); louds.push(T.loudness(ch)); tops.push(Math.max(T.peak(ch[0]), T.peak(ch[1]))); for (const x of ch) for (const v of x) if (!Number.isFinite(v)) bad++; }
      out.push({ id, name: p.name, sound: p.sound, louds, bad, top: T.db(tops[2]), meant: T.HITS[p.sound.slice(4)]?.level, takes: new Set([0.25, 0.5, 0.8, 1].map((v) => T.takeFor(p.sound, v).sound)).size });
    }
    return out;
  });
  console.log(r.filter((x) => x.meant).map((x) => `${x.name} ${x.louds.map((l) => l.toFixed(0)).join('/')} peak ${x.top.toFixed(1)}`).join(', '));
  for (const x of r) {
    expect.soft(x.bad, x.name).toBe(0);
    expect.soft(x.louds[0], x.name).toBeGreaterThan(-60);
    expect.soft(x.louds[1] - x.louds[0], x.name).toBeGreaterThan(6);
    expect.soft(x.louds[2], x.name).toBeGreaterThan(x.louds[1]);
    if (x.meant) expect.soft(Math.abs(x.louds[2] - x.meant), `${x.name} ${x.louds[2]} for ${x.meant}`).toBeLessThan(1.5);
    expect.soft(x.top, x.name).toBeLessThan(2);
  }
  expect(Object.fromEntries(r.filter((x) => x.takes > 1).map((x) => [x.name, x.takes]))).toMatchObject({ Kick: 4, Snare: 3, 'Closed hat': 4 });
});

test('the hats of the recorded kit choke each other', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { patch } = T.RECORDED_KITS[0], tail = async (...notes: object[]) => { const [x] = await T.play(patch, notes, 2); return T.db(T.rms(x, 0.9, 1.2)); };
    const out: Record<string, number> = { alone: await tail(T.note(46, 0, 0.1, 1)), kick: await tail(T.note(46, 0, 0.1, 1), T.note(36, 0.1, 0.1, 0.1)) };
    for (const n of [42, 44, 26]) out[n] = await tail(T.note(46, 0, 0.1, 1), T.note(n, 0.3, 0.1, 0.05));
    return out;
  });
  console.log('an open hat a second later, dB', JSON.stringify(r));
  expect(Math.abs(r.alone - r.kick)).toBeLessThan(3);
  for (const n of ['42', '44']) expect(r[n], n).toBeLessThan(r.alone - 20);
  expect(r['26']).toBeLessThan(r.alone - 6);
});

test('a song exports them the same every time, and a frozen track is the track', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const patches = [...T.RECORDED.map(T.recordedPatch), ...T.RECORDED_KITS.map((k: { patch: object }) => k.patch)], out = [];
    for (const patch of patches) {
      const drum = patch.type === 'pads', base = T.newProject(), notes = (drum ? [36, 42, 38, 46, 42, 39, 44] : [45, 52, 57, 61, 64, 69, 57]).map((pitch, i) => ({ id: `n${i}`, pitch, start: i * 240, dur: drum ? 60 : 900, vel: 40 + i * 12 }));
      const track = { ...T.newTrack('piano', 'T'), id: 't', kind: drum ? 'drum' : 'instrument', patch };
      const p = { ...base, master: { ...base.master, style: 'clean', volume: 1 }, band: [], tracks: [track], sections: base.sections.slice(0, 1).map((s: object) => ({ ...s, notes: { t: notes } })) };
      const arr = T.renderArrangement(p), /* The master is left out of it, as it is of a frozen track. */ o = { bpm: p.bpm, humanize: false, project: p, mix: { t: { gain: 1, pan: 0 } }, sampleRate: 48000, bits: 32 };
      const [a] = await T.renderPcm(arr, o), [b] = await T.renderPcm(arr, o);
      let d = 0, e = 0;
      for (let i = 0; i < a.length; i++) { d += (a[i] - b[i]) ** 2; e += a[i] ** 2; }
      const heard = arr.notes.filter((n: { channel: string }) => n.channel === 't').length;
      const { asset } = await T.renderFreeze(p, 't'), file = await T.loadAsset(asset, 48000);
      out.push({ name: patch.name, twice: 10 * Math.log10(d / e + 1e-20), level: T.db(T.rms(a, 0, a.length / 48000)), frozen: T.db(T.rms(file.getChannelData(0), 0, file.duration)) - T.db(T.rms(a, 0, file.duration)), heard });
    }
    return out;
  });
  console.log(JSON.stringify(r));
  for (const x of r) { expect(x.heard, x.name).toBe(7); expect(x.level, x.name).toBeGreaterThan(-60); expect(x.twice, x.name).toBeLessThan(-60); expect(Math.abs(x.frozen), x.name).toBeLessThan(0.1); }
});
