// The pan of chords, bass and drums, measured: in a file, while the song plays, in stems, and in a bounce and a freeze.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [project, { renderArrangement }, { renderPcm }, mix, registry, m, { bounceChannel }, { renderFreeze }, { engine }, frozen, stems, { freeze }, buffers] = await Promise.all([
    '/src/state/project.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/fx/registry.ts', '/src/state/mixer.ts', '/src/features/mixer/bounce.ts', '/src/features/mixer/freeze.ts', '/src/audio/engine.ts', '/src/audio/frozen.ts', '/src/audio/stems.ts', '/src/state/freeze.ts', '/src/audio/clips/buffers.ts'].map(load));
  const rate = 48000;
  /** Only `part` of the band, playing two bars the same way each time. */
  const p = project.newProject(), song = (part: string) => {
    return { ...p, bpm: 120, tracks: [], playback: { ...p.playback, humanize: false, mute: { chords: part !== 'chords', bass: part !== 'bass', drums: part !== 'drums' } }, master: { style: 'clean', volume: 1 } };
  };
  const render = async (p: never, o = {}) => (await renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mix.mixLevels(p), sampleRate: rate, bits: 24, project: p, ...o })) as Float32Array[];
  const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
  /** Level of each side in decibels. */
  const sides = (pcm: Float32Array[]) => pcm.map((ch) => { let s = 0; for (let i = 0; i < rate * 4; i++) s += ch[i] * ch[i]; return db(Math.sqrt(s / (rate * 4))); });
  const apart = (a: Float32Array[], b: Float32Array[]) => { let d = 0, peak = 0; for (const c of [0, 1]) for (let i = 0; i < Math.min(a[c].length, b[c].length, rate * 4); i++) { d = Math.max(d, Math.abs(a[c][i] - b[c][i])); peak = Math.max(peak, Math.abs(a[c][i])); } return db(d / peak); };
  /** Highest level of each side on the channel's own meter while the song plays, frozen channels from their recording. */
  const live = async (p: { bpm: number; automation: unknown[] }, id: string) => {
    const q = p as never;
    await engine.start(frozen.liveArrangement(q), { bpm: 120, humanize: false, metronome: false, countIn: false, loop: null, mix: frozen.liveMix(q), desk: frozen.liveDesk(q) }, 0);
    let left = 0, right = 0;
    for (const until = performance.now() + 2500; performance.now() < until;) { const l = engine.levels(id); left = Math.max(left, l.left); right = Math.max(right, l.right); await new Promise((ok) => { setTimeout(ok, 8); }); }
    engine.stop();
    return [db(left), db(right)];
  };
  Object.assign(window, { T: { song, render, sides, apart, live, m, mix, stems, freeze, buffers, renderFreeze, bounceChannel, project, arrange: renderArrangement, fx: registry.newInsert } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('pan moves chords, bass and drums in the file and while they play', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const out: Record<string, { mid: number[]; left: number[]; right: number[]; live: number[] }> = {};
    for (const part of ['chords', 'bass', 'drums']) {
      const p = T.song(part), to = (v: number) => T.m.setChannelPan(p, part, v);
      out[part] = { mid: T.sides(await T.render(p)), left: T.sides(await T.render(to(-1))), right: T.sides(await T.render(to(0.5))), live: await T.live(to(-1), part) };
    }
    return out;
  });
  console.log(JSON.stringify(r));
  for (const [part, x] of Object.entries(r)) {
    expect(Math.abs(x.mid[0] - x.mid[1]), `${part} is in the middle`).toBeLessThan(3);
    expect(x.left[0] - x.left[1], `${part} is all on the left in the file`).toBeGreaterThan(60);
    // Hits that are wide by themselves lean less than the 7.7 dB of a mono voice.
    expect(x.right[1] - x.right[0], `${part} leans to the right`).toBeGreaterThan(3);
    expect(x.live[0], `${part} is heard while it plays`).toBeGreaterThan(-50);
    expect(x.live[0] - x.live[1], `${part} is all on the left while it plays`).toBeGreaterThan(40);
  }
});

test('a panned part of the band sounds the same with effects, as a stem, bounced and frozen', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m } = T, plain = m.setChannelPan(T.song('bass'), 'bass', -0.6), effects = m.addInserts(plain, 'bass', [T.fx('gain', { gain: 0 })]), whole = await T.render(plain);
    const stem = T.stems.stemsOf(plain, T.arrange(plain), 'tracks').find((s: { id: string }) => s.id === 'bass');
    const bounce = async (p: never) => T.apart(await T.render(p), await T.render(m.placeBounce(p, 'bass', await T.bounceChannel(p, 'bass', { sampleRate: 48000 }))));
    const cold = T.freeze(plain, 'bass', await T.renderFreeze(plain, 'bass', { sampleRate: 48000 }));
    return {
      back: T.apart(await T.render(T.song('bass')), await T.render(m.setChannelPan(plain, 'bass', 0))), clean: 'pan' in m.setChannelPan(plain, 'bass', 0).playback,
      effects: T.sides(await T.render(effects)), stem: T.apart(whole, await T.render(stem.project, { mix: stem.mix })),
      bounced: await bounce(plain), bouncedEffects: await bounce(effects), warm: await T.live(plain, 'bass'), cold: await T.live(cold, 'bass'),
    };
  });
  console.log(JSON.stringify(r));
  expect(r.back).toBeLessThan(-120); expect(r.clean).toBe(false);
  for (const k of ['stem', 'bounced', 'bouncedEffects'] as const) expect(r[k], k).toBeLessThan(-60);
  expect(r.warm[0] - r.warm[1]).toBeGreaterThan(5);
  expect(Math.abs((r.warm[0] - r.warm[1]) - (r.cold[0] - r.cold[1])), 'a frozen part stays where it was').toBeLessThan(0.5);
  expect(Math.abs(r.warm[0] - r.cold[0]), 'and as loud').toBeLessThan(1);
});
