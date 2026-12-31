// Steps of drum patterns, measured on the exported song.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [m, { importAudio }, { encodeWav }, daw, arrange, render, mix, project, patterns, slices] = await Promise.all([
    load('/tests/audio/measure.ts'), load('/src/audio/clips/buffers.ts'), load('/src/audio/wav.ts'), load('/src/state/daw.ts'), load('/src/audio/arrange.ts'), load('/src/audio/renderAudio.ts'), load('/src/audio/mix.ts'), load('/src/state/project.ts'), load('/src/state/patterns.ts'), load('/src/state/slices.ts')]);
  const keep = async (name: string, x: Float32Array) => `asset:${(await importAudio(await (await encodeWav([x, x], 48000, 24)).arrayBuffer(), name, 'audio/wav')).info.id}`;
  const sound = (name: string, seconds: number, f: (t: number) => number) => keep(name, Float32Array.from({ length: Math.round(48000 * seconds) }, (_, i) => f(i / 48000)));
  /** One pattern on one track of pads, exported at 120 BPM. */
  const out = async (pads: object[], lanes: object[], more = {}, o = {}) => {
    const p = project.newProject(), t = { ...project.newTrack('piano', 'Pads'), id: 't', patch: { type: 'pads', name: 'p', pads: pads.map((x) => ({ ...daw.PAD_DEFAULTS, name: 'x', ...x })) } };
    const s = patterns.placePattern({ ...p, bpm: 120, band: [], tracks: [t], patterns: [{ id: 'p', name: 'x', steps: 16, swing: 0, humanize: 0, lanes, ...more }] }, 't', 'p', 0, 1, 'b');
    return await render.renderPcm(arrange.renderArrangement(s), { bpm: s.bpm, humanize: false, mix: mix.mixLevels(s), project: s, sampleRate: 48000, bits: 24, tail: 0, ...o }) as Float32Array[];
  };
  /** Seconds at which the sound rises out of silence. */
  const onsets = (x: Float32Array, over = 0.02, gap = 0.012) => { const at: number[] = []; let last = -Infinity; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > over) { if (i / 48000 - last > gap) at.push(i / 48000); last = i / 48000; } return at; };
  Object.assign(window, { T: { ...m, sound, keep, out, onsets, slices } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('a step is heard at its own time, pitch, pan and as a roll', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const tone = await T.sound('tone', 0.3, (t: number) => 0.5 * Math.sin(2 * Math.PI * 440 * t)), tick = await T.sound('tick', 0.003, () => 0.5);
    const at = (n: number, x = {}) => ({ at: n, vel: 127, prob: 1, ...x });
    const [plain] = await T.out([{ note: 36, sound: tone }], [{ note: 36, steps: [at(4)] }]), [high] = await T.out([{ note: 36, sound: tone }], [{ note: 36, steps: [at(4, { pitch: 7 })] }]);
    const [l, rr] = await T.out([{ note: 36, sound: tone }], [{ note: 36, steps: [at(4, { pan: -1 })] }]);
    const [late] = await T.out([{ note: 36, sound: tick }], [{ note: 36, steps: [at(4), at(8, { shift: 24 }), at(12, { shift: -24 })] }]);
    const [roll] = await T.out([{ note: 36, sound: tick }], [{ note: 36, steps: [at(4, { roll: 4, ramp: 1 })] }]);
    const [three] = await T.out([{ note: 36, sound: tick }], [{ note: 36, steps: [at(3), at(4), at(5), at(6)] }], { steps: 12, grid: 160 });
    const peak = (x: Float32Array, a: number) => Math.max(...x.slice(Math.round(a * 48000), Math.round((a + 0.01) * 48000)).map(Math.abs));
    const rolled = T.onsets(roll);
    return { plain: T.tuning(plain, 440, 0.52, 0.75).cents, high: T.tuning(high, 440 * 2 ** (7 / 12), 0.52, 0.68).cents, left: T.rms(l, 0.52, 0.75), right: T.rms(rr, 0.52, 0.75), late: T.onsets(late), rolled, levels: rolled.map((a: number) => peak(roll, a) / peak(roll, rolled[3])), three: T.onsets(three) };
  });
  expect(Math.abs(r.plain)).toBeLessThan(2);
  expect(Math.abs(r.high)).toBeLessThan(2);
  expect(r.left).toBeGreaterThan(0.1);
  expect(r.right).toBeLessThan(r.left * 0.01);
  const near = (got: number[], want: number[]) => { expect(got).toHaveLength(want.length); got.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThan(0.001)); };
  near(r.late, [0.5, 1.025, 1.475]);
  near(r.rolled, [0.5, 0.53125, 0.5625, 0.59375]);
  [0.25, 0.5, 0.75, 1].forEach((v, i) => expect(r.levels[i]).toBeCloseTo(v, 1));
  near(r.three, [0.5, 4 / 6, 5 / 6, 1]);
});

test('a loop that was cut into pads sounds as it did before', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    // Hits beside the grid of sixteenths, in a loop of two seconds after a silence that keeps clear of the start of the export.
    const at = [0, 0.262, 0.5, 0.731, 1, 1.24, 1.5, 1.777], len = 2 * 48000, x = new Float32Array(len);
    at.forEach((s, k) => { for (let i = 0; i < 48000 * 0.12; i++) { const j = Math.round(s * 48000) + i; if (j < len) x[j] = 0.4 * Math.exp(-i / 1500) * Math.sin((2 * Math.PI * (200 + 90 * k) * i) / 48000); } });
    const ref = await T.keep('loop', x), cut = at.map((s, i) => ({ start: s / 2, end: (at[i + 1] ?? 2) / 2 }));
    const { patch } = T.slices.padsFromSlices(ref, 'Loop', cut), [p] = T.slices.chopPatterns('Loop', patch.pads, 2, 120, { num: 4, den: 4 });
    const [y] = await T.out(patch.pads, p.lanes, { steps: p.steps }), [whole] = await T.out([{ note: 36, sound: ref }], [{ note: 36, steps: [{ at: 0, vel: 127, prob: 1 }] }]);
    // A tick is a thousandth of a second here, so the waves do not cancel, but the loudness of every moment is the same.
    let off = 0, all = 0;
    for (let t = 0.5; t < 1.98; t += 0.04) { const a = T.rms(y, t, t + 0.04), b = T.rms(whole, t, t + 0.04); off = Math.max(off, Math.abs(a - b)); all = Math.max(all, b); }
    return { off: off / all, all, got: T.onsets(y, 0.02, 0.05).filter((t: number) => t > 0.4), want: T.onsets(whole, 0.02, 0.05).filter((t: number) => t > 0.4) };
  });
  expect(r.all).toBeGreaterThan(0.05);
  expect(r.got).toHaveLength(r.want.length);
  r.got.forEach((t, i) => expect(Math.abs(t - r.want[i])).toBeLessThan(0.0015));
  expect(r.off).toBeLessThan(0.1);
});
