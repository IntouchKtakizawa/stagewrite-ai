// The meters and the ways to listen, against known signals: what they read, what reaches this device, and
// that nothing of it reaches the song or an export.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ engine }, project, schema, mix, { renderArrangement }, { renderPcm }, { LoudnessRun }, reference, monitor, { encodeWav }, meters] = await Promise.all([
    '/src/audio/engine.ts', '/src/state/project.ts', '/src/state/schema.ts', '/src/audio/mix.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/metering/steps.ts', '/src/features/meters/reference.ts', '/src/features/meters/monitor.ts', '/src/audio/wav.ts', '/src/features/band/meters.ts'].map(load));
  const p0 = project.newProject(), ids = Array.from({ length: 24 }, (_, i) => `t${i}`);
  const song = schema.parseProject({ ...p0, bpm: 120, tracks: ids.map((id) => ({ ...project.newTrack('piano', id), id, volume: 1 })), sections: [{ ...p0.sections[0], chords: [], notes: { t0: [{ id: 'n', pitch: 60, start: 0, dur: 960, vel: 90 }] }, bars: 1, repeat: 1 }], playback: { ...p0.playback, drumsOn: false, humanize: false }, master: { style: 'clean', volume: 1 } });
  const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
  const ctx = engine.ensure();
  await ctx.resume();
  engine.update({ desk: mix.deskOf(song), mix: mix.mixLevels(song) }, renderArrangement(song));
  engine.setMix(mix.mixLevels(song));
  engine.setMonitor(1);
  /** A tone into a channel: `right` is what the right side is times the left. Returns its end. */
  const tone = (channel: string, amp: number, right = 1, hz = 1000) => {
    const o = ctx.createOscillator(), m = ctx.createChannelMerger(2), l = ctx.createGain(), r = ctx.createGain();
    o.frequency.value = hz; l.gain.value = amp; r.gain.value = amp * right;
    o.connect(l).connect(m, 0, 0); o.connect(r).connect(m, 0, 1); m.connect(engine.channelInput(channel)); o.start();
    return () => { o.stop(); m.disconnect(); };
  };
  /** What this device plays, after everything. */
  const split = ctx.createChannelSplitter(2), ears = [0, 1].map((c) => { const a = ctx.createAnalyser(); a.fftSize = 4096; split.connect(a, c); return a; });
  // A splitter gives one-sided sound to the left only; a speaker does not.
  const both = ctx.createGain(); both.channelCount = 2; both.channelCountMode = 'explicit';
  engine.monitor.connect(both).connect(split);
  const db = (x: number) => 20 * Math.log10(Math.max(1e-6, x));
  const hear = async () => { await wait(350); return ears.map((a) => { const x = new Float32Array(4096); a.getFloatTimeDomainData(x); return db(Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length) * Math.SQRT2); }); };
  const render = async () => (await renderPcm(renderArrangement(song), { bpm: 120, humanize: false, mix: mix.mixLevels(song), sampleRate: 48000, bits: 24, project: song })) as Float32Array[];
  Object.assign(window, { T: { engine, song, wait, tone, hear, db, render, LoudnessRun, reference, monitor, encodeWav, meters, ids } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>): Promise<R> => page.evaluate(`(${fn})(window.T)`) as Promise<R>;
const near = (got: number, want: number, by: number) => expect(Math.abs(got - want), `${got} against ${want}`).toBeLessThanOrEqual(by);

test('a channel shows its peak, its average and both sides, and a late frame misses nothing', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { engine, tone, wait, db } = T;
    const end = tone('t0', 0.5, 0.25);
    engine.levels('t0');
    await wait(400);
    const a = engine.levels('t0');
    end();
    await wait(300);
    // A single loud sample, looked for 55 ms later.
    const ctx = engine.ctx, b = ctx.createBuffer(1, 1, ctx.sampleRate), s = ctx.createBufferSource();
    b.getChannelData(0)[0] = 0.8; s.buffer = b; s.connect(engine.channelInput('t0'));
    const at = ctx.currentTime + 0.05; s.start(at);
    while (ctx.currentTime < at + 0.055) await wait(1);
    const since = ctx.currentTime - at, short = engine.levels('t0').peak, long = engine.levels('t0', since + 0.02).peak;
    return { left: db(a.left), right: db(a.right), rmsL: db(Math.sqrt(a.powerL)), rmsR: db(Math.sqrt(a.powerR)), short, long };
  });
  console.log(JSON.stringify(r));
  // Stereo sound in the middle passes the panner as it is.
  near(r.left, -6.02, 0.1); near(r.right, -18.06, 0.1); near(r.rmsL, r.left - 3.01, 0.1); near(r.rmsR, r.right - 3.01, 0.1);
  expect(r.short).toBeLessThan(0.01); expect(r.long).toBeGreaterThan(0.5);
});

