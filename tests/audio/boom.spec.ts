// An 808 has to hold its own beside a drum kit with both faders where they start.
import { expect, test } from '@playwright/test';

test('808 basses are about as loud as a kit, and do not clip on their own', async ({ page }) => {
  await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300);
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [schema, project, { renderArrangement }, { renderPcm }, mix, { KITS, kitPatch }, { PRESETS, presetPatch }] = await Promise.all([
      '/src/state/schema.ts', '/src/state/project.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/instruments/kits.ts', '/src/audio/instruments/presets/index.ts'].map(load));
    const base = project.newProject(), n = (pitch: number, start: number, dur: number, vel: number) => ({ id: `${pitch}-${start}`, pitch, start, dur, vel });
    const level = async (patch: object, kind: string, notes: object[], volume?: number) => {
      const t = { ...project.newTrack('piano', 'x'), id: 'x', kind, patch, ...(volume === undefined ? {} : { volume }) };
      const p = schema.parseProject({ ...base, bpm: 120, tracks: [t], sections: [{ ...base.sections[0], chords: [], bars: 2, repeat: 1, notes: { x: notes } }], playback: { ...base.playback, humanize: false, drumsOn: false }, master: { style: 'clean', volume: 1 } });
      const [l] = (await renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mix.mixLevels(p), sampleRate: 48000, bits: 24, project: p })) as Float32Array[];
      let peak = 0, sum = 0; for (const v of l) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
      const db = (x: number) => +(20 * Math.log10(x)).toFixed(1);
      return { peak: db(peak), rms: db(Math.sqrt(sum / l.length)) };
    };
    const beat = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((b) => [n(42, b * 480, 120, 90), n(b % 2 ? 38 : 36, b * 480, 120, 110)]);
    const kit = await level(kitPatch(KITS.find((k: { id: string }) => k.id === 'studio')), 'drum', beat), out: { id: string; peak: number; rms: number; top: number }[] = [];
    for (const p of PRESETS.filter((x: { id: string }) => x.id.startsWith('bass-boom'))) {
      const usual = await level(presetPatch(p), 'instrument', [n(36, 0, 1920, 90), n(36, 1920, 1920, 90)]), top = await level(presetPatch(p), 'instrument', [n(36, 0, 1920, 127), n(36, 1920, 1920, 127)], 1);
      out.push({ id: p.id, ...usual, top: top.peak });
    }
    return { kit, out };
  });
  console.log(JSON.stringify(r.kit)); console.log(r.out.map((x) => JSON.stringify(x)).join('\n'));
  expect(r.out).toHaveLength(14);
  for (const x of r.out) {
    expect.soft(x.peak, x.id).toBeGreaterThan(r.kit.peak - 12);
    expect.soft(x.rms, x.id).toBeGreaterThan(r.kit.rms - 4);
    expect.soft(x.top, x.id).toBeLessThan(-0.5);
  }
});
