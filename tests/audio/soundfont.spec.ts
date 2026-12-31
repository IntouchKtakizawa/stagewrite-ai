// Instruments of several recordings, and those read from a SoundFont, measured on what comes out.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [m, { importAudio }, { encodeWav }, sf2, font, inst, make, parts, player, project, exporter] = await Promise.all([
    load('/tests/audio/measure.ts'), load('/src/audio/clips/buffers.ts'), load('/src/audio/wav.ts'), load('/src/audio/soundfont/sf2.ts'), load('/tests/soundfont.ts'), load('/src/audio/instruments/index.ts'), load('/src/features/instruments/make.ts'),
    load('/src/features/instruments/parts.ts'), load('/src/audio/player.ts'), load('/src/state/project.ts'), load('/src/audio/renderAudio.ts'),
  ]);
  const tone = async (hz: number, seconds = 1.5, amp = 0.5) => {
    const x = Float32Array.from({ length: Math.round(48000 * seconds) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / 48000));
    return `asset:${(await importAudio(await (await encodeWav([x], 48000, 24)).arrayBuffer(), `${hz}`, 'audio/wav')).info.id}`;
  };
  /** Import the first preset of a font the way the dialog does, into a song that only takes tracks. */
  const imported = async (spec: object) => {
    const f = await sf2.openFont(new Blob([font.makeSf2(spec)]), 'x.sf2'), v = sf2.readPreset(f, 0);
    let song = { id: 'song', tracks: [] as { patch: unknown }[] };
    const studio = { toast: () => {}, api: { current: () => song, update: (g: (p: typeof song) => typeof song) => (song = g(song)), undoIfLatest: () => {} } };
    await make.importFont(studio, f, v, f.presets[0].name);
    return song.tracks[0].patch;
  };
  const note = (pitch: number, time: number, dur: number, vel = 0.8) => ({ pitch, time, dur, vel });
  const zones = (list: object[], params = {}) => ({ type: 'zones', name: 'z', params, zones: list });
  Object.assign(window, { T: { ...m, ...font, ...inst, ...parts, ...make, sf2, tone, imported, note, zones, player, project, exporter } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('each key and loudness plays its own recording, in tune', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const low = await T.tone(220), high = await T.tone(1000), hard = await T.tone(3000);
    const patch = T.zones([{ ...T.newZone(low, 57), high: 65 }, { ...T.newZone(high, 83), low: 66, loud: 99, tune: 0 }, { ...T.newZone(hard, 100), low: 66, soft: 100 }]);
    const at = async (pitch: number, vel: number, hz: number) => { const [x] = await T.play(patch, [T.note(pitch, 0, 0.6, vel)], 0.8); return T.db(T.strength(x, hz, 0.1, 0.5)); };
    const [x] = await T.play(patch, [T.note(64, 0, 0.6, 1)], 0.8);
    return { low: await at(57, 0.6, 220), high: await at(83, 0.6, 1000), notHard: await at(83, 0.6, 3000 * 2 ** (-17 / 12)), hard: await at(100, 1, 3000), cents: T.tuning(x, 220 * 2 ** (7 / 12), 0.1, 0.5).cents, gone: await T.loadPatches([T.zones([T.newZone('asset:nothere')])], new OfflineAudioContext(1, 1, 48000)) };
  });
  for (const v of [r.low, r.high, r.hard]) expect(v).toBeGreaterThan(-14);
  expect(r.notHard).toBeLessThan(-50);
  expect(Math.abs(r.cents)).toBeLessThan(1);
  expect(r.gone).toEqual(['nothere']);
});

test('layers of one note count as one voice, and choke groups end each other', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const a = await T.tone(500), b = await T.tone(1700), both = [T.newZone(a, 60), T.newZone(b, 60)];
    const [one] = await T.play(T.zones(both, { voices: 1 }), [T.note(60, 0, 0.6, 1)], 0.8);
    const [two] = await T.play(T.zones(both, { voices: 1 }), [T.note(60, 0, 1.4, 1), T.note(72, 0.5, 0.6, 1)], 1.4);
    const hats = [{ ...T.newZone(a, 60), high: 60, params: { choke: 1, oneShot: 1 } }, { ...T.newZone(b, 61), low: 61, params: { choke: 1 } }];
    const [hat] = await T.play(T.zones(hats), [T.note(60, 0, 0.05, 1), T.note(61, 0.4, 0.4, 1)], 1);
    const s = (x: Float32Array, hz: number, from: number, to: number) => T.db(T.strength(x, hz, from, to));
    return { a: s(one, 500, 0.1, 0.5), b: s(one, 1700, 0.1, 0.5), first: s(two, 500, 0.6, 1), second: s(two, 1000, 0.6, 1), open: s(hat, 500, 0.1, 0.35), shut: s(hat, 500, 0.45, 0.75), closed: s(hat, 1700, 0.45, 0.75) };
  });
  for (const v of [r.a, r.b, r.second, r.open, r.closed]) expect(v).toBeGreaterThan(-12);
  expect(r.first).toBeLessThan(-40); expect(r.shut).toBeLessThan(-40);
});

