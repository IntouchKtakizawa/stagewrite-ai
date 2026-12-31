// Pedals and wheels, measured on whole songs as they are exported, and on the live engine.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [m, project, notes, schema, arrange, render, mix, presets, { importAudio }, { encodeWav }, eng] = await Promise.all([
    load('/tests/audio/measure.ts'), load('/src/state/project.ts'), load('/src/music/notes.ts'), load('/src/state/schema.ts'), load('/src/audio/arrange.ts'), load('/src/audio/renderAudio.ts'), load('/src/audio/mix.ts'), load('/src/audio/instruments/presets/index.ts'), load('/src/audio/clips/buffers.ts'), load('/src/audio/wav.ts'), load('/src/audio/engine.ts')]);
  /** Two bars at 120 BPM with one held note, on a track with this sound. */
  const song = (sound: { instrument?: string; patch?: object; bend?: number }, controls: number[][], list = [[60, 0, 1920]]) => {
    const base = project.emptyProject(), t = { ...project.newTrack(sound.instrument ?? 'piano', 'T'), patch: sound.patch ?? null, ...(sound.bend ? { bend: sound.bend } : {}) };
    const points = controls.map(([control, tick, value]) => ({ control, tick, value }));
    return { ...base, bpm: 120, tracks: [t], sections: [{ ...project.emptySection('A', 2), notes: { [t.id]: list.map(([pitch, start, dur]) => notes.makeNote({ pitch, start, dur, vel: 100 })) }, ...(points.length ? { controls: { [t.id]: points } } : {}) }] };
  };
  const out = async (p: object, o = {}) => (await render.renderPcm(arrange.renderArrangement(p), { bpm: 120, humanize: false, mix: mix.mixLevels(p), project: p, sampleRate: 48000, bits: 24, tail: 0, ...o }))[0] as Float32Array;
  const tone = async () => { const x = Float32Array.from({ length: 48000 * 6 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 261.6256 * i) / 48000)); return `asset:${(await importAudio(await (await encodeWav([x, x], 48000, 24)).arrayBuffer(), 'tone', 'audio/wav')).info.id}`; };
  const preset = (engine: string) => { const p = presets.PRESETS.find((x: { engine: string; params: Record<string, number> }) => x.engine === engine && !x.params.pitchEnv); return { type: 'synth', preset: p.id, name: p.id, params: { lfoPitch: 0, detune: 0, unison: 1, tune: 0, sustain: 100, ...(engine === 'analog' ? { mix: 0, osc1: 1, noise: 0, lfoMix: 0, morph: 0 } : {}) } }; };
  Object.assign(window, { T: { ...m, song, out, tone, preset, arrange, mix, engine: eng.engine, hz: (n: number) => 440 * 2 ** ((n - 69) / 12) } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('pitch bend reaches every kind of sound, and lets go again', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const sounds: Record<string, object> = {
      'oscillators of the old instruments': { instrument: 'epiano' }, 'bundled recordings': { instrument: 'piano' }, analog: { patch: T.preset('analog') }, fm: { patch: T.preset('fm') }, string: { patch: T.preset('string') }, modal: { patch: T.preset('modal') },
      sampler: { patch: { type: 'sampler', name: 's', sound: await T.tone(), params: { root: 60 } } },
    };
    const res: Record<string, number[]> = {};
    for (const [name, s] of Object.entries(sounds)) {
      // Up two semitones after half a second, down two after one, and back.
      const x = await T.out(T.song(s, [[128, 480, 1], [128, 960, 0], [128, 1440, 0.5]])), plain = await T.out(T.song(s, []));
      const cents = (y: Float32Array, a: number, by: number) => T.tuning(y, T.hz(60 + by), a, a + 0.4, 4).cents;
      res[name] = [cents(x, 0.55, 2) - cents(plain, 0.55, 0), cents(x, 1.05, -2) - cents(plain, 1.05, 0), cents(x, 1.55, 0) - cents(plain, 1.55, 0)];
    }
    return res;
  });
  for (const [name, cents] of Object.entries(r)) for (const c of cents) expect(Math.abs(c), `${name} ${cents}`).toBeLessThanOrEqual(6);
});

test('the range of a track says how far it bends', async ({ page }) => {
  const c = await inPage(page, async (T) => { const x = await T.out(T.song({ bend: 12, patch: T.preset('analog') }, [[128, 0, 1]])); return T.tuning(x, T.hz(72), 0.2, 0.8).cents; });
  expect(Math.abs(c)).toBeLessThanOrEqual(3);
});

test('a recording that is bent down is played to its end', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    // A third of a six second sound is two seconds, and an octave lower it takes four.
    const patch = { type: 'sampler', name: 's', sound: await T.tone(), params: { root: 60, end: 1 / 3 } };
    const x = await T.out(T.song({ bend: 12, patch }, [[128, 0, 0]], [[60, 0, 3840]])), y = await T.out(T.song({ patch }, [], [[60, 0, 3840]]));
    return { long: T.db(T.rms(x, 3.4, 3.7)), early: T.db(T.rms(x, 0.5, 0.8)), plain: T.db(T.rms(y, 2.2, 3)) };
  });
  expect(Math.abs(r.long - r.early)).toBeLessThan(1);
  expect(r.plain).toBeLessThan(-100);
});

