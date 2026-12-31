// The starter library as it sounds: every loop is measured, at two tempos and in two keys.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.route('**/bare.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' })); await page.goto('/bare.html'); });
interface Row { id: string; bars: number; seconds: number; bpm: number; peak: number; rms: number; seam: number; step: number; loop: boolean }

const measure = (page: Page, bpm: number, key: { tonic: number; mode: string }, ts = { num: 4, den: 4 }) => page.evaluate(async ({ bpm, key, ts }) => {
  const load = (p: string) => import(/* @vite-ignore */ p), [{ STARTER, isShot }, { renderStarter }] = await Promise.all([load('/src/audio/loops/starter.ts'), load('/src/audio/loops/render.ts')]);
  const rows: Row[] = [];
  for (const l of STARTER) {
    const b: AudioBuffer = await renderStarter(l, bpm, key, ts);
    let peak = 0, sum = 0, step = 0, seam = 0;
    for (let c = 0; c < b.numberOfChannels; c++) { const x = b.getChannelData(c); for (let i = 0; i < x.length; i++) { peak = Math.max(peak, Math.abs(x[i])); sum += x[i] * x[i]; if (i) step = Math.max(step, Math.abs(x[i] - x[i - 1])); } seam = Math.max(seam, Math.abs(x[0] - x[x.length - 1])); }
    rows.push({ id: l.id, bars: l.bars ?? 0, seconds: b.duration, bpm, peak: 20 * Math.log10(peak), rms: 10 * Math.log10(sum / b.length / b.numberOfChannels), seam, step, loop: !isShot(l) });
  }
  return rows;
}, { bpm, key, ts });

test('every one sounds, without clipping, exactly as long as its bars and without a seam', async ({ page }) => {
  test.setTimeout(300_000);
  const rows = [...await measure(page, 120, { tonic: 0, mode: 'major' }), ...await measure(page, 87, { tonic: 8, mode: 'minor' })];
  console.log(rows.map((r) => `${r.id}@${r.bpm} ${r.seconds.toFixed(2)}s peak ${r.peak.toFixed(1)} rms ${r.rms.toFixed(1)} seam ${r.seam.toFixed(3)}/${r.step.toFixed(3)}`).join('\n'));
  for (const r of rows) {
    expect(r.peak, r.id).toBeLessThanOrEqual(-0.9);
    expect(r.peak, r.id).toBeGreaterThan(-30);
    if (!r.loop) { expect(r.seconds, r.id).toBeGreaterThan(0.02); expect(r.seconds, r.id).toBeLessThan(12); continue; }
    expect(Math.abs(r.seconds - (r.bars * 4 * 60) / r.bpm), r.id).toBeLessThan(1 / 48000 + 1e-9);
    // Going round jumps no further than the sound itself does from one sample to the next.
    expect(r.seam, r.id).toBeLessThanOrEqual(Math.max(0.01, r.step * 1.05));
  }
});

test('the key and the metre of the song are heard', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p), [{ starterOf }, { renderStarter }] = await Promise.all([load('/src/audio/loops/starter.ts'), load('/src/audio/loops/render.ts')]);
    // The long 808 begins with the tonic: strength of its pitch against that of the tonic of the other key.
    const strength = (x: Float32Array, hz: number) => { let a = 0, b = 0; for (let i = 4800; i < 24000; i++) { a += x[i] * Math.cos((2 * Math.PI * hz * i) / 48000); b += x[i] * Math.sin((2 * Math.PI * hz * i) / 48000); } return Math.hypot(a, b); };
    const hz = (n: number) => 440 * 2 ** ((n - 69) / 12), l = starterOf('loop:b-trap'), four = { num: 4, den: 4 };
    const a = (await renderStarter(l, 100, { tonic: 9, mode: 'minor' }, four)).getChannelData(0), g = (await renderStarter(l, 100, { tonic: 7, mode: 'minor' }, four)).getChannelData(0);
    return { inA: strength(a, hz(33)) / strength(a, hz(31)), inG: strength(g, hz(31)) / strength(g, hz(33)), waltz: (await renderStarter(starterOf('loop:d-pop'), 120, { tonic: 0, mode: 'major' }, { num: 3, den: 4 })).duration };
  });
  console.log(JSON.stringify(r));
  expect(r.inA).toBeGreaterThan(3);
  expect(r.inG).toBeGreaterThan(3);
  expect(r.waltz).toBeCloseTo(3, 4);
});
