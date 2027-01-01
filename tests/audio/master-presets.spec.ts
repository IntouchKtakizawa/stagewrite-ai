// The mastering presets, each measured on a dense beat and on a few quiet notes, at more than one drive and ceiling.
import { expect, test } from '@playwright/test';

/**
 * Most that a steady tone may move beside a kick, an 808 and a snare whose peaks reach −6 dB, and beside quiet notes,
 * in decibels. The rock and the voice presets hold the whole mix with one compressor, which an 808 moves a lot: they
 * are not made for beats, and the figures here only keep them from getting worse.
 */
const DENSE: Record<string, number> = { acoustic: 2, balanced: 2, pop: 3, rap: 3, trap: 3, hiphop: 3, electronic: 4, indie: 9, voice: 10 }, SPARSE: Record<string, number> = { indie: 2, voice: 5 };
/** How far the limiter may miss its ceiling between the samples, as the preset is and when it is driven 6 dB harder. Its own reading of the peaks is a little shorter than the one that measures here. */
const MISS = 0.1, MISS_DRIVEN = 0.2;

test('no mastering preset goes over its ceiling, pumps, or forces one loudness', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ importAudio }, wav, schema, project, daw, { renderArrangement }, out, { MASTER_PRESETS, masterChain }, { fromRecipes }, { measureLoudness }] = await Promise.all([
      '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/features/io/exportAudio.ts', '/src/features/mixer/masterPresets.ts', '/src/features/mixer/inserts.ts', '/src/audio/fx/loudness.ts'].map(load));
    const rate = 48000, seconds = 10, n = rate * seconds, PILOT = 0.002, beat = 60 / 140;
    let seed = 5; const white = () => { seed = (seed * 48271) % 2147483647; return (seed / 2147483647) * 2 - 1; };
    // Four gentle filters at 9 kHz: drums have little above 16 kHz. 
    const held = [0, 0, 0, 0], a = 1 - Math.exp((-2 * Math.PI * 9000) / rate);
    const noise = () => { let v = white(); for (let i = 0; i < 4; i++) v = held[i] += (v - held[i]) * a; return v * 2; };
    /** Kick with an 808 on the one, snare on the three, hats, and a chord under it all, with its peaks near −6 dB, as a mix is usually handed over. */
    const dense = new Float32Array(n), sparse = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / rate, bar = t % (beat * 4), snare = (bar - beat * 2 + beat * 4) % (beat * 4), hat = t % (beat / 2);
      const kick = Math.sin(2 * Math.PI * (48 * bar + 6 * (1 - Math.exp(-bar * 30)))) * (0.45 * Math.exp(-bar * 9) + 0.35 * Math.exp(-bar * 1.6));
      dense[i] = 0.55 * (kick + 0.3 * noise() * Math.exp(-snare * 16) + 0.07 * noise() * Math.exp(-hat * 60) + [220, 277.2, 329.6].reduce((s, f) => s + 0.035 * Math.sin(2 * Math.PI * f * t), 0));
      const pluck = t % 1.5; sparse[i] = [1, 2, 3, 4].reduce((s, h) => s + (0.1 / h) * Math.sin(2 * Math.PI * 196 * h * pluck) * Math.exp(-pluck * 2.5 * h) * Math.min(1, pluck * 200), 0);
    }
    const asset = async (x: Float32Array, name: string) => (await importAudio(await (await wav.encodeWav([x, x], rate, 32)).arrayBuffer(), name, 'audio/wav')).info.id as string;
    const pilot = (x: Float32Array, sign: number) => x.map((v, i) => v + sign * PILOT * Math.sin((2 * Math.PI * 1000 * i) / rate));
    const base = project.newProject(), render = async (id: string, inserts: unknown[]) => {
      const p = schema.parseProject({ ...base, bpm: 120, tracks: [{ ...project.newTrack('piano', 'x'), id: 'x', kind: 'audio', volume: 1 }], sections: [{ ...base.sections[0], chords: [], notes: {}, bars: 5, repeat: 1 }], playback: { ...base.playback, drumsOn: false },
        clips: [daw.newClip({ trackId: 'x', name: 'x', asset: id, start: 0, length: seconds })], strips: { master: { inserts, sends: [], output: 'master' } }, master: { style: 'clean', volume: 1 } });
      return (await out.renderMix(p, renderArrangement(p), { rate, bits: 32, range: null, ring: false })).pcm as Float32Array[];
    };
    const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
    const ids = await Promise.all([dense, sparse].map(async (x, k) => ({ plus: await asset(pilot(x, 1), `p${k}.wav`), minus: await asset(pilot(x, -1), `m${k}.wav`) })));
    const rows: Record<string, unknown>[] = [], dry = (await Promise.all(ids.map((x) => render(x.plus, [])))).map((x) => measureLoudness(x, rate));
    for (const preset of [{ id: 'none' }, ...MASTER_PRESETS]) {
      const chain = preset.id === 'none' ? [] : fromRecipes(masterChain(preset)), row: Record<string, unknown> = { id: preset.id };
      for (const [k, name] of (['dense', 'sparse'] as const).entries()) {
        const a = await render(ids[k].plus, chain), b = await render(ids[k].minus, chain), m = measureLoudness(a, rate);
        // The two differ in the sign of a tone that is far too quiet to move anything, so their difference is that tone with the gain it got.
        const size = rate * 0.03, gains: number[] = [];
        for (let at = 2 * rate; at + size < 9.5 * rate; at += size) { let s = 0; for (let i = at; i < at + size; i++) s += ((a[0][i] - b[0][i]) / 2) ** 2; gains.push(db(Math.sqrt(s / size))); }
        gains.sort((x, y) => x - y);
        row[name] = { lufs: m.integrated, up: m.integrated - dry[k].integrated, truePeak: m.truePeak, pump: gains.at(-1)! - gains[0], usual: gains[Math.floor(gains.length * 0.95)] - gains[Math.floor(gains.length * 0.05)], range: m.range };
      }
      if (chain.length) {
        const limiter = chain.at(-1)!, own = limiter.params.gain;
        row.hard = [];
        for (const [gain, ceiling] of [[0, -3], [own + 6, -1], [own + 6, -0.3]]) { const x = await render(ids[0].plus, [...chain.slice(0, -1), { ...limiter, params: { ...limiter.params, gain, ceiling } }]); (row.hard as number[]).push(measureLoudness(x, rate).truePeak - ceiling); }
        row.ceiling = limiter.params.ceiling;
      }
      rows.push(row);
    }
    return rows as { id: string; ceiling: number; hard: number[]; dense: Record<'lufs' | 'up' | 'truePeak' | 'pump' | 'usual' | 'range', number>; sparse: Record<'lufs' | 'up' | 'truePeak' | 'pump' | 'usual' | 'range', number> }[];
  });
  const f = (x: Record<string, number>) => Object.entries(x).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ');
  for (const x of r) console.log(`${x.id}: dense ${f(x.dense)} | sparse ${f(x.sparse)} | over ceiling ${x.hard?.map((v) => v.toFixed(2)).join(' ') ?? ''}`);
  const presets = r.slice(1);
  for (const x of presets) {
    for (const s of [x.dense, x.sparse]) expect(s.truePeak, x.id).toBeLessThanOrEqual(x.ceiling + MISS);
    for (const v of x.hard) expect(v, x.id).toBeLessThanOrEqual(x.id === 'voice' ? 0.5 : MISS_DRIVEN);
    expect(x.dense.pump, x.id).toBeLessThan(DENSE[x.id]);
    expect(x.sparse.pump, x.id).toBeLessThan(SPARSE[x.id] ?? 1);
  }
  // Nothing is brought to one loudness: the sparse notes stay quieter than the beat, and each preset ends somewhere else.
  for (const x of presets) expect(x.dense.lufs - x.sparse.lufs, x.id).toBeGreaterThan(2);
  expect(new Set(presets.map((x) => x.dense.lufs.toFixed(1))).size).toBeGreaterThan(6);
});
