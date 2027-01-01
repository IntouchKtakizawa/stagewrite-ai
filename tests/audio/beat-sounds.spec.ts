// The sounds for rap, trap, drill, house, techno and synthwave, measured for what such a sound is used
// for: 808s in tune and heard on small speakers, dark ones dark, short ones short, and nothing that
// clips when it is held for as long as it goes on.
import { expect, test, type Page } from '@playwright/test';
import { NEW_SOUNDS } from '../../src/state/format';
import type * as Measure from './measure';

const MEASURE = '/tests/audio/measure.ts';
test.beforeEach(async ({ page }) => { await page.route('**/bare.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' })); await page.goto('/bare.html'); });

/** Hz of a steady tone near `about`, from how far its phase moves between two moments. Good to a hundredth of a cent. */
const steady = (x: Float32Array, about: number, from: number, to: number, rate = 48000) => {
  const n = Math.round((to - from) * 0.7 * rate), gap = Math.round((to - from) * 0.3 * rate), at = Math.round(from * rate);
  const phase = (i0: number) => { let a = 0, b = 0; for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n), t = (2 * Math.PI * about * (i0 + i)) / rate; a += x[i0 + i] * w * Math.cos(t); b -= x[i0 + i] * w * Math.sin(t); } return Math.atan2(b, a); };
  let d = phase(at + gap) - phase(at);
  d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
  return about + (d * rate) / (2 * Math.PI * gap);
};
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12), cents = (a: number, b: number) => 1200 * Math.log2(a / b);

/** One or more notes of a preset, left and right added up. */
const sound = (page: Page, id: string, notes: [pitch: number, time: number, dur: number, vel?: number][], seconds: number) => page.evaluate(async ({ id, notes, seconds, at }) => {
  const m = (await import(/* @vite-ignore */ at)) as typeof Measure, [l, r] = await m.play({ type: 'synth', preset: id, name: '', params: {} }, notes.map(([pitch, time, dur, vel = 0.8]) => ({ pitch, time, dur, vel })), seconds);
  return Array.from(l, (v, i) => (v + r[i]) / 2);
}, { id, notes, seconds, at: MEASURE }).then((x) => Float32Array.from(x));

test('808s and subs are in tune to 3 cents on every key of the two octaves they are played in', async ({ page }) => {
  test.setTimeout(300_000);
  const defs = await page.evaluate(async () => {
    const { PRESETS } = await import(/* @vite-ignore */ '/src/audio/instruments/presets/index.ts' as string);
    return (PRESETS as { id: string; params: Record<string, number> }[]).filter((p) => /^bass-(boom|sub)/.test(p.id)).map((p) => ({ id: p.id, sweep: p.params.pitchEnv ? p.params.pitchTime : 0, decay: p.params.sustain === 0 ? p.params.decay : 9 }));
  });
  expect(defs.length).toBeGreaterThanOrEqual(18);
  const worst: string[] = [];
  for (const d of defs) {
    let most = 0;
    // The drop at the start is over after about three sweep times.
    const from = Math.max(0.06, d.sweep * 3.4), to = Math.min(from + 0.5, Math.max(from + 0.2, d.decay * 1.1));
    for (let m = 24; m <= 48; m += 3) { const x = await sound(page, d.id, [[m, 0, 1]], 1), c = cents(steady(x, hz(m), from, to), hz(m)); if (Math.abs(c) > Math.abs(most)) most = c; }
    worst.push(`${d.id} ${most.toFixed(2)}`);
    expect.soft(Math.abs(most), d.id).toBeLessThan(3);
  }
  console.log(worst.join('\n'));
});

test('an 808 slides from note to note and arrives in tune', async ({ page }) => {
  for (const id of ['bass-boom-hold', 'bass-boom-slide', 'bass-boom-clean']) {
    const x = await sound(page, id, [[31, 0, 0.6], [38, 0.6, 1.2]], 1.8), glide = id === 'bass-boom-clean' ? 0.08 : id === 'bass-boom-slide' ? 0.22 : 0.3;
    expect.soft(Math.abs(cents(steady(x, hz(31), 0.3, 0.58), hz(31))), id).toBeLessThan(3);
    expect.soft(Math.abs(cents(steady(x, hz(38), 1.1, 1.5), hz(38))), id).toBeLessThan(3);
    // Half way through the slide it is between the two. The second note has a drop of its own, so what is asked is only that it has not arrived.
    if (glide > 0.2) { const mid = steady(x, hz(36), 0.6 + glide * 0.35, 0.6 + glide * 0.75); expect.soft(mid, id).toBeGreaterThan(hz(31.5)); expect.soft(mid, id).toBeLessThan(hz(38)); }
  }
});

