// Edits of regions, measured on the samples of a mixdown: what is joined, slipped or crossfaded sounds as it should.
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('joining is heard as it was, and overlaps and slips are heard where they were made', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ importAudio, loadBuffer, shapedSeconds }, { encodeWav }, { cutClip }, { joinParts }, { newClip }, project, { tempoOf }, regions, { slipClips }, { renderArrangement }, { renderPcm }, { mixLevels }] = await Promise.all(['/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/audio/clips/cut.ts', '/src/audio/clips/join.ts', '/src/state/daw.ts', '/src/state/project.ts', '/src/music/tempo.ts', '/src/state/regions.ts', '/src/state/clips.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts'].map(load));
    const rate = 48000, sound = async (n: number, fn: (t: number) => number) => (await importAudio(await (await encodeWav([Float32Array.from({ length: n * rate }, (_, i) => fn(i / rate))], rate, 24)).arrayBuffer(), `s${n}${fn(0.1)}`, 'audio/wav')).info;
    const low = await sound(4, (t) => 0.4 * Math.sin(2 * Math.PI * 220 * t)), high = await sound(4, (t) => 0.4 * Math.sin(2 * Math.PI * 660 * t)), click = await sound(4, (t) => (Math.abs(t - 2) < 0.002 ? 0.8 : 0));
    const song = (clips: unknown[]) => ({ ...project.emptyProject(), bpm: 120, tracks: [{ ...project.newTrack('piano', 'V'), id: 'v', kind: 'audio' }], sections: [project.emptySection('A', 8)], clips });
    const render = async (p: object) => (await renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mixLevels(p), sampleRate: rate, bits: 24, project: p }))[0] as Float32Array;
    const clip = (id: string, asset: string, start: number, length: number, more = {}) => newClip({ id, trackId: 'v', name: id, asset, start, length, ...more });

    // Two that overlap, with gain, fades and a stretch, against the one file they are joined to. The start is not on a whole sample.
    const parts = [clip('a', low.id, 481, 2, { gain: 0.7, fadeOut: 0.5, offset: 0.3 }), clip('b', high.id, 2101, 2.5, { fadeIn: 0.4, stretch: 1.25, reverse: true })], before = song(parts), tempo = tempoOf(before);
    const sounds = []; for (const c of parts) sounds.push({ at: tempo.between(parts[0].start, c.start), channels: cutClip(await loadBuffer(c, rate), c) });
    const joined = (await importAudio(await (await encodeWav(joinParts(sounds, rate), rate, 32)).arrayBuffer(), 'joined', 'audio/wav', 'bounce')).info;
    const x = await render(before), y = await render(song([clip('j', joined.id, parts[0].start, joined.seconds)]));
    // The last moment is left out: every clip ends with 2 ms of fade, and the joined one has that of its parts as well.
    const last = Math.round((tempo.between(0, parts[1].start) + 2.5 - 0.004) * rate);
    let error = 0, power = 0; for (let i = 0; i < last; i++) { error += (x[i] - y[i]) ** 2; power += x[i] ** 2; }

    // Two tones moved over each other: with the crossfade the middle is as loud as either on its own.
    const apart = song([clip('a', low.id, 0, 2), clip('b', high.id, 1920 * 2, 2)]), over = regions.crossOverlaps(apart, regions.moveRegions(apart, new Set(['b']), -1920 - 960));
    const level = (b: Float32Array, at: number) => { let s = 0; const n = rate / 10, from = Math.round(at * rate); for (let i = from; i < from + n; i++) s += b[i] ** 2; return Math.sqrt(s / n); };
    const mix = await render(over), plain = await render(regions.moveRegions(apart, new Set(['b']), -1920 - 960));

    const loudest = (b: Float32Array) => { let at = 0; for (let i = 0; i < b.length; i++) if (Math.abs(b[i]) > Math.abs(b[at])) at = i; return at / rate; };
    const still = song([clip('c', click.id, 0, 2, { offset: 1 })]), slid = slipClips(still, new Set(['c']), 0.25, (c: { asset: string }) => shapedSeconds(4, c));
    return { residual: 10 * Math.log10(error / power), fades: over.clips.map((c: { fadeIn: number; fadeOut: number }) => [c.fadeIn, c.fadeOut]), start: level(mix, 0.3), middle: level(mix, 1.45), end: level(mix, 2.5), plainMiddle: level(plain, 1.45), was: loudest(await render(still)), now: loudest(await render(slid)) };
  });
  console.log(JSON.stringify(r));
  expect(r.residual).toBeLessThan(-60);
  expect(r.fades).toEqual([[0, 1], [1, 0]]);
  // With the fades the middle is as loud as each on its own. Without them it is 3 dB louder.
  expect(Math.abs(20 * Math.log10(r.middle / r.start))).toBeLessThan(1);
  expect(20 * Math.log10(r.plainMiddle / r.start)).toBeGreaterThan(2);
  expect(r.now - r.was).toBeCloseTo(0.25, 3);
});
