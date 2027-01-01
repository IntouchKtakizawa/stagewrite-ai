// What stretching keeps of drums and of a voice, breaths that are turned down, and files that stay as they were.
// All of it goes through the same door as playback and export: loadBuffer.
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('drums are cut and laid out whole: hits stay the same, and two microphones stay in step', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ importAudio, loadBuffer }, { encodeWav }, { drumLoop, PATTERNS }, { quantiseTogether, quantiseClip, heardTime }, { newClip }, { newProject }] = await Promise.all(['/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/audio/analysis/testSounds.ts', '/src/state/clipTiming.ts', '/src/state/daw.ts', '/src/state/project.ts'].map(load));
    const rate = 48000, { x, onsets } = drumLoop(104, 2, PATTERNS.breakbeat, { rate, loose: 0.03, lead: 0.1 }) as { x: Float32Array; onsets: number[] }, LATE = 240;
    const far = new Float32Array(x.length); far.set(x.subarray(0, x.length - LATE), LATE);
    const file = async (y: Float32Array, name: string) => (await importAudio(await (await encodeWav([y, y], rate, 24)).arrayBuffer(), name, 'audio/wav')).info.id as string;
    const near = await file(x, 'near'), room = await file(far, 'room'), seconds = x.length / rate, hits = onsets.map((o) => o / rate);
    const clip = (id: string, asset: string) => newClip({ id, trackId: 't', asset, name: id, start: 0, length: seconds });
    const song = { ...newProject(), bpm: 104, clips: [clip('a', near), clip('b', room)] };
    const get = async (c: object) => ((await loadBuffer(c, rate)) as AudioBuffer).getChannelData(0);
    const q = quantiseTogether(song, ['a', 'b'], 'a', () => seconds, hits, 120), [a, b] = q.clips, ya = await get(a), yb = await get(b), dry = await get(song.clips[0]);
    // The place of the best match of a piece of `from` in `to`, in samples.
    const lag = (from: Float32Array, at: number, to: Float32Array, about: number, reach: number) => { let best = -Infinity, k = 0; for (let d = -reach; d <= reach; d++) { let s = 0; for (let i = 0; i < 600; i++) s += (from[at + i] ?? 0) * (to[about + d + i] ?? 0); if (s > best) { best = s; k = d; } } return k; };
    const moved: number[] = [], same: number[] = [], step: number[] = [];
    onsets.slice(0, -1).forEach((o, i) => {
      const to = Math.round(heardTime(seconds, a, hits[i]) * rate), room = Math.min(500, onsets[i + 1] - o - 400, Math.round(heardTime(seconds, a, hits[i + 1]) * rate) - to - 200);
      moved.push(to - o);
      let worst = 0; for (let k = 20; k < room; k++) worst = Math.max(worst, Math.abs(ya[to + k] - dry[o + k]));
      same.push(worst);
      step.push(lag(ya, to, yb, to, 400));
    });
    // How well the two ways of stretching keep an attack, at two thirds of the speed.
    const slow = { ...song.clips[0], stretch: 1.5, length: seconds * 1.5 }, cut = quantiseClip({ ...song, clips: [{ ...slow, character: 'drums' }] }, 'a', seconds, hits.map((h) => h * 1.5), 1, 0.0001).clips[0];
    const before = (y: Float32Array, k: number) => { const out: number[] = []; for (const o of onsets.slice(1)) { const at = Math.round(o * k); let p = 0, h = 0; for (let i = 0; i < 720; i++) { p += y[at - 960 + i] ** 2; h += y[at + 60 + i] ** 2; } out.push(10 * Math.log10((p + 1e-9) / (h + 1e-9))); } return out.sort((m, n) => m - n)[out.length >> 1]; };
    const mixed = await get(slow), sliced = await get(cut), short = await get({ ...slow, character: 'drums' });
    return { moved, same, step, lengths: [ya.length, x.length, sliced.length], pre: { dry: before(x, 1), mix: before(mixed, 1.5), drums: before(sliced, 1.5), unmarked: before(short, 1.5), voice: before(await get({ ...slow, character: 'voice' }), 1.5) }, markers: cut.warp.length };
  });
  console.log(JSON.stringify(r));
  expect(Math.max(...r.moved.map(Math.abs))).toBeGreaterThan(500);
  for (const s of r.same) expect(s).toBeLessThan(1e-4);
  expect(new Set(r.step)).toEqual(new Set([240]));
  expect(r.lengths[0]).toBe(r.lengths[1]);
  // What is heard just before a hit, against the hit: as in the recording when cut, and smeared by stretching.
  expect(r.pre.drums).toBeLessThan(r.pre.dry + 3);
  expect(r.pre.drums).toBeLessThan(r.pre.mix - 3);
  // In shorter pieces it is smeared less.
  expect(r.pre.unmarked).toBeLessThan(r.pre.mix - 3);
  expect(r.pre.voice).toBeLessThan(r.pre.mix);
});