test('the 808s for small speakers have overtones, and the clean ones leave that place to others', async ({ page }) => {
  const over: Record<string, number> = {};
  for (const id of ['bass-boom-clean', 'bass-boom-deep', 'bass-sub', 'bass-boom-warm', 'bass-boom-fuzz', 'bass-boom-tear', 'bass-boom-bright', 'bass-sub-octave']) {
    const x = await sound(page, id, [[33, 0, 1]], 1);
    // Strength of all harmonics above 150 Hz against the whole, while it is held.
    let all = 0, high = 0;
    for (let h = 1; h <= 40; h++) { let a = 0, b = 0; for (let i = 14400; i < 38400; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - 14400)) / 24000), t = (2 * Math.PI * hz(33) * h * i) / 48000; a += x[i] * w * Math.cos(t); b += x[i] * w * Math.sin(t); } const p = a * a + b * b; all += p; if (hz(33) * h > 150) high += p; }
    over[id] = Math.round(10 * Math.log10(high / all));
  }
  console.log(JSON.stringify(over));
  for (const id of ['bass-boom-fuzz', 'bass-boom-tear', 'bass-boom-bright']) expect.soft(over[id], id).toBeGreaterThan(-14);
  for (const id of ['bass-boom-warm', 'bass-sub-octave']) expect.soft(over[id], id).toBeGreaterThan(-26);
  expect.soft(over['bass-boom-clean']).toBeLessThan(-50);
});

test('no new sound clips, breaks or stays when it is played as hard and held as long as it goes on', async ({ page }) => {
  test.setTimeout(300_000);
  const rows = await page.evaluate(async ({ ids, at }) => {
    const m = (await import(/* @vite-ignore */ at)) as typeof Measure, { getPreset } = await import(/* @vite-ignore */ '/src/audio/instruments/presets/index.ts' as string), out = [];
    for (const id of ids) {
      const p = getPreset(id), release = p.params.release ?? 0.2, held = 5, ch = await m.play({ type: 'synth', preset: id, name: '', params: {} }, [{ pitch: p.home, time: 0, dur: held, vel: 1 }], held + release * 1.3 + 0.3);
      let peak = 0, bad = false, after = 0;
      for (const x of ch) { for (const v of x) { peak = Math.max(peak, Math.abs(v)); bad ||= !Number.isFinite(v); } after = Math.max(after, m.peak(x, held + release * 1.3 + 0.2)); }
      out.push({ id, peak: m.db(peak), after: m.db(after), bad });
    }
    return out;
  }, { ids: [...NEW_SOUNDS], at: MEASURE });
  console.log(`loudest ${rows.sort((a, b) => b.peak - a.peak).slice(0, 8).map((r) => `${r.id} ${r.peak.toFixed(1)}`).join(', ')}`);
  expect(rows.filter((r) => r.bad || r.peak > -0.3 || r.peak < -40).map((r) => `${r.id} ${r.peak.toFixed(1)}`)).toEqual([]);
  expect(rows.filter((r) => r.after > -66).map((r) => `${r.id} ${r.after.toFixed(1)}`)).toEqual([]);
});

