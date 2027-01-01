// The metronome while the metre changes, measured from what the running engine sends to the speakers.
import { expect, test } from '@playwright/test';

test('the click is accented on the first beat of every bar, through 4/4, 3/4 and 6/8', async ({ page }) => {
  await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300);
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ engine }, { renderArrangement }, mix, project, schema] = await Promise.all(['/src/audio/engine.ts', '/src/audio/arrange.ts', '/src/audio/mix.ts', '/src/state/project.ts', '/src/state/schema.ts'].map(load));
    const p0 = project.newProject(), part = (id: string, timeSig?: object) => ({ ...p0.sections[0], id, name: id, chords: [], notes: {}, bars: 2, repeat: 1, ...(timeSig ? { timeSig } : {}) });
    const p = schema.parseProject({ ...p0, bpm: 200, sections: [part('a'), part('b', { num: 3, den: 4 }), part('c', { num: 6, den: 8 })], playback: { ...p0.playback, drumsOn: false, humanize: false, loop: false }, master: { style: 'clean', volume: 1 } });
    const ctx: AudioContext = engine.ensure(), rate = ctx.sampleRate;
    const code = 'registerProcessor("tap", class extends AudioWorkletProcessor { process(i) { this.port.postMessage([currentFrame, i[0][0]?.slice() ?? new Float32Array(128)]); return true; } })';
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    const tap = new AudioWorkletNode(ctx, 'tap', { channelCount: 1, channelCountMode: 'explicit' }), got: [number, Float32Array][] = [];
    engine.analyser.connect(tap).connect(ctx.destination);
    tap.port.onmessage = (e) => { got.push(e.data); };
    /** Clicks heard from this place on: seconds after the first, and whether the pitch is that of an accent. */
    const listen = async (from: number, seconds: number, countIn: boolean) => {
      // What the last round left on its way must not count as a click of this one.
      await new Promise((ok) => { setTimeout(ok, 300); });
      got.length = 0;
      await engine.start(renderArrangement(p), { bpm: 200, humanize: false, metronome: true, countIn, loop: null, mix: mix.mixLevels(p), desk: mix.deskOf(p) }, from);
      await new Promise((ok) => { setTimeout(ok, seconds * 1000); });
      engine.stop();
      const first = got[0][0], x = new Float32Array(got[got.length - 1][0] - first + 128);
      for (const [at, block] of got) x.set(block, at - first);
      const power = (i: number, hz: number) => { let a = 0, b = 0; for (let k = 0; k < rate * 0.02; k++) { const w = (2 * Math.PI * hz * k) / rate; a += (x[i + k] ?? 0) * Math.cos(w); b += (x[i + k] ?? 0) * Math.sin(w); } return Math.hypot(a, b); };
      const hits: { at: number; accent: boolean }[] = [];
      for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > 0.02) { hits.push({ at: i / rate, accent: power(i, 1760) > power(i, 1175) }); i += Math.round(rate * 0.12); }
      return hits.map((h) => ({ at: h.at - hits[0].at, accent: h.accent }));
    };
    const whole = await listen(0, 7.1, false);
    // Two bars of 4/4 and one bar of 3/4 in: the count-in is one bar of the metre that is about to be heard.
    const counted = await listen(2 * 1920, 1.9, true);
    const inside = await listen(2 * 1920 + 480, 2.1, true);
    /** 7/8 in 3+2+2, with the height of each click. */
    const odd = schema.parseProject({ ...p, timeSig: { num: 7, den: 8, groups: [3, 2, 2] }, sections: [part('a')] });
    await new Promise((ok) => { setTimeout(ok, 300); });
    got.length = 0;
    await engine.start(renderArrangement(odd), { bpm: 100, humanize: false, metronome: true, countIn: false, loop: null, mix: mix.mixLevels(odd), desk: mix.deskOf(odd) }, 0);
    await new Promise((ok) => { setTimeout(ok, 2400); });
    engine.stop();
    const first = got[0][0], x = new Float32Array(got[got.length - 1][0] - first + 128), heights: number[] = [];
    for (const [at, block] of got) x.set(block, at - first);
    for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > 0.02) { let h = 0; for (let k = 0; k < rate * 0.02; k++) h = Math.max(h, Math.abs(x[i + k] ?? 0)); heights.push(h); i += Math.round(rate * 0.12); }
    return { whole, counted, inside, heights };
  });
  const marks = (l: { accent: boolean }[]) => l.map((h) => (h.accent ? '1' : '.')).join('');
  console.log(marks(r.whole), marks(r.counted), JSON.stringify(r.whole.map((h) => +h.at.toFixed(3))));
  // Two bars each of four beats, three beats, and two groups of three eighths.
  expect(marks(r.whole)).toBe('1...1...1..1..1.1.');
  const beat = 60 / 200, expected = [...Array.from({ length: 14 }, (_, i) => i * beat), ...Array.from({ length: 4 }, (_, i) => (14 + i * 1.5) * beat)];
  r.whole.forEach((h, i) => expect(Math.abs(h.at - expected[i]), `click ${i + 1}`).toBeLessThan(0.004));
  expect(marks(r.counted).slice(0, 5)).toBe('1..1.');
  // From the second beat of that bar: three beats and one more are counted, and the song goes on with its second beat.
  expect(marks(r.inside).slice(0, 7)).toBe('1..1..1');
  console.log(r.heights.map((h) => h.toFixed(2)).join(' '));
  const strong = Math.max(...r.heights);
  expect(r.heights.slice(0, 7).map((h) => (h > strong * 0.6 ? '+' : '.')).join('')).toBe('+..+.+.');
});
