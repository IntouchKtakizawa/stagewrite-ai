// Hosted plugins, run by the browser in its audio thread and measured on the samples that come out.
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [registry, host, desk, catalogue, { importAudio }, wav, schema, project, daw, { renderArrangement }, render, mix] = await Promise.all([
    '/src/audio/fx/registry.ts', '/src/audio/fx/host.ts', '/src/audio/desk.ts', '/src/audio/plugins/catalogue.ts', '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts',
  ].map(load));
  const rate = 48000;
  /** A buzz with every harmonic of 110 Hz. */
  const buzz = (seconds: number) => Float32Array.from({ length: rate * seconds }, (_, i) => 0.3 * (2 * (((110 * i) / rate) % 1) - 1));
  const through = async (inserts: object[], x: Float32Array, during?: (nodes: { param(id: string): unknown; settle?(): Promise<void> }[]) => void) => {
    const ctx = new OfflineAudioContext(2, x.length, rate), b = ctx.createBuffer(1, x.length, rate), source = ctx.createBufferSource(), errors: string[] = [], nodes = [];
    b.copyToChannel(x as Float32Array<ArrayBuffer>, 0); source.buffer = b;
    await host.prepareFx(ctx, inserts);
    let at: AudioNode = source;
    for (const i of inserts) { try { const n = host.makeFx(ctx, i, (m: string) => errors.push(m)); if (n) { at.connect(n.input); at = n.output; nodes.push(n); } } catch (e) { errors.push((e as Error).message); } }
    at.connect(ctx.destination); source.start();
    during?.(nodes);
    for (const n of nodes) await n.settle?.();
    const out = await ctx.startRendering();
    await new Promise((r) => setTimeout(r, 50));
    return { y: out.getChannelData(0), errors, latency: nodes.map((n) => n.latency) };
  };
  /** How much of one frequency there is between two times. */
  const tone = (y: Float32Array, hz: number, a: number, b: number) => { let re = 0, im = 0; const i0 = Math.round(a * rate), i1 = Math.round(b * rate); for (let i = i0; i < i1; i++) { const w = (2 * Math.PI * hz * i) / rate; re += y[i] * Math.cos(w); im += y[i] * Math.sin(w); } return (2 * Math.hypot(re, im)) / (i1 - i0); };
  /** One recording of the buzz with the plugin on its track. */
  const song = async (insert: object, automation: object[] = []) => {
    const info = (await importAudio(await (await wav.encodeWav([buzz(8)], rate, 24)).arrayBuffer(), 'buzz.wav', 'audio/wav')).info, p = project.newProject();
    return schema.parseProject({ ...p, bpm: 120, tracks: [{ ...project.newTrack('piano', 'one'), id: 'one', kind: 'audio', volume: 1 }], sections: [{ ...p.sections[0], chords: [], notes: {}, bars: 4, repeat: 1 }], playback: { ...p.playback, drumsOn: false, bassOn: false },
      clips: [daw.newClip({ trackId: 'one', name: 'buzz', asset: info.id, start: 0, length: 8 })], strips: { one: { inserts: [insert], sends: [], output: 'master' } }, automation });
  };
  Object.assign(window, { P: { registry, host, Desk: desk.Desk, catalogue, buzz, through, tone, song, rate, load, renderArrangement, render, mix, schema } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = { P: any };

test('a plugin is found, loaded and heard, with its values from the first block', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { registry, buzz, through, tone } = (window as unknown as Page).P, x = buzz(1);
    const at = async (vowel: number, more = {}) => { const { y, errors } = await through([{ ...registry.newInsert('wam-vowel', { vowel, edge: 100 }), ...more }], x); return { low: tone(y, 330, 0.05, 1), mid: tone(y, 770, 0.05, 1), early: tone(y, 770, 0.01, 0.05), errors }; };
    return { ah: await at(0), ee: await at(2), off: await at(0, { on: false }), dry: { low: tone(x, 330, 0.05, 1), mid: tone(x, 770, 0.05, 1) } };
  });
  expect(r.ah.errors).toEqual([]);
  // "Ah" has its first resonance at 730 Hz and "Ee" at 270 Hz.
  expect(r.ah.mid / r.ah.low).toBeGreaterThan(4 * (r.dry.mid / r.dry.low)); expect(r.ee.low / r.ee.mid).toBeGreaterThan(3 * (r.dry.low / r.dry.mid));
  expect(r.ah.early).toBeGreaterThan(r.ah.mid * 0.5);
  expect(r.off.mid).toBeCloseTo(r.dry.mid, 4); expect(r.off.low).toBeCloseTo(r.dry.low, 4);
});

