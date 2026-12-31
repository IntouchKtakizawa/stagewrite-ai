// Folders and hidden tracks, measured: neither changes the sound, and the bus of a folder does what a bus does.
import { expect, test } from '@playwright/test';

test('a folder and hiding change nothing that is heard, and the bus of a folder levels all of it', async ({ page }) => {
  await page.goto('/');
  await page.locator('.topbar').waitFor();
  await page.waitForTimeout(300);
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ importAudio }, { encodeWav }, schema, project, daw, { renderArrangement }, { renderPcm }, mix, mixer, stacks] = await Promise.all([
      '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/state/mixer.ts', '/src/state/stacks.ts'].map(load));
    const rate = 48000, tone = (hz: number) => Float32Array.from({ length: rate * 3 }, (_, i) => 0.2 * Math.sin((2 * Math.PI * hz * i) / rate));
    const sound = async (hz: number) => (await importAudio(await (await encodeWav([tone(hz), tone(hz)], rate, 24)).arrayBuffer(), `${hz}`, 'audio/wav')).info;
    const [a, b] = [await sound(440), await sound(660)], p = project.newProject();
    const song = { ...schema.parseProject({ ...p, bpm: 120, tracks: ['t1', 't2'].map((id) => ({ ...project.newTrack('piano', id), id, kind: 'audio', volume: 1 })), sections: [{ ...p.sections[0], chords: [], notes: {}, bars: 2, repeat: 1 }], playback: { ...p.playback, drumsOn: false, humanize: false }, master: { style: 'clean', volume: 1 } }),
      clips: [['t1', a], ['t2', b]].map(([trackId, x]) => daw.newClip({ trackId, name: 'x', asset: x.id, start: 0, length: 4 })) };
    const render = async (q: { playback: object }) => ((await renderPcm(renderArrangement(q), { bpm: 120, humanize: false, mix: mix.mixLevels(q), sampleRate: rate, bits: 24, project: q })) as Float32Array[])[0];
    const base = await render(song), apart = async (q: never) => { const x = await render(q); let d = 0; for (let i = 0; i < base.length; i++) d = Math.max(d, Math.abs(x[i] - base[i])); return d; };
    const folder = { id: 'f', name: 'F', colour: 0, closed: true }, bus = { ...mixer.newBus(song, 'F'), id: 'g' };
    const plain = stacks.makeStack(song, ['t1', 't2'], folder), through = stacks.makeStack(song, ['t1', 't2'], folder, bus);
    const rms = (x: Float32Array) => { let s = 0; for (let i = rate; i < rate * 1.5; i++) s += x[i] * x[i]; return Math.sqrt(s / (rate / 2)); };
    return {
      loud: rms(base), plain: await apart(plain as never), hidden: await apart(stacks.setHidden(song, ['t1'], true) as never), through: await apart(through as never),
      half: rms(await render(project.setChannelVolume(through, 'g', 0.5))) / rms(base), muted: rms(await render(stacks.setMany(through, ['g'], 'mute', true))),
      apart: await apart(stacks.dissolve(through, 'f') as never),
    };
  });
  expect(r.loud).toBeGreaterThan(0.1);
  expect(r.plain).toBe(0);
  expect(r.hidden).toBe(0);
  expect(r.through).toBeLessThan(1e-5);
  expect(r.apart).toBeLessThan(1e-5);
  expect(r.half).toBeLessThan(0.9);
  expect(r.muted).toBeLessThan(1e-6);
});
