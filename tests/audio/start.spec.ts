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