test('the wheel and pressure add vibrato, and expression turns the level down', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const s = { patch: T.preset('analog') }, wobble = (x: Float32Array) => { const c: number[] = []; for (let t = 0.3; t < 1.5; t += 0.02) c.push(T.tuning(x, T.hz(60), t, t + 0.06, 6).cents); return Math.max(...c) - Math.min(...c); };
    const plain = await T.out(T.song(s, [])), half = await T.out(T.song(s, [[11, 0, 0.5]])), none = await T.out(T.song(s, [[11, 480, 0]]));
    return { plain: wobble(plain), wheel: wobble(await T.out(T.song(s, [[1, 0, 1]]))), pressure: wobble(await T.out(T.song(s, [[129, 0, 1]]))), half: T.db(T.rms(half, 0.5, 1.5) / T.rms(plain, 0.5, 1.5)), none: T.db(T.rms(none, 0.6, 1.5)), before: T.db(T.rms(none, 0.1, 0.45) / T.rms(plain, 0.1, 0.45)) };
  });
  expect(r.plain).toBeLessThan(8);
  expect(r.wheel).toBeGreaterThan(50);
  expect(r.pressure).toBeGreaterThan(50);
  expect(r.half).toBeCloseTo(-12, 0);
  expect(r.none).toBeLessThan(-90);
  expect(Math.abs(r.before)).toBeLessThan(0.1);
});

test('the pedal holds notes in an export', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const s = { instrument: 'organ' }, list = [[60, 0, 240]], pedal = await T.out(T.song(s, [[64, 120, 1], [64, 1440, 0]], list)), plain = await T.out(T.song(s, [], list));
    return { held: T.db(T.rms(pedal, 1, 1.4)), early: T.db(T.rms(pedal, 0.1, 0.24)), after: T.db(T.rms(pedal, 1.7, 2)), plain: T.db(T.rms(plain, 1, 1.4)) };
  });
  expect(Math.abs(r.held - r.early)).toBeLessThan(1.5);
  expect(r.after).toBeLessThan(-80);
  expect(r.plain).toBeLessThan(-80);
});

test('a part of a song is exported with its wheels where they stand there', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const p = T.song({ patch: T.preset('analog') }, [[128, 0, 1]], [[60, 960, 1900]]), x = await T.out(p, { range: { start: 960, end: 1920 } });
    return T.tuning(x, T.hz(62), 0.1, 0.5).cents;
  });
  expect(Math.abs(r)).toBeLessThanOrEqual(3);
});

test('live playback follows the lines after a jump, round a loop and after an edit, and a held key follows the wheel', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { engine, arrange, mix } = T, patch = T.preset('analog');
    const p = T.song({ patch }, [[128, 0, 1], [128, 960, 0.5]], [[60, 0, 940], [60, 960, 940]]), arr = arrange.renderArrangement(p);
    const ctx: AudioContext = engine.ensure();
    const grab = () => { const a = engine.analyser as AnalyserNode; a.fftSize = 16384; const x = new Float32Array(a.fftSize); a.getFloatTimeDomainData(x); return x; };
    const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
    const hears = () => { const x = grab(), s = x.length / ctx.sampleRate, k = ctx.sampleRate / 48000, level = (n: number) => T.strength(x, T.hz(n) / k, 0, s * k); return level(62) > level(60) * 3 ? 'bent' : level(60) > level(62) * 3 ? 'plain' : 'unclear'; };
    const opts = { bpm: 60, desk: mix.deskOf(p), humanize: false, metronome: false, countIn: false, loop: { start: 0, end: 1920 }, mix: mix.mixLevels(p) }, heard: string[] = [];
    // The app stops the engine once while it opens.
    for (let i = 0; i < 50 && !engine.playing; i++) { await engine.start(arr, opts, 0); await wait(100); }
    const until = async (tick: number) => { for (let i = 0; i < 1000 && !(engine.tick >= tick && engine.tick < tick + 300); i++) await wait(10); };
    await until(500); heard.push(hears());
    await until(1500); heard.push(hears());
    await until(500); heard.push(hears());
    engine.seek(1100); await wait(500); heard.push(hears());
    engine.seek(100); await wait(500); heard.push(hears());
    const still = { ...p, sections: p.sections.map(({ controls: _c, ...s }: Record<string, unknown>) => s) };
    engine.update({}, arrange.renderArrangement(still)); await wait(420); heard.push(hears());
    engine.stop();
    await wait(600);
    const off = engine.hold('piano', 60, 0.8, 'preview', patch, 2);
    await wait(500); heard.push(hears());
    engine.wheel(128, 1, 2); await wait(500); heard.push(hears());
    engine.wheel(128, 0.5, 2); await wait(500); heard.push(hears());
    off();
    return heard;
  });
  expect(r).toEqual(['bent', 'plain', 'bent', 'plain', 'bent', 'plain', 'plain', 'bent', 'plain']);
});
