// What the arpeggiator of a track plays, against the notes it writes when it is made permanent.
import { expect, test } from '@playwright/test';

for (const [order, swing, repeat] of [['up', 0, 1], ['random', 40, 2], ['updown', 60, 2]] as const) test(`writing an arpeggio into the notes leaves the sound as it was: ${order}, swing ${swing}, ${repeat} times`, async ({ page }) => {
  await page.goto('/');
  await page.locator('.topbar').waitFor();
  const r = await page.evaluate(async ({ order, swing, repeat }) => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [schema, project, { renderArrangement }, { renderPcm }, mix, { setArp, writeArp }] = await Promise.all([
      '/src/state/schema.ts', '/src/state/project.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/features/pianoroll/tools/arp.ts'].map(load));
    const rate = 48000, p = project.newProject(), hold = [60, 64, 67].map((pitch, i) => ({ id: `n${i}`, pitch, start: 0, dur: 1920, vel: 100 }));
    const song = schema.parseProject({ ...p, bpm: 120, tracks: [{ ...project.newTrack('piano', 'Lead'), id: 't' }], sections: [{ ...p.sections[0], chords: [], notes: { t: hold }, bars: 1, repeat }], playback: { ...p.playback, drumsOn: false, humanize: false, swing } });
    const render = async (q: { playback: object }) => ((await renderPcm(renderArrangement(q), { bpm: 120, humanize: false, mix: mix.mixLevels(q), sampleRate: rate, bits: 24, project: q })) as Float32Array[])[0];
    const on = setArp(song, 't', { order, rate: 120, octaves: 2, gate: 0.5 }), written = writeArp(on, 't');
    const [plain, live, fixed] = [await render(song), await render(on), await render(written)];
    const apart = (a: Float32Array, b: Float32Array) => { let d = 0; for (let i = 0; i < Math.max(a.length, b.length); i++) d = Math.max(d, Math.abs((a[i] ?? 0) - (b[i] ?? 0))); return d; };
    return { peak: live.reduce((m, x) => Math.max(m, Math.abs(x)), 0), changed: apart(plain, live), left: apart(live, fixed), notes: written.sections[0].notes.t.length, arp: written.tracks[0].arp ?? null, swung: apart(live, await render({ ...on, playback: { ...on.playback, swing: 0 } })) };
  }, { order, swing, repeat });
  // Swing has to be heard here, or the test would say nothing about it.
  if (swing) expect(r.swung).toBeGreaterThan(0.01);
  expect(r.peak).toBeGreaterThan(0.02);
  expect(r.changed).toBeGreaterThan(0.01);
  expect(r.left).toBeLessThan(1e-5);
  expect(r.notes).toBe(16);
  expect(r.arp).toBeNull();
});
