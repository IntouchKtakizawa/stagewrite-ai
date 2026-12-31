// The notes of a recording, moved and exported. The pitch is measured on the samples of the finished file.
import { expect, test } from '@playwright/test';

test('a moved note is heard at its new pitch in an export, at any rate, and the file is not changed', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [buffers, wav, schema, project, daw, { renderArrangement }, render, mix, runner, tune, assets, clipEdits] = await Promise.all([
      '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/clips/tuneRun.ts', '/src/state/tune.ts', '/src/state/assets.ts', '/src/state/clips.ts'].map(load));
    // 200 Hz and then 250 Hz, with the overtones of a voice and a breath between them.
    const rate = 44100, hz = [200, 250], x = Float32Array.from({ length: rate * 2 }, (_, i) => {
      const t = i / rate, k = Math.floor(t), f = t - k, level = Math.min(1, f / 0.03, Math.max(0, 0.8 - f) / 0.03);
      let y = 0; if (level > 0) for (let h = 1; h < 12; h++) y += Math.sin(2 * Math.PI * hz[k] * h * f) / h;
      return 0.2 * y * level;
    });
    const { info, buffer } = await buffers.importAudio(await (await wav.encodeWav([x], rate, 24)).arrayBuffer(), 'voice', 'audio/wav');
    const curve = await runner.curveOf(info.id, buffer), notes = tune.foundNotes(curve), up = tune.moveNotes(notes, new Set([notes[1].id]), 4);
    const p0 = project.newProject(), track = { ...project.newTrack('piano', 'v'), id: 'v', kind: 'audio', volume: 1 };
    const song = (over: object) => schema.parseProject({ ...p0, bpm: 120, tracks: [track], sections: [{ ...p0.sections[0], chords: [], notes: {}, bars: 1, repeat: 1 }], playback: { ...p0.playback, drumsOn: false }, master: { style: 'clean', volume: 1 },
      clips: [{ ...daw.newClip({ trackId: 'v', name: 'voice', asset: info.id, start: 0, length: 2 }), ...over }] });
    const pcm = async (p: { bpm: number }, sampleRate = 48000) => (await render.renderPcm(renderArrangement(p), { bpm: p.bpm, humanize: false, mix: mix.mixLevels(p), sampleRate, tail: 0, project: p }))[0] as Float32Array;
    /** From the distance between rising zero crossings of the smoothed sound. */
    const pitch = (y: Float32Array, sr: number, from: number, to: number) => {
      const a = Math.round(from * sr), n = Math.round((to - from) * sr); let best = 0, at = 0;
      for (let lag = Math.round(sr / 700); lag < sr / 150; lag++) { let s = 0, e = 0; for (let i = a; i < a + n; i++) { s += y[i] * y[i + lag]; e += y[i] ** 2 + y[i + lag] ** 2; } const v = (2 * s) / e; if (v > best + 0.01) { best = v; at = lag; } }
      const v = (lag: number) => { let s = 0; for (let i = a; i < a + n; i++) s += y[i] * y[i + lag]; return s; }, l = v(at - 1), m = v(at), h = v(at + 1);
      return sr / (at + (l - h) / (2 * (l - 2 * m + h)));
    };
    const dry = await pcm(song({})), wet = await pcm(song({ tune: up })), slow = await pcm(song({ tune: up }), 44100);
    const both = song({ tune: up }), halves = clipEdits.splitClips(both, new Set([both.clips[0].id]), 960).project, cut = await pcm(halves);
    let first = 0; for (let i = 0; i < 48000 * 0.9; i++) first = Math.max(first, Math.abs(dry[i] - wet[i]));
    const at = [0.2, 0.6] as const, later = [1.2, 1.6] as const;
    // A reading that was given up stops, and can be asked for again.
    const stop = new AbortController(), long = new AudioBuffer({ numberOfChannels: 1, length: rate * 120, sampleRate: rate });
    const given = runner.curveOf('long', long, stop.signal).then(() => 'done', (e: Error) => e.name); stop.abort();
    return {
      found: notes.length, given: await given, frames: [dry.length, wet.length], first, moved: [pitch(dry, 48000, ...at), pitch(wet, 48000, ...at), pitch(dry, 48000, ...later), pitch(wet, 48000, ...later), pitch(slow, 44100, ...later), pitch(cut, 48000, ...later)],
      damaged: (await assets.damagedAssets([info.id])).length,
    };
  });
  console.log(JSON.stringify(r));
  const cents = (hz: number, want: number) => Math.abs(1200 * Math.log2(hz / want)), want = 250 * 2 ** (4 / 12);
  expect(r.found).toBe(2); expect(r.given).toBe('AbortError'); expect(r.damaged).toBe(0);
  expect(r.frames[1]).toBe(r.frames[0]); expect(r.first).toBe(0);
  [200, 200, 250, want, want, want].forEach((hz, i) => expect(cents(r.moved[i], hz)).toBeLessThan(5));
});

test('an export stops with a message when moved notes cannot be made', async ({ page }) => {
  // The worker breaks off in the middle of its work.
  await page.addInitScript(() => {
    const Real = window.Worker;
    window.Worker = class extends Real { postMessage(m: unknown) { if ((m as { notes?: unknown }).notes) setTimeout(() => this.onmessage?.(new MessageEvent('message', { data: { error: 'broken' } })), 10); else super.postMessage(m); } } as typeof Worker;
  });
  await page.goto('/');
  const said = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [buffers, wav, schema, project, daw, { renderArrangement }, render, mix] = await Promise.all(['/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts'].map(load));
    const { info } = await buffers.importAudio(await (await wav.encodeWav([Float32Array.from({ length: 48000 }, (_, i) => 0.3 * Math.sin(i / 30))], 48000, 24)).arrayBuffer(), 'voice', 'audio/wav'), p0 = project.newProject();
    const p = schema.parseProject({ ...p0, tracks: [{ ...project.newTrack('piano', 'v'), id: 'v', kind: 'audio' }], clips: [{ ...daw.newClip({ trackId: 'v', name: 'My voice', asset: info.id, start: 0, length: 1 }), tune: [{ id: 'a', start: 0, end: 1, shift: 2, drift: 1, vibrato: 1 }] }] });
    return render.renderPcm(renderArrangement(p), { bpm: p.bpm, humanize: false, mix: mix.mixLevels(p), sampleRate: 48000, project: p }).then(() => 'exported', (e: Error) => e.message);
  });
  expect(said).toMatch(/notes that were moved in "My voice" could not be made/);
});
