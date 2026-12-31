// The first beat of an export is as loud as the same beat later on.
import { expect, test } from '@playwright/test';

test('a drum on the first beat of an export is as loud as on a later one', async ({ page }) => {
  await page.goto('/');
  const peaks = await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { emptyProject, addTrack, newTrack } = await load('/src/state/project.ts'), { renderArrangement } = await load('/src/audio/arrange.ts'), { mixLevels } = await load('/src/audio/mix.ts');
    const { renderPcm } = await load('/src/audio/renderAudio.ts'), { KITS, kitPatch } = await load('/src/audio/instruments/kits.ts');
    const p0 = emptyProject(), t = { ...newTrack('piano', 'Kit'), id: 'kit', kind: 'drum', patch: kitPatch(KITS[0]) };
    const hit = (start: number, i: number) => ({ id: `n${i}`, pitch: 36, start, dur: 240, vel: 110 });
    const p = { ...addTrack(p0, t), bpm: 120, sections: p0.sections.map((s: object, i: number) => (i ? s : { ...s, notes: { kit: [0, 1920, 3840].map(hit) } })) };
    const y = (await renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mixLevels(p), sampleRate: 48000, bits: 24, project: p }))[0] as Float32Array;
    return [0, 2, 4].map((s) => { let m = 0, first = -1; for (let i = s * 48000; i < (s + 0.4) * 48000; i++) { const a = Math.abs(y[i]); if (first < 0 && a > 0.01) first = i / 48000 - s; m = Math.max(m, a); } return { db: 20 * Math.log10(m), first }; });
  });
  console.log(JSON.stringify(peaks));
  expect(peaks[0].db).toBeGreaterThan(-20);
  for (const x of peaks) { expect(Math.abs(x.db - peaks[1].db)).toBeLessThan(0.3); expect(Math.abs(x.first - peaks[1].first)).toBeLessThan(0.0005); }
});

test('a stretched or tuned sound keeps a hit at its very beginning', async ({ page }) => {
  await page.goto('/');
  const out = await page.evaluate(async () => {
    const path = '/src/audio/clips/stretch.ts', { stretchBuffer } = await import(/* @vite-ignore */ path);
    const rate = 48000, b = new AudioBuffer({ numberOfChannels: 1, length: rate * 2, sampleRate: rate }), x = b.getChannelData(0);
    // The same hit at the start and in the middle.
    for (const at of [0, 1]) for (let i = 0; i < rate * 0.2; i++) x[at * rate + i] = 0.8 * Math.sin(2 * Math.PI * 180 * (i / rate)) * Math.exp(-i / (rate * 0.05));
    const top = (y: Float32Array, from: number) => { let m = 0; for (let i = Math.round(from * rate); i < (from + 0.15) * rate; i++) m = Math.max(m, Math.abs(y[i])); return m; };
    const res: Record<string, number[]> = {};
    for (const [k, by, semi] of [['slow', 1.2, 0], ['fast', 0.8, 0], ['up', 1, 4]] as const) {
      const y = await stretchBuffer(b, [{ from: 0, to: 2, at: 0, end: 2 * by }], semi) as AudioBuffer;
      res[k] = [top(y.getChannelData(0), 0), top(y.getChannelData(0), by), y.duration];
    }
    return res;
  });
  console.log(JSON.stringify(out));
  for (const [first, second] of Object.values(out)) expect(first / second).toBeGreaterThan(0.75);
  expect(out.slow[2]).toBeCloseTo(2.4, 3);
});