test('a preset of a SoundFont is in tune before and inside a short loop, and as loud as other instruments', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    // One cycle of 441 Hz is 100 samples here, and does not come out even at 48 kHz.
    const patch = await T.imported({ samples: [{ name: 'Tone', rate: 44100, data: T.sine(441, 44100, 3000, 0.9), loop: [2000, 2100], pitch: 69, correction: -4 }], instruments: [[{ gens: [[54, 1]], use: 0 }]], presets: [{ name: 'Lead', parts: [{ use: 0 }] }] });
    const [x] = await T.play(patch, [T.note(69, 0, 3, 0.8)], 3.2), [up] = await T.play(patch, [T.note(81, 0, 3, 0.8)], 3.2);
    const hz = 441 * 2 ** (-4 / 1200);
    return { type: patch.type, sound: patch.zones[0].sound, before: T.tuning(x, hz, 0.005, 0.04, 1).cents, inside: T.tuning(x, hz, 0.5, 2.5, 1).cents, up: T.tuning(up, hz * 2, 0.5, 2.5, 1).cents, held: T.db(T.rms(x, 2, 2.9)) - T.db(T.rms(x, 0.1, 0.4)), clean: T.tuning(x, hz, 0.5, 2.5, 1).clear, level: T.loudness((await T.play(patch, [T.note(60, 0, 1, 0.8)], 1))) };
  });
  expect(r.type).toBe('zones'); expect(r.sound).toMatch(/^asset:/);
  expect(Math.abs(r.inside)).toBeLessThan(1); expect(Math.abs(r.up)).toBeLessThan(1); expect(Math.abs(r.before)).toBeLessThan(6);
  expect(Math.abs(r.held)).toBeLessThan(0.2);
  expect(Math.abs(r.level + 23)).toBeLessThan(3);
});

test('its envelope falls as fast as the file says, and left and right stay apart', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const long = (hz: number) => T.sine(hz, 44100, 4410, 0.8), pair = [{ name: 'L', rate: 44100, data: long(441), loop: [2000, 4000], pitch: 69, link: 1, type: 4 }, { name: 'R', rate: 44100, data: long(882), loop: [2000, 4000], pitch: 69, link: 0, type: 2 }];
    // Decay of 8 s to silence, release of 1 s: 12.5 and 100 dB a second.
    const env = [[54, 1], [36, 3600], [37, 1000], [38, 0]];
    const patch = await T.imported({ samples: pair, instruments: [[{ gens: [...env, [17, -500]], use: 0 }, { gens: [...env, [17, 500]], use: 1 }]], presets: [{ name: 'Wide', parts: [{ use: 0 }] }] });
    const [l, rt] = await T.play(patch, [T.note(69, 0, 2, 1)], 3), s = (x: Float32Array, hz: number, a: number) => T.db(T.strength(x, hz, a, a + 0.1));
    return { parts: patch.zones.length, decay: s(l, 441, 0.5) - s(l, 441, 1.5), release: s(l, 441, 2.1) - s(l, 441, 2.4), left: s(l, 441, 0.2) - s(l, 882, 0.2), right: s(rt, 882, 0.2) - s(rt, 441, 0.2) };
  });
  expect(r.parts).toBe(1);
  expect(Math.abs(r.decay - 12.5)).toBeLessThan(1);
  // The key is up, so the decay goes on under the release.
  expect(r.release).toBeGreaterThan(27); expect(r.release).toBeLessThan(37);
  expect(r.left).toBeGreaterThan(40); expect(r.right).toBeGreaterThan(40);
});

test('recordings without a note in their name are placed by listening', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const file = (hz: number, name: string) => { const n = 48000, x = Int16Array.from(T.sine(hz, 48000, n, 0.6), (v: number) => Math.round(v * 32767)); return new File([T.sf2.wav16({ channels: [x], rate: 48000 })], name); };
    const made = await T.partsOfFiles([file(261.63, 'one.wav'), file(523.25, 'two.wav'), file(130.81, 'three.wav')]);
    // Named as makers do who call middle C C3.
    const other = await T.partsOfFiles([file(261.7, 'Horn C3.wav'), file(523.3, 'Horn C4.wav')]);
    const high = await T.partsOfFiles([file(2093, 'x.wav'), file(3520, 'y.wav'), file(55, 'z.wav')]);
    return { high: high.zones.map((z: { root: number }) => z.root), roots: made.zones.map((z: { root: number }) => z.root), heard: made.heard, other: other.zones.map((z: { root: number }) => z.root), moved: other.moved, name: other.name };
  });
  expect(r).toEqual({ high: [33, 96, 105], roots: [48, 60, 72], heard: 3, other: [60, 72], moved: 1, name: 'Horn' });
});

test('an import that is given up leaves nothing behind, and one that is too large is refused before it is read', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { listAssets } = await import(/* @vite-ignore */ '/src/state/assets.ts' as string), tones = [300, 400, 500, 600].map((hz) => ({ name: `T${hz}`, rate: 44100, data: T.sine(hz, 44100, 4410), pitch: 60 }));
    const f = await T.sf2.openFont(new Blob([T.makeSf2({ samples: tones, instruments: [tones.map((_, i) => ({ gens: [[43, [i * 30, i * 30 + 29]]], use: i }))], presets: [{ name: 'Four', parts: [{ use: 0 }] }] })])), v = T.sf2.readPreset(f, 0);
    const song = { id: 's', tracks: [] }, studio = { toast: () => {}, api: { current: () => song } }, before = (await listAssets()).length, stop = new AbortController(), steps: number[] = [];
    const end = await T.importFont(studio, f, v, 'Four', (n: number) => { steps.push(n); if (n >= 0.5) stop.abort(); }, stop.signal).catch((e: Error) => e.name);
    const large = await T.importFont(studio, f, { ...v, zones: v.zones.map((z: { cut: object }) => ({ ...z, cut: { ...z.cut, end: 9e7 } })) }, 'Large').catch((e: Error) => e.message);
    return { end, steps, left: (await listAssets()).length - before, tracks: song.tracks.length, large };
  });
  expect(r).toMatchObject({ end: 'AbortError', steps: [0.25, 0.5], left: 0, tracks: 0 });
  expect(r.large).toMatch(/would need \d+ MB of memory/);
});