test('a voice keeps its formants when asked, and nothing else changes for a song without the new settings', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async (voices) => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ importAudio, loadBuffer, isPlain, shapeName }, { encodeWav }, { sing }, { makeFft, hann }] = await Promise.all(['/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/audio/fx/kernels/testVoices.ts', '/src/audio/analysis/fft.ts'].map(load));
    const rate = 48000, base = { reverse: false, mono: false, stretch: 1, pitch: 0, warp: [] };
    // The levels of the partials of a voice, against its loudest. A sound that lost its pitch has none where they are looked for.
    const size = 16384, fft = makeFft(size), window = hann(size);
    const partials = (x: Float32Array, hz: number) => {
      const frame = new Float32Array(size); for (let i = 0; i < size; i++) frame[i] = x[30000 + i] * window[i];
      const m = fft.magnitudes(frame), out: number[] = []; let on = 0, all = 0;
      for (let b = 20; b < 1700; b++) { const f = (b * rate) / size, k = Math.round(f / hz); all += m[b] ** 2; if (k && Math.abs(f - k * hz) < 10) on += m[b] ** 2; }
      for (let k = 1; k * hz < 4000; k++) { const b = Math.round((k * hz * size) / rate); let e = 0; for (let q = b - 3; q <= b + 3; q++) e += m[q] ** 2; out.push(10 * Math.log10(e + 1e-9)); }
      const top = Math.max(...out); return { levels: out.map((v) => Math.max(-45, v - top)), pure: on / all };
    };
    const out: Record<string, { plain: number; kept: number; voice: number; pure: number }> = {}, extra: Record<string, number> = {};
    for (const [vowel, midi] of voices) {
      const how = { seconds: 2, vowel, breath: 0.02, hiss: 0.001 }, x = sing(rate, { ...how, pitch: () => midi }) as Float32Array, { info } = await importAudio(await (await encodeWav([x, x], rate, 24)).arrayBuffer(), vowel, 'audio/wav');
      const get = async (o: object) => ((await loadBuffer({ ...base, asset: info.id, ...o }, rate)) as AudioBuffer).getChannelData(0);
      for (const pitch of [7, -5]) {
        // What the same voice sounds like when it sings the other note.
        const hz = 440 * 2 ** ((midi + pitch - 69) / 12), real = partials(sing(rate, { ...how, pitch: () => midi + pitch }), hz).levels;
        const got = await Promise.all([{ pitch }, { pitch, formants: 0 }, { pitch, formants: 0, character: 'voice' }].map(async (o) => partials(await get(o), hz)));
        const [plain, kept, voice] = got.map((g) => Math.sqrt(g.levels.reduce((s, v, i) => s + (v - real[i]) ** 2, 0) / real.length));
        out[`${vowel} ${pitch}`] = { plain, kept, voice, pure: Math.min(...got.map((g) => g.pure)) };
      }
      if (vowel !== 'aFemale') continue;
      const dips = [{ start: 0.5, end: 1, db: -10 }], whole = await get({}), dip = await get({ dips }), back = await get({ reverse: true, dips });
      const rms = (y: Float32Array, a: number, b: number) => { let s = 0; for (let i = Math.round(a * rate); i < Math.round(b * rate); i++) s += y[i] ** 2; return 10 * Math.log10(s / (b - a) / rate); };
      extra.changed = 0; for (let i = 0; i < whole.length; i++) if ((i < 0.5 * rate || i >= rate) && whole[i] !== dip[i]) extra.changed++;
      extra.down = rms(dip, 0.6, 0.9) - rms(whole, 0.6, 0.9); extra.back = rms(back, 1.1, 1.4) - rms(whole, 0.6, 0.9);
      // Slower, and two whole tones up with a note that was moved already: a fifth in all.
      const both = await get({ stretch: 1.4, pitch: 4, formants: 0, character: 'voice', tune: [{ id: 'n', start: 0.2, end: 1.8, shift: 3, drift: 1, vibrato: 1 }] });
      extra.both = partials(both, 440 * 2 ** ((midi + 7 - 69) / 12)).pure; extra.seconds = both.length / rate;
      extra.moved = partials(await get({ formants: 4 }), 440 * 2 ** ((midi - 69) / 12)).pure;
    }
    const old = { ...base, asset: 'x', gain: 1 }, s = { ...old, stretch: 1.2, pitch: 2 };
    return { out, extra, plain: [isPlain(old), isPlain({ ...old, character: 'drums', hits: [{ at: 1 }] }), isPlain({ ...old, formants: 0 })], names: [shapeName(old), shapeName({ ...old, character: 'voice', formants: 0, dips: [{ start: 0, end: 1, db: 0 }] }), shapeName(s), shapeName({ ...s, hits: [{ at: 1 }] })], other: [shapeName({ ...s, character: 'voice' }), shapeName({ ...s, formants: 0 }), shapeName({ ...s, dips: [{ start: 0, end: 1, db: -6 }] })] };
  }, [['aMale', 45], ['iMale', 50], ['aFemale', 57]] as const);
  console.log(JSON.stringify(r, null, 1));
  for (const [name, v] of Object.entries(r.out)) {
    expect(v.pure, name).toBeGreaterThan(0.95);
    // Nearer to the real thing than without, by at least a quarter.
    expect(v.voice, name).toBeLessThan(v.plain * 0.75);
    expect(v.kept, name).toBeLessThan(v.plain * 0.75);
  }
  expect(Math.abs(r.extra.down + 10)).toBeLessThan(0.3);
  expect(Math.abs(r.extra.back + 10)).toBeLessThan(0.3);
  expect(r.extra.changed).toBe(0);
  expect(r.extra.both).toBeGreaterThan(0.95);
  expect(r.extra.moved).toBeGreaterThan(0.95);
  expect(r.extra.seconds).toBeCloseTo(2.8, 3);
  expect(r.plain).toEqual([true, true, true]);
  expect(r.names[0]).toBe(r.names[1]);
  expect(r.names[2]).toBe(r.names[3]);
  expect(new Set([r.names[2], ...r.other]).size).toBe(4);
});
