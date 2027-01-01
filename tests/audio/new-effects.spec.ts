// The effects of version 5 and later, inside songs: what an export holds, measured.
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

test('a voice makes another channel speak, muted or not, and only that channel', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m } = T, buzz = (hz: number) => (t: number) => 0.2 * (2 * ((hz * t) % 1) - 1);
    // A voice of 110 Hz for two seconds, and a synth on a note that is no overtone of it.
    const voice = await T.store([T.make(4, (t: number) => (t < 2 ? buzz(110)(t) : 0))]), synth = await T.store([T.make(4, buzz(147))]);
    const own = T.fx('vocoder', { noise: 0, sibilance: 0, play: 1, key: 0, octave: 3, detune: 0 }), song = T.song();
    const base = { ...song, tracks: song.tracks.map((t: { id: string }) => (t.id === 't2' ? { ...t, mute: true } : t)), clips: [T.clip({ trackId: 't1', name: 'v', asset: voice.id, start: 0, length: 4 }), T.clip({ trackId: 't2', name: 's', asset: synth.id, start: 0, length: 4 })] };
    const alone = m.addInserts(base, 't1', [own]), keyed = m.setInsertKey(alone, own.id, 't2');
    const at = (x: Float32Array, hz: number) => { let c = 0, s = 0; for (let i = 24000; i < 90000; i++) { const w = (2 * Math.PI * hz * i) / T.rate; c += x[i] * Math.cos(w); s += x[i] * Math.sin(w); } return T.db((2 * Math.hypot(c, s)) / 66000); };
    const all = []; for (const p of [alone, keyed]) { const [x] = await T.render(p); all.push({ voice: at(x, 330), synth: at(x, 441), own: at(x, 3 * 130.813), after: T.db(T.rms(x, 2.8, 3.8)), level: T.db(T.rms(x, 0.5, 1.8)) }); }
    return all;
  });
  console.log(JSON.stringify(r));
  const [alone, keyed] = r;
  expect(alone.own).toBeGreaterThan(alone.synth + 25); expect(alone.own).toBeGreaterThan(alone.voice + 25);
  expect(keyed.synth).toBeGreaterThan(keyed.own + 25); expect(keyed.synth).toBeGreaterThan(keyed.voice + 25);
  for (const x of r) expect(x.after).toBeLessThan(x.level - 40);
});

test('a shifted chord stays on the beat of the song, and a tape echo falls on the next one', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m } = T, hit = T.make(2, (t: number) => (t < 0.5 ? 0 : [220, 277.18, 329.63].reduce((s, hz) => s + 0.15 * Math.exp(-(t - 0.5) * 12) * Math.sin(2 * Math.PI * hz * (t - 0.5)), 0))), a = await T.store([hit]);
    const base = { ...T.song(), clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 0, length: 2 })] };
    /** When the sound has reached half its strength, in ms from `from`. */
    const starts = (x: Float32Array, from: number) => { let top = 0; for (let t = from; t < from + 0.06; t += 0.002) top = Math.max(top, T.rms(x, t, t + 0.006)); for (let t = from - 0.1; t < from + 0.1; t += 0.001) if (T.rms(x, t, t + 0.006) > top / 2) return (t + 0.003 - from) * 1000; return NaN; };
    const at = (x: Float32Array, hz: number) => { let c = 0, s = 0; for (let i = 25000; i < 40000; i++) { const w = (2 * Math.PI * hz * i) / T.rate; c += x[i] * Math.cos(w); s += x[i] * Math.sin(w); } return T.db((2 * Math.hypot(c, s)) / 15000); };
    const [dry] = await T.render(base), [up] = await T.render(m.addInserts(base, 't1', [T.fx('shifter', { pitch: 5, keep: 0 })])), [echo] = await T.render(m.addInserts(base, 't1', [T.fx('tapedelay', { time: 500, mix: 50, feedback: 0 })]));
    return { starts: [starts(dry, 0.5), starts(up, 0.5), starts(echo, 1)], chord: [220, 277.18, 329.63].map((hz) => at(up, hz * 2 ** (5 / 12)) - at(dry, hz)), old: at(up, 220) - at(dry, 220) };
  });
  console.log(JSON.stringify(r));
  expect(Math.abs(r.starts[1] - r.starts[0])).toBeLessThan(10); expect(Math.abs(r.starts[2] - r.starts[0])).toBeLessThan(4);
  for (const d of r.chord) expect(Math.abs(d)).toBeLessThan(2); expect(r.old).toBeLessThan(-15);
});
