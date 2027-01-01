// "Duck under the kick": what makes room for the kick of a kit has to leave the snare and the cymbals alone.
import { expect, test } from '@playwright/test';

test('a sound steps back for the kick of every kit, and not for the snare or the hat', async ({ page }) => {
  await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300);
  const rows = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ importAudio }, { encodeWav }, schema, project, daw, { renderArrangement }, { renderPcm }, mix, registry, m, { KITS, kitPatch }, { duck }] = await Promise.all([
      '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/fx/registry.ts', '/src/state/mixer.ts', '/src/audio/instruments/kits.ts', '/src/features/mixer/catalog.ts'].map(load));
    const rate = 48000, tone = Float32Array.from({ length: rate * 4 }, (_, i) => 0.25 * Math.sin((2 * Math.PI * 440 * i) / rate));
    const { info } = await importAudio(await (await encodeWav([tone, tone], rate, 24)).arrayBuffer(), 'tone', 'audio/wav');
    const base = project.newProject(), hit = (pitch: number, start: number) => ({ id: `n${pitch}`, pitch, start, dur: 120, vel: 110 });
    const off = Array.from({ length: 16 }, () => false), at = (n: number) => off.map((_, i) => i === n);
    const song = (kit: { id: string } | null) => {
      const t2 = { ...project.newTrack('piano', 't2'), id: 't2', kind: 'audio', volume: 1 }, k = { ...project.newTrack('piano', 'Drums'), id: 'k', kind: 'drum', mute: true, patch: kit && kitPatch(kit) };
      const p = schema.parseProject({
        ...base, bpm: 120, tracks: kit ? [t2, k] : [t2], sections: [{ ...base.sections[0], chords: [], bars: 2, repeat: 1, notes: kit ? { k: [hit(36, 960), hit(38, 1920), hit(42, 2880)] } : {} }],
        playback: { ...base.playback, humanize: false, drumsOn: !kit, mute: { ...base.playback.mute, drums: true }, drums: { kick: at(4), snare: at(8), hat: at(12), open: off, ride: off, tom: off } }, master: { style: 'clean', volume: 1 },
        clips: [daw.newClip({ trackId: 't2', name: 'x', asset: info.id, start: 0, length: 4 })],
      });
      return m.setInsertKey(m.addInserts(p, 't2', [{ ...registry.newInsert('compressor', duck(true)), id: 'c' }]), 'c', kit ? 'k' : 'drums');
    };
    const out: { kit: string; down: number[] }[] = [];
    for (const kit of [null, ...KITS]) {
      const p = song(kit), [l] = (await renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mix.mixLevels(p), sampleRate: rate, bits: 24, project: p })) as Float32Array[];
      /** How far the tone goes down in the quarter second after a moment. */
      const down = (from: number) => { let low = 9; for (let a = from; a < from + 0.25; a += 0.01) { let s = 0; for (let i = Math.round(a * rate); i < (a + 0.01) * rate; i++) s += l[i] ** 2; low = Math.min(low, 20 * Math.log10(Math.sqrt(s / (0.01 * rate)) / (0.25 / Math.SQRT2))); } return +low.toFixed(1); };
      // Band drums: a crash at 0, kick at 0.5 s, snare at 1 s, hat at 1.5 s. Kits: kick at 1 s, snare at 2 s, hat at 3 s.
      out.push({ kit: kit?.id ?? 'band', down: kit ? [down(1), down(2), down(3)] : [down(0.5), down(1), down(1.5)] });
    }
    return out;
  });
  console.log(rows.map((r) => `${r.kit} ${r.down.join(' ')}`).join('\n'));
  for (const { kit, down: [kick, snare, hat] } of rows) {
    // The kick of the chip kit is a blip without a low end, so nothing gives way to it.
    if (kit !== 'chip') expect.soft(kick, `${kit}: kick`).toBeLessThan(-5);
    // The snare of one kit is a deep drum itself.
    expect.soft(snare, `${kit}: snare`).toBeGreaterThan(kit === 'deepboom' ? -4 : -2);
    expect.soft(hat, `${kit}: hat`).toBeGreaterThan(-0.5);
  }
});