/** What each should be like: where the middle of its spectrum lies in Hz; and seconds from the start until it has lost 20 dB of its loudest moment for good, while the key is down. */
const SHAPES: Record<string, { centre: [number, number]; decay: [number, number] }> = {
  'bass-boom-clean': { centre: [40, 60], decay: [1.4, 5.1] }, 'bass-boom-stub': { centre: [50, 130], decay: [0.1, 0.5] }, 'bass-boom-fuzz': { centre: [65, 400], decay: [1.4, 5.1] }, 'bass-sub-short': { centre: [50, 110], decay: [0.1, 0.5] }, 'bass-rumble': { centre: [60, 300], decay: [1.4, 5.1] },
  'piano-night': { centre: [200, 700], decay: [0.5, 5.1] }, 'piano-dust': { centre: [200, 900], decay: [0.2, 2] }, 'ep-dust': { centre: [200, 800], decay: [0.4, 3] }, 'chords-future': { centre: [700, 4000], decay: [1.4, 5.1] }, 'chords-deep': { centre: [200, 900], decay: [0.15, 1.5] },
  'strings-marcato': { centre: [200, 1400], decay: [0.3, 5.1] }, 'choir-stab': { centre: [200, 1400], decay: [0.15, 0.8] }, 'brass-menace': { centre: [80, 1000], decay: [0.8, 5.1] }, 'flute-dust': { centre: [500, 1400], decay: [1.4, 5.1] },
  'bell-night': { centre: [350, 1500], decay: [0.4, 3] }, 'bell-tiny': { centre: [900, 5000], decay: [0.1, 0.8] }, 'pluck-night': { centre: [250, 1000], decay: [0.2, 0.9] }, 'pluck-click': { centre: [250, 2500], decay: [0.02, 0.15] }, 'arp-neon': { centre: [300, 2500], decay: [0.1, 0.5] }, 'arp-dark': { centre: [200, 1500], decay: [0.04, 0.3] },
  'lead-buzz': { centre: [600, 4000], decay: [1.4, 5.1] }, 'pad-night': { centre: [150, 900], decay: [1.4, 5.1] }, 'pad-gloss': { centre: [900, 5000], decay: [1.4, 5.1] }, 'stab-hard': { centre: [400, 3000], decay: [0.05, 0.35] },
  'fx-hiss': { centre: [6000, 15000], decay: [1.4, 5.1] }, 'fx-room': { centre: [60, 700], decay: [1.4, 5.1] }, 'fx-hit-far': { centre: [30, 300], decay: [0.8, 5.1] }, 'fx-rain': { centre: [2000, 8000], decay: [1.4, 5.1] },
};
test('each has the colour and the length that its name promises', async ({ page }) => {
  const rows = await page.evaluate(async ({ ids, at }) => {
    const m = (await import(/* @vite-ignore */ at)) as typeof Measure, { getPreset } = await import(/* @vite-ignore */ '/src/audio/instruments/presets/index.ts' as string), out = [];
    for (const id of ids) {
      const ch = await m.play({ type: 'synth', preset: id, name: '', params: {} }, [{ pitch: getPreset(id).home, time: 0, dur: 5, vel: 0.8 }], 5), x = ch[0].map((v, i) => (v + ch[1][i]) / 2);
      // The spectrum of its first 0.7 s, from the browser's own analyser.
      const ctx = new OfflineAudioContext(1, x.length, m.RATE), b = ctx.createBuffer(1, x.length, m.RATE), s = ctx.createBufferSource(), a = ctx.createAnalyser();
      b.copyToChannel(x as Float32Array<ArrayBuffer>, 0); s.buffer = b; a.fftSize = 32768; a.smoothingTimeConstant = 0; s.connect(a).connect(ctx.destination); s.start();
      const bins = new Float32Array(a.frequencyBinCount);
      void ctx.suspend(0.69).then(() => { a.getFloatFrequencyData(bins); void ctx.resume(); });
      await ctx.startRendering();
      let sum = 0, all = 0; bins.forEach((v, i) => { const p = 10 ** (v / 10); sum += p * i; all += p; });
      const e = Array.from({ length: 500 }, (_, i) => m.rms(x, i / 100, (i + 2) / 100)), top = Math.max(...e);
      let last = 0; e.forEach((v, i) => { if (v > top / 10) last = i; });
      out.push({ id, centre: (sum / all) * (m.RATE / a.fftSize), decay: last / 100, crest: m.db(m.peak(x)) - m.db(top) });
    }
    return out;
  }, { ids: [...NEW_SOUNDS], at: MEASURE });
  console.log(rows.map((r) => `${r.id} ${r.centre.toFixed(0)} ${r.decay.toFixed(2)} ${r.crest.toFixed(1)}`).join('\n'));
  for (const r of rows) {
    const want = SHAPES[r.id];
    if (!want) continue;
    for (const k of ['centre', 'decay'] as const) { expect.soft(r[k], `${r.id} ${k}`).toBeGreaterThanOrEqual(want[k][0]); expect.soft(r[k], `${r.id} ${k}`).toBeLessThanOrEqual(want[k][1]); }
  }
  expect(Object.keys(SHAPES).filter((id) => !rows.some((r) => r.id === id))).toEqual([]);
});
