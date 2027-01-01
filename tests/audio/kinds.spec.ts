// The presets that filled the thin kinds of instrument do what their names say. Level, tuning and cleanness of every preset are in presets.spec.ts.
import { expect, test } from '@playwright/test';

test('808 basses, drums and effects have the length and the movement they are named after', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p), [m, { detectPitch }] = await Promise.all([load('/tests/audio/measure.ts'), load('/src/audio/tuner.ts')]);
    const play = async (preset: string, pitch: number, seconds: number) => (await m.play({ type: 'synth', preset, name: preset, params: {} }, [{ pitch, time: 0, dur: seconds, vel: 0.8 }], seconds + 0.1))[0] as Float32Array;
    const fall = async (preset: string, pitch: number) => { const x = await play(preset, pitch, 1.6); return m.db(m.rms(x, 0.15, 0.3)) - m.db(m.rms(x, 1.2, 1.4)); };
    const semitones = (x: Float32Array, at: number, from: number) => { const p = detectPitch(x.subarray(at * 48000, at * 48000 + 16384), 48000); return p ? 69 + 12 * Math.log2(p.freq / 440) - from : NaN; };
    /** Share of the energy above a frequency, by a first difference: it weighs high sounds more. */
    const bright = (x: Float32Array, a: number, b: number) => { let d = 0, e = 0; for (let i = Math.round(a * 48000); i < b * 48000; i++) { d += (x[i] - x[i - 1]) ** 2; e += x[i] ** 2; } return Math.sqrt(d / e); };
    const drop = await play('fx-drop', 43, 2.5), sweep = await play('fx-sweep', 60, 1.6), faller = await play('fx-faller', 60, 4), radio = await play('fx-static', 60, 1);
    const steps: number[] = []; for (let t = 0.05; t < 0.9; t += 0.005) steps.push(m.rms(radio, t, t + 0.005));
    const temple = await play('perc-temple', 67, 1);
    return {
      deep: await fall('bass-boom-deep', 31), short: await fall('bass-boom-short', 33), taiko: await fall('perc-taiko', 36), block: m.db(m.rms(temple, 0, 0.05)), temple: m.db(m.rms(temple, 0, 0.05)) - m.db(m.rms(temple, 0.3, 0.4)), impact: await fall('fx-impact', 36),
      dropFrom: semitones(drop, 0.01, 43), dropTo: semitones(drop, 2, 43), sweep: bright(sweep, 1.1, 1.4) / bright(sweep, 0.1, 0.4), faller: bright(faller, 0.1, 0.5) / bright(faller, 3.4, 3.9), radio: Math.max(...steps) / Math.max(1e-6, Math.min(...steps)),
    };
  });
  console.log(JSON.stringify(r));
  expect(r.deep).toBeLessThan(10); expect(r.short).toBeGreaterThan(30);
  expect(r.taiko).toBeGreaterThan(15); expect(r.block).toBeGreaterThan(-35); expect(r.temple).toBeGreaterThan(30); expect(r.impact).toBeGreaterThan(10);
  expect(r.dropFrom).toBeGreaterThan(10); expect(Math.abs(r.dropTo)).toBeLessThan(1);
  expect(r.sweep).toBeGreaterThan(2); expect(r.faller).toBeGreaterThan(1.5); expect(r.radio).toBeGreaterThan(4);
});