test('automation moves a plugin at the right time, in an export of several windows, the same every time', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { registry, song, tone, renderArrangement, render, mix, rate } = (window as unknown as Page).P;
    const insert = registry.newInsert('wam-vowel', { edge: 100 }), point = (id: string, tick: number, value: number) => ({ id, tick, value, curve: 'hold' });
    // Ah, from two seconds on Ee, from six seconds on Ah again.
    const p = await song(insert, [{ id: 'l', channel: 'one', target: `fx:${insert.id}:vowel`, on: true, points: [point('a', 0, 0), point('b', 1920, 0.5), point('c', 5760, 0)] }]);
    const go = async (o = {}) => (await render.renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mix.mixLevels(p), project: p, sampleRate: rate, bits: 24, tail: 0, ...o }))[0] as Float32Array;
    const one = await go(), two = await go(), part = await go({ range: { start: 1440, end: 3840 } });
    // Above one: "Ah", below: "Ee".
    const kind = (y: Float32Array, a: number, b: number) => tone(y, 770, a, b) / tone(y, 220, a, b);
    let apart = 0;
    for (let i = 0; i < one.length; i++) apart = Math.max(apart, Math.abs(one[i] - two[i]));
    return { ah: kind(one, 0.1, 1.95), ee: kind(one, 2.1, 5.95), again: kind(one, 6.1, 7.9), soon: kind(one, 2.05, 2.25), before: kind(one, 1.75, 1.95), partAh: kind(part, 0.1, 0.45), partEe: kind(part, 0.6, 2.4), apart };
  });
  for (const v of [r.ah, r.again, r.before, r.partAh]) expect(v).toBeGreaterThan(2);
  for (const v of [r.ee, r.soon, r.partEe]) expect(v).toBeLessThan(0.3);
  expect(r.apart).toBeLessThan(1e-4);
});

test('a plugin that breaks harms nothing else', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { registry, catalogue, buzz, through } = (window as unknown as Page).P, x = buzz(0.5);
    const add = (id: string, createInstance: (g: string, ctx: BaseAudioContext) => Promise<unknown>) => catalogue.PLUGINS.push({ id, name: id, category: 'Utility', about: '', params: [], plugin: { load: async () => ({ createInstance }) } });
    const like = (node: AudioNode, late = 0) => ({ audioNode: Object.assign(node, { getParameterInfo: async () => ({}), setParameterValues: async () => {}, getState: async () => ({}), getCompensationDelay: async () => late, destroy() {} }), destroyGui() {} });
    add('wam-dead', async () => { throw new Error('no licence'); });
    add('wam-nan', async (_, ctx) => { const s = ctx.createWaveShaper(); s.curve = new Float32Array([NaN, NaN, NaN]); return like(s); });
    add('wam-late', async (_, ctx) => { const d = ctx.createDelay(1); d.delayTime.value = 0.01; return like(d, 480); });
    const one = async (type: string) => { const { y, errors, latency } = await through([{ id: type, type, on: true, params: {} }, registry.newInsert('eq3')], x); return { errors, latency, finite: y.every(Number.isFinite), peak: y.reduce((m: number, v: number) => Math.max(m, Math.abs(v)), 0) }; };
    return { dead: await one('wam-dead'), nan: await one('wam-nan'), late: await one('wam-late') };
  });
  expect(r.dead.errors).toEqual(['wam-dead: no licence']); expect(r.dead.peak).toBeGreaterThan(0.2);
  expect(r.nan.errors).toEqual(['The plugin put out a broken signal']); expect(r.nan.finite).toBe(true);
  expect(r.late.errors).toEqual([]); expect(r.late.latency[0]).toBeCloseTo(0.01, 6);
});