test('loudness, true peak, correlation and spectrum read known tones from the audio thread', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { engine, tone, wait, LoudnessRun } = T;
    const read = async (amp: number, right: number, ms: number, hz = 1000) => {
      const end = tone('t0', amp, right, hz);
      await wait(300);
      const run = new LoudnessRun(); let shown = 0, failed = false;
      const off = engine.listenMaster({ step: (s: never) => run.add(s), pairs: () => { shown++; }, failed: () => { failed = true; } });
      // Read as often as the panel does, because every reading leans on the ones before.
      const bins = new Float32Array(4096); let got = { hertz: 0 };
      for (const until = performance.now() + ms; performance.now() < until; await wait(30)) got = engine.spectrum(bins);
      const top = bins.indexOf(Math.max(...bins));
      off(); end();
      await wait(200);
      return { ...run.read(), shown, failed, hz: top * got.hertz, level: bins[top], idle: engine.spectrum(bins) };
    };
    return { same: await read(10 ** (-23 / 20), 1, 4500), against: await read(0.1, -1, 1500, 3000), left: await read(0.1, 0, 1500) };
  });
  console.log(JSON.stringify(r));
  const { same, against, left } = r;
  // EBU Tech 3341, case 1: a stereo tone of -23 dBFS reads -23 LUFS on all three.
  near(same.momentary, -23, 0.1); near(same.shortTerm, -23, 0.1); near(same.integrated, -23, 0.1); near(same.truePeak, -23, 0.2);
  near(same.correlation!, 1, 0.001); near(against.correlation!, -1, 0.001); expect(left.correlation).toBe(0);
  // Sides that cancel each other are as loud as ever to the meter, and stand in the spectrum.
  near(against.hz, 3000, 12); near(against.level, -20, 1.5); near(same.hz, 1000, 12); near(same.level, -23, 1.5);
  expect(same.failed).toBe(false); expect(same.shown).toBeGreaterThan(100); expect(same.idle).toBeNull();
});

test('dim and mono change this device only: not the meters, and not one sample of an export', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { engine, tone, hear, monitor, render, wait, db } = T;
    const plain = await render(), end = tone('t0', 0.5, -1), out: Record<string, number[]> = {};
    engine.levels('master');
    out.plain = await hear();
    monitor.setMonitoring({ dim: true }); out.dim = await hear();
    monitor.setMonitoring({ dim: false, mono: true }); out.mono = await hear();
    const meter = db(engine.levels('master').peak), other = await render();
    end(); const one = tone('t0', 0.5, 0); await wait(100); out.single = await hear(); one();
    monitor.setMonitoring({ mono: false });
    return { out, meter, same: plain.every((x: Float32Array, c: number) => x.length === other[c].length && x.every((v, i) => v === other[c][i])), length: plain[0].length, loud: Math.max(...plain[0].slice(0, 48000)) };
  });
  console.log(JSON.stringify(r));
  const { out } = r;
  for (const c of [0, 1]) { near(out.plain[c], -6, 0.2); near(out.dim[c], -26, 0.3); expect(out.mono[c]).toBeLessThan(-80); near(out.single[c], -12, 0.2); }
  near(r.meter, -6, 0.2);
  expect(r.same).toBe(true); expect(r.length).toBeGreaterThan(48000); expect(r.loud).toBeGreaterThan(0.01);
});

test('a reference plays in place of the song at the same loudness, and never enters an export', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { engine, tone, hear, reference, encodeWav, render, wait } = T;
    const plain = await render(), wave = Float32Array.from({ length: 48000 * 4 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 48000));
    await reference.loadReference(new File([await encodeWav([wave, wave], 48000, 24)], 'Loud.wav', { type: 'audio/wav' }));
    const { file, message } = reference.getReference(), end = tone('t0', 0.05);
    reference.songMeasures(-26.02);
    const out: Record<string, number[]> = { song: await hear() };
    reference.hearReference(true); out.matched = await hear();
    const place = reference.referencePlace(), other = await render();
    reference.setMatch(false); out.own = await hear();
    reference.hearReference(false); out.back = await hear();
    reference.setMatch(true); reference.songMeasures(0); out.quieter = await hear();
    reference.songMeasures(-26.02); reference.hearReference(true); reference.leaveReference(); out.left = await hear();
    await reference.loadReference(new File(['no sound'], 'x.wav')); const bad = reference.getReference();
    reference.hearReference(true); engine.reopen(); await wait(100);
    const after = reference.getReference().on; end();
    return { out, lufs: file.integrated, peak: file.truePeak, message, place, bad: bad.message, kept: bad.file?.name, after, same: plain.every((x: Float32Array, c: number) => x.every((v, i) => v === other[c][i])) };
  });
  console.log(JSON.stringify(r));
  const { out } = r;
  near(r.lufs, -6.02, 0.1); near(r.peak, -6.02, 0.1); expect(r.message).toBe('');
  near(out.song[0], -26, 0.2); near(out.matched[0], -26, 0.3); near(out.own[0], -6, 0.2); near(out.back[0], -26, 0.2);
  // A song that is louder than the reference is turned down instead.
  near(out.quieter[0], -32, 0.3); near(out.left[0], -26, 0.2);
  expect(r.place).toBeGreaterThan(0.1); expect(r.bad).toContain('could not be read'); expect(r.kept).toBe('Loud'); expect(r.after).toBe(false); expect(r.same).toBe(true);
});

test('meters cost little, and nothing once nobody looks', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { engine, meters, ids, wait } = T, desk = () => engine.player.desk, before = desk().metered as string[], all = [...ids, 'master'];
    for (const id of ids) engine.channelInput(id);
    const offs = all.map((id: string) => meters.watchLevel(id));
    const spent: number[] = [];
    for (let n = 0; n < 200; n++) { const now: number = await new Promise((ok) => { requestAnimationFrame(ok); }), a = performance.now(); for (let k = 0; k < 20; k++) for (const id of all) engine.levels(id, 0.02); for (const id of all) meters.readLevel(id, now); spent.push((performance.now() - a) / 21); }
    const during = desk().metered.length, x = meters.readLevel('t0', 1e9), y = meters.readLevel('t0', 1e9);
    offs.forEach((off: () => void) => off()); await wait(50);
    spent.sort((a, b) => a - b);
    return { before, during, after: desk().metered, median: spent[100], most: spent[190], once: x === y };
  });
  console.log(JSON.stringify(r));
  expect(r.during).toBe(25); expect(r.after.filter((id) => !r.before.includes(id))).toEqual([]); expect(r.once).toBe(true);
  // Of the 16.7 ms that a frame has.
  expect(r.median).toBeLessThan(2);
});
