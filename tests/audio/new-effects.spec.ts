// The effects of version 5, inside songs: what an export holds, measured.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ importAudio }, { encodeWav }, schema, project, daw, { renderArrangement }, { renderPcm }, mix, registry, mixer, learn, freeze, host] = await Promise.all([
    '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/fx/registry.ts', '/src/state/mixer.ts', '/src/features/mixer/learnNoise.ts', '/src/state/freeze.ts', '/src/audio/fx/host.ts'].map(load));
  const rate = 48000;
  const store = async (ch: Float32Array[]) => (await importAudio(await (await encodeWav(ch, rate, 24)).arrayBuffer(), 'take', 'audio/wav')).info;
  const make = (seconds: number, f: (t: number, i: number) => number) => Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => f(i / rate, i));
  const song = () => {
    const p = project.newProject(), audio = ['t1', 't2'].map((id) => ({ ...project.newTrack('piano', id), id, kind: 'audio', volume: 1 }));
    return schema.parseProject({ ...p, bpm: 120, tracks: audio, sections: [{ ...p.sections[0], chords: [], notes: {}, bars: 2, repeat: 1 }], playback: { ...p.playback, drumsOn: false, humanize: false }, master: { style: 'clean', volume: 1 } });
  };
  const render = async (p: never) => (await renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mix.mixLevels(p), sampleRate: rate, bits: 24, project: p })) as Float32Array[];
  const rms = (x: Float32Array, a: number, b: number) => { let s = 0; const i0 = Math.round(a * rate), i1 = Math.round(b * rate); for (let i = i0; i < i1; i++) s += x[i] * x[i]; return Math.sqrt(s / (i1 - i0)); };
  const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
  let seed = 11; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
  Object.assign(window, { T: { store, make, song, render, rms, db, rate, noise, m: mixer, learn, schema, freeze, registry, host, clip: daw.newClip, fx: registry.newInsert } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('the noise of a track is learned from the track itself, and an export is quieter by what was asked', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m, rate } = T, hiss = T.make(4, () => 0.01 * T.noise());
    // A tone that rests from 2 to 3 s, with hiss under all of it.
    const take = T.make(4, (t: number, i: number) => hiss[i] + (t >= 2 && t < 3 ? 0 : 0.2 * Math.sin(2 * Math.PI * 440 * t))), a = await T.store([take, take]);
    const base = { ...T.song(), clips: [T.clip({ trackId: 't1', name: 'take', asset: a.id, start: 0, length: 4 })] };
    // An effect before it doubles the noise, and one after it must not count.
    const own = T.fx('denoise', { reduce: 12 }), p = m.addInserts(base, 't1', [T.fx('gain', { gain: 6 }), own, T.fx('gain', { gain: -20 })]);
    const found = await T.learn.learnFrom(p, own.id, null), taught = m.setInsertParams(p, own.id, found.params), looped = await T.learn.learnFrom(p, own.id, { start: 2000, end: 2800 });
    const before = await T.render(p), after = await T.render(taught), again = await T.render(T.schema.parseProject(JSON.parse(JSON.stringify(taught))));
    // Even noise has a third of its square as power. The bands around 1 kHz against the density that is really there.
    const right = 10 * Math.log10(((0.01 * 2 * 0.99763) ** 2) / 3 / (rate / 2));
    let same = 0; for (let i = 0; i < after[0].length; i++) same = Math.max(same, Math.abs(after[0][i] - again[0][i]));
    const steady = { ...base, clips: base.clips.map((c: object) => ({ ...c, start: 0, length: 1.9 })) };
    return {
      at: found.at, off: ['n14', 'n18', 'n22', 'n26'].map((k) => found.params[k] - right), offLoop: ['n14', 'n18', 'n22', 'n26'].map((k) => looped.params[k] - right),
      pause: T.db(T.rms(after[0], 2.2, 2.8) / T.rms(before[0], 2.2, 2.8)), tone: T.db(T.rms(after[0], 0.5, 1.5) / T.rms(before[0], 0.5, 1.5)), same,
      thaws: !T.freeze.holds(p, taught, 't1'),
      refused: await T.learn.learnFrom(m.addInserts(steady, 't1', [own]), own.id, null).then(() => '', (e: Error) => e.message),
    };
  });
  console.log(JSON.stringify(r));
  expect(r.at).toBeGreaterThan(1.99); expect(r.at).toBeLessThan(2.51);
  for (const d of [...r.off, ...r.offLoop]) expect(Math.abs(d)).toBeLessThan(1.5);
  expect(Math.abs(r.pause + 12)).toBeLessThan(1); expect(Math.abs(r.tone)).toBeLessThan(0.1);
  expect(r.same).toBeLessThan(1e-6); expect(r.thaws).toBe(true);
  expect(r.refused).toContain('Loop a place');
});

