// Parts of several takes put together, measured on the samples: every part plays the take that was chosen
// for it, nothing dips or clicks where they meet, and one flat recording of it is the same sound.
import { expect, test } from '@playwright/test';

test('a passage put together from three takes plays the right one in each part, without a click or a dip', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.topbar')).toBeVisible();
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ importAudio }, { encodeWav }, schema, project, daw, { renderArrangement }, { renderPcm }, mix, takes, { flatten }, { engine }, { tempoOf }] = await Promise.all([
      '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/state/takes.ts', '/src/features/takes/flatten.ts', '/src/audio/engine.ts', '/src/music/tempo.ts'].map(load));
    const rate = 48000, S = 960, HZ = { a: 310, b: 530, c: 820 } as Record<string, number>, ids: Record<string, string> = {};
    for (const [k, hz] of Object.entries(HZ)) { const x = Float32Array.from({ length: rate * 9 }, (_, i) => 0.25 * Math.sin((2 * Math.PI * hz * i) / rate)); ids[k] = (await importAudio(await (await encodeWav([x, x], rate, 24)).arrayBuffer(), k, 'audio/wav')).info.id; }
    const p0 = project.newProject();
    // Each take began at another moment, as takes do.
    const base = { ...schema.parseProject({ ...p0, bpm: 120, tracks: [{ ...project.newTrack('piano', 'v'), id: 'v', kind: 'audio', volume: 1 }], sections: [{ ...p0.sections[0], chords: [], notes: {}, bars: 4, repeat: 1 }], playback: { ...p0.playback, drumsOn: false, humanize: false }, master: { style: 'clean', volume: 1 } }),
      clips: ['a', 'b', 'c'].map((k, i) => daw.newClip({ id: k, trackId: 'v', name: k, asset: ids[k], start: 0, offset: 0.1 * i, length: 8, takes: 'g', mute: k !== 'c' })) };
    let song = takes.choosePart(base, 'a', 2 * S, 4 * S);
    song = takes.choosePart(song, 'b', 3.3 * S, 5.1 * S);
    const render = async (q: { playback: object }) => ((await renderPcm(renderArrangement(q), { bpm: 120, humanize: false, mix: mix.mixLevels(q), sampleRate: rate, bits: 24, project: q })) as Float32Array[])[0];
    const x = await render(song), one = await render(base);
    // The same parts cut off without a crossfade, to know what is being looked for.
    const hard = await render({ ...song, clips: song.clips.map((c: { piece?: boolean; fadeOut: number; length: number }) => (c.piece ? { ...c, length: c.length - c.fadeOut, fadeIn: 0, fadeOut: 0 } : c)) });
    // And with nothing at all, not even the short fade that every cut gets.
    const spliced = x.slice(), solo: Record<string, Float32Array> = {};
    for (const k of ['a', 'b', 'c']) solo[k] = await render({ ...base, clips: base.clips.map((c: { id: string }) => ({ ...c, mute: c.id !== k })) } as never);
    for (const [k, from, to] of [['c', 0, 2], ['a', 2, 3.3], ['b', 3.3, 5.1], ['c', 5.1, 8]] as const) spliced.set(solo[k].subarray(Math.round(from * rate), Math.round(to * rate)), Math.round(from * rate));

    const level = (y: Float32Array, hz: number, a: number, b: number, hann = false) => { let re = 0, im = 0, n = 0; const i0 = Math.round(a * rate), i1 = Math.round(b * rate); for (let i = i0; i < i1; i++) { const w = hann ? 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - i0)) / (i1 - i0)) : 1, t = (2 * Math.PI * hz * i) / rate; re += w * y[i] * Math.cos(t); im += w * y[i] * Math.sin(t); n += w; } return (2 * Math.hypot(re, im)) / n; };
    const db = (v: number) => 20 * Math.log10(Math.max(1e-9, v)), rms = (y: Float32Array, a: number, b: number) => { let s = 0; const i0 = Math.round(a * rate), i1 = Math.round(b * rate); for (let i = i0; i < i1; i++) s += y[i] * y[i]; return Math.sqrt(s / (i1 - i0)); };
    /** How much there is around a place above all three tones, against one tone. A click is loud there. */
    const splash = (y: Float32Array, at: number) => db(Math.sqrt([3000, 4000, 5000, 6500, 8000, 10000, 13000].reduce((s, hz) => s + level(y, hz, at - 0.02, at + 0.02, true) ** 2, 0)) / level(one, HZ.c, 1, 1.5));
    /** The softest and the loudest ten milliseconds around a place, against what it is elsewhere. */
    const steady = rms(one, 1, 2), sway = (y: Float32Array, at: number) => { const all: number[] = []; for (let t = at - 0.03; t < at + 0.03; t += 0.001) all.push(db(rms(y, t, t + 0.01) / steady)); return [Math.min(...all), Math.max(...all)]; };
    const parts = [['c', 0.2, 1.9], ['a', 2.1, 3.2], ['b', 3.4, 5], ['c', 5.2, 7.8]] as const, joints = [2, 3.3, 5.1];

    // Playing, and not only rendering.
    const live: string[] = [];
    await engine.start(renderArrangement(song), { bpm: 120, tempo: tempoOf(song), desk: mix.deskOf(song), humanize: false, metronome: false, countIn: false, loop: null, mix: mix.mixLevels(song) }, 1.5 * S);
    for (const at of [1.8, 2.8, 4.5, 6]) {
      while (engine.playing && engine.tick < at * S) await new Promise((ok) => { setTimeout(ok, 10); });
      const buf = new Float32Array(engine.analyser.fftSize); engine.analyser.getFloatTimeDomainData(buf);
      live.push(Object.keys(HZ).sort((k, l) => level(buf, HZ[l], 0, buf.length / rate, true) - level(buf, HZ[k], 0, buf.length / rate, true))[0]);
    }
    engine.stop();

    const made = await flatten(song, 'g', 'Flat'), flat = takes.addFlat(song, 'g', made.info, 'Flat', made.gain), y = await render(flat);
    // Its last two milliseconds fade twice, once in the file and once where the clip ends.
    let apart = 0; for (let i = 0; i < 7.99 * rate; i++) apart = Math.max(apart, Math.abs(x[i] - (y[i] ?? 0)));
    return {
      heard: song.clips.filter((c: { mute: boolean }) => !c.mute).length, live,
      tones: parts.map(([k, a, b]) => ({ own: db(level(x, HZ[k], a, b, true) / level(solo[k], HZ[k], a, b, true)), other: Math.max(...Object.keys(HZ).filter((o) => o !== k).map((o) => db(level(x, HZ[o], a, b, true) / level(solo[o], HZ[o], a, b, true)))) })),
      joints: joints.map((t) => ({ splash: splash(x, t), hard: splash(hard, t), spliced: splash(spliced, t), sway: sway(x, t), dip: sway(hard, t)[0] })), quiet: splash(one, 1.5), rest: sway(one, 1.5),
      flat: { apart: db(apart), clips: flat.clips.length, heard: flat.clips.filter((c: { mute: boolean }) => !c.mute).map((c: { name: string }) => c.name), left: flat.clips.filter((c: { mute: boolean }) => c.mute).map((c: { id: string }) => c.id) },
    };
  });
  console.log(JSON.stringify(r, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
  expect(r.heard).toBe(4);
  for (const t of r.tones) { expect(Math.abs(t.own)).toBeLessThan(0.05); expect(t.other).toBeLessThan(-60); }
  expect(r.live).toEqual(['c', 'a', 'b', 'c']);
  for (const j of r.joints) {
    // Far under the tone, and far under what an unmasked splice of the same two takes gives.
    expect(j.splash).toBeLessThan(-60);
    expect(j.sway[0]).toBeGreaterThan(-1.5);
    expect(j.sway[1]).toBeLessThan(1.5);
    expect(j.dip).toBeLessThan(j.sway[0]);
  }
  expect(Math.max(...r.joints.map((j) => j.spliced))).toBeGreaterThan(Math.max(...r.joints.map((j) => j.splash)) + 10);
  expect(r.flat.apart).toBeLessThan(-70);
  expect(r.flat).toMatchObject({ heard: ['Flat'], left: ['a', 'b', 'c'] });
});
