// An effect can sit on anything that sounds. One song for every kind of source, exported with effects on
// its channel, and the exports are compared.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ importAudio }, { encodeWav }, schema, project, daw, { renderArrangement }, { renderPcm }, mix, { newInsert }, sets, voices, mixer, { makeFx }, { formatOf }] = await Promise.all([
    '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/fx/registry.ts', '/src/audio/instruments/sets.ts', '/src/audio/fx/kernels/testVoices.ts', '/src/state/mixer.ts', '/src/audio/fx/host.ts', '/src/state/format.ts'].map(load));
  const rate = 48000, wav = async (x: Float32Array) => (await encodeWav([x, x], rate, 24)).arrayBuffer() as Promise<ArrayBuffer>;
  const note = (pitch: number, tick: number, dur: number) => ({ id: `${pitch}-${tick}`, pitch, start: tick, dur, vel: 90 });
  const pluck = voices.pluck(rate, [60], 1.5) as Float32Array, sound = `asset:${(await importAudio(await wav(pluck), 'pluck', 'audio/wav')).info.id}`, take = (await importAudio(await wav(voices.sing(rate, { seconds: 3.5, vowel: 'aFemale', level: 0.4, pitch: (t: number) => (t % 0.9 < 0.1 ? null : 60) })), 'take', 'audio/wav')).info;
  // A set of recordings, as one that the user has fetched.
  const file = await wav(pluck), hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', file))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  sets.registerSet({ id: 'test-set', name: 'Test', category: 'Test', credit: 'Made here', base: 'https://nowhere.test/', files: [{ name: 'a.wav', bytes: file.byteLength, hash }], zones: [{ file: 'a.wav', root: 60, lo: 0, hi: 127 }] });
  await sets.installSet('test-set', { fetcher: async () => new Response(file.slice(0)) });
  const patches: Record<string, object | undefined> = {
    'synth patch': { type: 'synth', preset: 'bass-acid-saw', name: 's', params: {} }, 'set of samples': { type: 'samples', set: 'test-set', name: 's', params: {} }, sampler: { type: 'sampler', name: 's', sound, params: { root: 60 } },
    pads: { type: 'pads', name: 'p', pads: [60, 64].map((n) => ({ ...daw.PAD_DEFAULTS, name: 'x', note: n, sound })) }, zones: { type: 'zones', name: 'z', params: {}, zones: [{ sound, root: 60, low: 0, high: 127, soft: 0, loud: 127 }] }, 'built-in instrument': undefined,
  };
  const empty = project.newProject(), base = (over: object) => schema.parseProject({ ...empty, bpm: 120, tracks: [], playback: { ...empty.playback, humanize: false, solo: {}, mute: { drums: true, bass: true, chords: true } }, master: { style: 'clean', volume: 0.8 }, ...over });
  const section = (notes: object, chords: object[] = []) => [{ ...empty.sections[0], repeat: 1, bars: 2, chords, notes }];
  const track = (over: object) => ({ ...project.newTrack('piano', 'T'), id: 't', volume: 0.8, ...over }), tune = { t: [note(60, 0, 900), note(64, 960, 900), note(60, 1920, 1700)] };
  /** Every kind of source: a song, and the channel that the effects go on. */
  const songs: Record<string, { p: never; at: string }> = {};
  for (const [name, patch] of Object.entries(patches)) songs[name] = { p: base({ tracks: [track({ patch })], sections: section(tune) }), at: 't' };
  const sung = () => { const p = base({ tracks: [track({ kind: 'audio' })], sections: section({}) }); p.clips = [daw.newClip({ trackId: 't', name: 'x', asset: take.id, start: 0, length: 3.5 })]; return p; };
  songs['recorded clip'] = { p: sung() as never, at: 't' };
  const chords = [{ id: 'c1', root: 0, quality: '', beats: 4 }, { id: 'c2', root: 9, quality: 'm', beats: 4 }];
  for (const part of ['chords', 'bass', 'drums']) songs[`band: ${part}`] = { p: base({ sections: section({}, chords), playback: { ...empty.playback, humanize: false, drumsOn: true, solo: {}, mute: Object.fromEntries(['chords', 'bass', 'drums'].filter((x) => x !== part).map((x) => [x, true])) } }), at: part };
  const routed = sung(); routed.buses = [{ id: 'room', name: 'Room', colour: 1, volume: 0.8, pan: 0, mute: false, solo: false }]; routed.strips = { t: { inserts: [], sends: [], output: 'room' } };
  songs.bus = { p: routed as never, at: 'room' };
  songs.master = { p: sung() as never, at: 'master' };
  const render = async (name: string, effects: [string, object?][], change = (p: never) => p) => {
    const { p, at } = songs[name], list = effects.map(([type, params]) => newInsert(type, params)), put = list.length ? mixer.addInserts(p, at, list) : p, q = change(put as never);
    if (mixer.stripOf(put, at).inserts.length !== list.length) throw new Error(`${name} refused an effect`);
    return (await renderPcm(renderArrangement(q), { bpm: 120, humanize: false, mix: mix.mixLevels(q), sampleRate: rate, bits: 24, project: q })) as Float32Array[];
  };
  const power = (x: Float32Array[]) => { let s = 0; for (const c of x) for (const v of c) s += v * v; return s; };
  const db = (x: Float32Array[], y: Float32Array[]) => 10 * Math.log10((power(x) + 1e-20) / (power(y) + 1e-20));
  /** What is different between two exports, against the first. */
  const apart = (x: Float32Array[], y: Float32Array[]) => db(x.map((c, k) => { const n = Math.max(c.length, y[k].length), d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = (c[i] ?? 0) - (y[k][i] ?? 0); return d; }), x);
  Object.assign(window, { T: { names: Object.keys(songs), songs, render, db, apart, power, schema, mixer, makeFx, formatOf } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('an effect changes every kind of source, twice where there are two, and in the order they stand in', async ({ page }) => {
  test.setTimeout(400_000);
  const rows = await inPage(page, async (T) => {
    const out: { name: string; level: number; again: number; none: number; one: number; two: number; driven: number; twice: number; order: number; added: number[] }[] = [];
    for (const name of T.names) {
      const drive: [string, object] = ['distortion', { drive: 24 }], room: [string, object] = ['reverb', { mix: 50 }], dry = await T.render(name, []), a = await T.render(name, [drive]);
      const added: number[] = []; for (const type of ['vocoder', 'shifter', 'tapedelay']) added.push(T.apart(dry, await T.render(name, [[type, type === 'shifter' ? { pitch: 5 } : {}]])));
      out.push({
        name, level: 10 * Math.log10(T.power(dry) / dry[0].length), again: T.apart(dry, await T.render(name, [])), none: T.apart(dry, await T.render(name, [['gain', {}]])),
        one: T.db(await T.render(name, [['gain', { gain: -6 }]]), dry), two: T.db(await T.render(name, [['gain', { gain: -6 }], ['gain', { gain: -6 }]]), dry),
        driven: T.apart(dry, a), twice: T.apart(a, await T.render(name, [drive, drive])), order: T.apart(await T.render(name, [drive, room]), await T.render(name, [room, drive])), added,
      });
    }
    return out;
  });
  console.log(rows.map((r) => `${r.name}: ${r.level.toFixed(0)} dB, again ${r.again.toFixed(0)}, empty gain ${r.none.toFixed(0)}, -6 dB ${r.one.toFixed(2)}, twice ${r.two.toFixed(2)}, distorted ${r.driven.toFixed(0)}, two of them ${r.twice.toFixed(0)}, other order ${r.order.toFixed(0)}, new ${r.added.map((v) => v.toFixed(0)).join(' ')}`).join('\n'));
  expect(rows.map((r) => r.name)).toEqual(['synth patch', 'set of samples', 'sampler', 'pads', 'zones', 'built-in instrument', 'recorded clip', 'band: chords', 'band: bass', 'band: drums', 'bus', 'master']);
  for (const r of rows) {
    expect(r.level, r.name).toBeGreaterThan(-60);
    // The same song gives the same sound, so every difference below is the effect. Voices are added up in no fixed order, which leaves a trace at -110 dB.
    expect(r.again, r.name).toBeLessThan(-95); expect(r.none, r.name).toBeLessThan(-95);
    expect(Math.abs(r.one + 6), r.name).toBeLessThan(0.1); expect(Math.abs(r.two + 12), r.name).toBeLessThan(0.1);
    for (const v of [r.driven, r.twice, r.order, ...r.added]) expect(v, r.name).toBeGreaterThan(-25);
  }
});

test('an effect from a later version is passed by, and stays in the song with its settings', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { p } = T.songs['recorded clip'], dry = await T.render('recorded clip', []), strange = { id: 'later', type: 'hologram', on: true, params: { depth: 3.5 }, side: 'chords' };
    const automation = [{ id: 'l', channel: 't', target: 'fx:later:depth', on: true, points: [{ id: 'a', tick: 0, value: 0.2, curve: 'linear' }, { id: 'b', tick: 1920, value: 0.9, curve: 'linear' }] }];
    const q = T.schema.parseProject(JSON.parse(JSON.stringify({ ...p, strips: { t: { inserts: [strange], sends: [], output: 'master' } }, automation }))), back = T.schema.parseProject(JSON.parse(JSON.stringify(q)));
    const off = T.schema.parseProject({ ...q, strips: { t: { ...q.strips.t, inserts: [{ ...q.strips.t.inserts[0], on: false }] } } }), ctx = new OfflineAudioContext(2, 128, 48000);
    return { refusal: await T.render('recorded clip', [], () => q).then(() => '', (e: Error) => e.message), same: T.apart(dry, await T.render('recorded clip', [], () => off)), node: T.makeFx(ctx, strange, () => {}), kept: back.strips.t.inserts[0], format: T.formatOf(q), line: back.automation };
  });
  console.log(JSON.stringify(r));
  // While playing there is nothing in its place. An export would not be the song, so it asks for a bypass first.
  expect(r.node).toBeNull(); expect(r.refusal).toContain('hologram'); expect(r.refusal).toContain('Bypass');
  expect(r.same).toBeLessThan(-120);
  expect(r.kept).toMatchObject({ id: 'later', type: 'hologram', on: true, params: { depth: 3.5 }, side: 'chords' });
  // It is not known to be new, so the song is marked as one that version 4 opens, which passes the effect by in the same way.
  expect(r.format).toBe(4);
  expect(r.line).toHaveLength(1); expect(r.line[0].points).toHaveLength(2);
});
