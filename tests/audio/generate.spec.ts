// Songs of the generator as sound: nothing silent, nothing broken, room above the loudest moment, and no part
// that buries the others. Every style is rendered at its beginning, before its strongest passage and in it.
import { expect, test } from '@playwright/test';

const STYLES = ['rap', 'trap', 'drill', 'freestyle', 'boombap', 'hiphop', 'lofi', 'edm', 'house', 'techno', 'electropop', 'synthwave', 'rnb', 'experimental', 'melodicrap', 'neosoul', 'altrnb', 'indie', 'pop', 'cinematic'];
const SEED = Number(process.env.GEN_SEED ?? 7), MOOD = process.env.GEN_MOOD;

// A dozen renders for each style. On a busy computer they need more than the usual two minutes.
test.describe.configure({ timeout: 300_000 });

for (const style of STYLES) test(`${style} sounds`, async ({ page }) => {
  await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300);
  const r = await page.evaluate(async ([style, seed, mood]) => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ generateSong, defaultsFor }, { renderArrangement }, { renderPcm }, mix, { stemsOf }, { measureLoudness }, { performed }] = await Promise.all(['/src/music/generate/index.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/stems.ts', '/src/audio/fx/loudness.ts', '/src/audio/performance/index.ts'].map(load));
    const p = generateSong(defaultsFor(style, mood), seed), arr = performed(renderArrangement(p)), bar = 1920, rate = 48000;
    const render = (range: { start: number; end: number }, stem?: { project: unknown; mix: unknown }) => renderPcm(arr, { bpm: p.bpm, humanize: false, mix: stem?.mix ?? mix.mixLevels(p), sampleRate: rate, bits: 24, project: stem?.project ?? p, range }) as Promise<Float32Array[]>;
    const look = (pcm: Float32Array[]) => { let broken = 0, top = 0; for (const c of pcm) for (const v of c) { if (!Number.isFinite(v)) broken++; top = Math.max(top, Math.abs(v)); } const l = measureLoudness(pcm, rate); return { broken, top, lufs: +l.integrated.toFixed(1), peak: +l.truePeak.toFixed(1) }; };
    const kinds: string[] = p.sections.map((s: { id: string }) => p.recipe.sections[s.id]), peak = kinds.findLastIndex((k) => k === 'hook' || k === 'drop'), at = (i: number) => p.markers[i].tick as number;
    const strong = { start: at(peak), end: at(peak) + 4 * bar }, whole = { start: 0, end: 4 * bar }, before = { start: Math.max(0, at(peak) - 2 * bar), end: at(peak) };
    const mixes = { beginning: look(await render(whole)), before: look(await render(before)), strong: look(await render(strong)) };
    // The same passage without the limiter says how hard the limiter has to work.
    const open = { ...p, strips: { ...p.strips, master: { ...p.strips.master, inserts: p.strips.master.inserts.filter((x: { type: string }) => x.type !== 'limiter') } } }, free = look(await render(strong, { project: open, mix: mix.mixLevels(open) }));
    const stems: { id: string; lufs: number; broken: number; here: boolean }[] = [];
    for (const s of stemsOf(p, arr, 'tracks')) {
      // A part that rests in the strongest passage is heard where it plays.
      const own = arr.notes.filter((n: { channel: string }) => n.channel === s.id), here = own.some((n: { tick: number }) => n.tick >= strong.start && n.tick < strong.end), from = Math.floor((own[0]?.tick ?? 0) / bar) * bar;
      const { lufs, broken } = look(await render(here ? strong : { start: from, end: Math.min(arr.total, from + 4 * bar) }, s));
      stems.push({ id: s.id.slice(4), lufs, broken, here });
    }
    return { free: free.peak, build: kinds[peak - 1] === 'build', mixes, stems, tracks: p.tracks.length };
  }, [style, SEED, MOOD] as const);
  const { strong } = r.mixes;
  console.log(`${style}: free ${r.free}, ${Object.entries(r.mixes).map(([k, m]) => `${k} ${m.lufs} LUFS ${m.peak} dBTP`).join(', ')} | ${r.stems.map((s) => `${s.id} ${s.lufs}${s.here ? '' : '*'}`).join(', ')}`);
  for (const [name, m] of Object.entries(r.mixes)) {
    expect.soft(m.broken, name).toBe(0);
    expect.soft(m.top, name).toBeGreaterThan(0.01);
    expect.soft(m.peak, name).toBeLessThan(0);
  }
  // The limiter catches strokes that stick out. It does not hold the whole mix down.
  expect.soft(r.free, 'peak without the limiter').toBeLessThan(1);
  // A drop is louder than the build that leads to it.
  if (r.build) expect.soft(strong.lufs, 'the drop').toBeGreaterThan(r.mixes.before.lufs);
  // Loud enough to work with, and with room left for mastering.
  expect.soft(strong.lufs).toBeGreaterThan(-24); expect.soft(strong.lufs).toBeLessThan(-10);
  expect.soft(r.stems).toHaveLength(r.tracks);
  const here = r.stems.filter((s) => s.here), power = (x: number) => 10 ** (x / 10), sum = here.reduce((n, s) => n + power(s.lufs), 0);
  for (const s of r.stems) {
    expect.soft(s.broken, s.id).toBe(0);
    expect.soft(s.lufs, `${s.id} can be heard`).toBeGreaterThan(strong.lufs - (s.id === 'texture' || s.id === 'transitions' ? 36 : 24));
    if (s.here) expect.soft(power(s.lufs) / sum, `${s.id} leaves room`).toBeLessThan(0.8);
  }
});