test('a voice makes room for itself in a guitar with the dynamic equaliser, and nowhere else', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m } = T, tone = (hz: number, a: number) => (t: number) => a * Math.sin(2 * Math.PI * hz * t);
    const guitar = T.make(4, (t: number) => tone(2500, 0.1)(t)), low = T.make(4, tone(200, 0.1)), voice = T.make(4, (t: number) => (t < 2 ? 0.4 * Math.sin(2 * Math.PI * 2500 * t) : 0));
    const [g, v] = [await T.store([guitar, low]), await T.store([voice, voice])];
    const own = T.fx('dynamiceq', { f3: 2500, q3: 1, d3: -6, h3: -30, a3: 5, r3: 100 });
    let p = { ...T.song(), clips: [T.clip({ trackId: 't1', name: 'g', asset: g.id, start: 0, length: 4 }), T.clip({ trackId: 't2', name: 'v', asset: v.id, start: 0, length: 4 })] };
    // The voice moves the guitar but is itself not heard.
    p = { ...p, tracks: p.tracks.map((t: { id: string }) => (t.id === 't2' ? { ...t, mute: true } : t)) };
    const plain = await T.render(p), keyed = await T.render(m.setInsertKey(m.addInserts(p, 't1', [own]), own.id, 't2'));
    const change = (c: number, a: number, b: number) => T.db(T.rms(keyed[c], a, b) / T.rms(plain[c], a, b));
    return { sung: change(0, 1, 1.8), rest: change(0, 3, 3.8), other: change(1, 1, 1.8) };
  });
  console.log(JSON.stringify(r));
  expect(Math.abs(r.sung + 6)).toBeLessThan(0.1); expect(Math.abs(r.rest)).toBeLessThan(0.05); expect(Math.abs(r.other)).toBeLessThan(0.15);
});

test('every built-in effect is as late as it says, so nothing slides in time', async ({ page }) => {
  const rows = await inPage(page, async (T) => {
    const { rate } = T, out: { id: string; says: number; off: number }[] = [];
    const sound = T.make(1, (t: number) => (t < 0.8 ? T.noise() * 0.2 : 0));
    for (const e of T.registry.EFFECTS) {
      const says = Math.round(e.latency?.(rate) ?? 0);
      if (!says) continue;
      const ctx = new OfflineAudioContext(2, rate * 1.2, rate), b = ctx.createBuffer(1, sound.length, rate), s = ctx.createBufferSource(), i = T.fx(e.id);
      b.copyToChannel(sound, 0); s.buffer = b;
      await T.host.prepareFx(ctx, [i]);
      const n = T.host.makeFx(ctx, i, () => {}); s.connect(n.input); n.output.connect(ctx.destination); s.start();
      const y = (await ctx.startRendering()).getChannelData(0);
      let best = 0, at = 0;
      for (let d = Math.max(0, says - 300); d <= says + 300; d++) { let c = 0; for (let k = 12000; k < 24000; k++) c += sound[k] * y[k + d]; if (Math.abs(c) > best) { best = Math.abs(c); at = d; } }
      out.push({ id: e.id, says, off: at - says });
    }
    return out;
  });
  console.log(rows.map((r) => `${r.id} says ${r.says}, off by ${r.off}`).join('\n'));
  expect(rows.map((r) => r.id)).toContain('denoise');
  // Two of them move the sound to and fro on purpose, around the time they report. A filter may turn the wave by a few samples.
  for (const r of rows) expect(Math.abs(r.off), r.id).toBeLessThanOrEqual(['vibrato', 'lofi'].includes(r.id) ? 60 : r.id === 'denoise' ? 0 : 3);
});
