// Automation that is played in by hand, measured. A hand moves controls while the engine plays; what it did is
// written down here as well, and the exported sound is held against that.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ importAudio }, { encodeWav }, schema, project, daw, { renderArrangement }, { renderPcm }, mix, registry, mixer, { engine }, desk, hands, types] = await Promise.all([
    '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/fx/registry.ts', '/src/state/mixer.ts', '/src/audio/engine.ts', '/src/audio/desk.ts', '/src/features/mixer/useAutomation.ts', '/src/audio/fx/types.ts'].map(load));
  const rate = 48000;
  /** The same number all along on both sides, so that what comes out is the level itself. */
  const flat = async (seconds: number) => { const ch = [0, 1].map(() => new Float32Array(Math.round(rate * seconds)).fill(0.5)); return (await importAudio(await (await encodeWav(ch, rate, 24)).arrayBuffer(), 'flat', 'audio/wav')).info; };
  const song = (over = {}) => {
    const p = project.newProject(), audio = [{ ...project.newTrack('piano', 't1'), id: 't1', kind: 'audio', volume: 0.8 }];
    return schema.parseProject({ ...p, bpm: 120, tracks: audio, sections: [{ ...p.sections[0], chords: [], notes: {}, bars: 4, repeat: 1 }], playback: { ...p.playback, drumsOn: false, humanize: false }, master: { style: 'clean', volume: 1 }, buses: ['a'].map((id) => ({ id, name: id, colour: 0, volume: 1, pan: 0, mute: false, solo: false })), ...over });
  };
  const render = async (p: never) => (await renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mix.mixLevels(p), sampleRate: rate, bits: 24, project: p })) as Float32Array[];
  const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
  const opts = (p: never) => ({ bpm: 120, humanize: false, metronome: false, countIn: false, loop: null, mix: mix.mixLevels(p), desk: mix.deskOf(p) });
  Object.assign(window, { T: { flat, song, render, wait, opts, engine, rate, m: mixer, mix, desk, hands, arrange: renderArrangement, clip: daw.newClip, fx: registry.newInsert, effectOf: registry.effectOf, fromUnit: types.fromUnit } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('the export plays what the hand did, for a fader, a pan, a send and an effect, and nothing else changes', async ({ page }) => {
  test.setTimeout(90_000);
  const r = await inPage(page, async (T) => {
    const { engine, hands, m } = T, a = await T.flat(9);
    const base = { ...T.song(), clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 0, length: 9 })] };
    /** Ride one control for a while, note where the hand was, and compare with the export. */
    const ride = async (start: object, channel: string, target: string, heard: (l: number, r: number) => number, level: (v: number) => number) => {
      let song = start, steps = 0;
      const api = { current: () => song, update: (fn: (p: object) => object) => { const next = fn(song); if (next !== song) steps++; song = next; return song; } };
      hands.setMode(api, 'all', 'touch');
      await engine.start(T.arrange(song), T.opts(song), 0);
      while (engine.tick < 960) await T.wait(5);
      const did: [number, number][] = [], from = engine.tick;
      for (;;) {
        const tick = engine.tick, x = (tick - from) / 3840;
        if (x > 1) break;
        const v = 0.45 + 0.35 * Math.cos(x * 11) * (1 - x * 0.4);
        did.push([tick, v]);
        if (!hands.moveControl(api, channel, target, v)) throw new Error('not taken');
        await T.wait(12);
      }
      const last = engine.tick;
      hands.letGoOf(channel, target);
      await T.wait(400);
      engine.stop();
      const line = m.laneOf(song, channel, target), [l, rr] = await T.render(song), [bl, br] = await T.render(start);
      // Ticks are 1/960 of a second here. The end of each move is what counts; between two there is a straight line.
      const at = (tick: number, late: number) => { const i = Math.round((tick / 960 + late) * T.rate); return heard(l[i], rr[i]); };
      const off = (late: number) => { let n = 0; for (const [tick, v] of did) if (tick > from + 40 && tick < last - 40) n = Math.max(n, Math.abs(level(v) - at(tick, late))); return n; };
      // Effects smooth their controls, live and in an export alike, and so follow a few milliseconds behind.
      const all = Array.from({ length: 31 }, (_, k) => k / 1000).map(off), worst = Math.min(...all), late = all.indexOf(worst), raw = all[0];
      let outside = 0; const n0 = Math.round(((from - 12) / 960) * T.rate), n1 = Math.round(((last + 260) / 960) * T.rate);
      for (let i = 0; i < l.length; i++) if (i < n0 || i > n1) outside = Math.max(outside, Math.abs(l[i] - bl[i]), Math.abs(rr[i] - br[i]));
      let step = 0; for (let i = Math.round(0.1 * T.rate); i < 8 * T.rate; i++) step = Math.max(step, Math.abs(l[i] - l[i - 1]), Math.abs(rr[i] - rr[i - 1]));
      return { worst, late, raw, outside, step, moves: did.length, points: line.points.length, steps };
    };
    const db = (v: number) => 20 * Math.log10(Math.max(1e-6, v));
    // A clean gain on a stereo channel: what comes out is the number that went in, times the level.
    const fader = await ride(base, 't1', 'volume', (l) => db(l / 0.5), db);
    const pan = await ride(base, 't1', 'pan', (l, x) => x - l, (v) => { const p = v * 2 - 1, g = 0.4, s = Math.sin((p <= 0 ? p + 1 : p) * Math.PI / 2), c = Math.cos((p <= 0 ? p + 1 : p) * Math.PI / 2); return p <= 0 ? g * s - (g + g * c) : (g + g * s) - g * c; });
    // Only the send is heard: the bus is clean, and the channel itself adds its own level.
    const send = await ride(m.addSend(base, 't1', 'a', 0.5, false), 't1', 'send:a', (l) => l, (v) => 0.4 * (1 + v));
    const insert = T.fx('gain'), def = T.effectOf('gain').params.find((d: { id: string }) => d.id === 'gain');
    const effect = await ride(m.addInserts(base, 't1', [insert]), 't1', `fx:${insert.id}:gain`, (l) => db(l / 0.4), (v) => T.fromUnit(def, v));
    return { fader, pan, send, effect };
  });
  console.log(JSON.stringify(r));
  // In decibels for the levels, and in parts of full level for the others.
  expect(r.fader.raw).toBeLessThan(0.4); expect(r.pan.raw).toBeLessThan(0.02); expect(r.send.raw).toBeLessThan(0.02);
  // Half a hundredth of the 60 dB that this knob covers is 0.3 dB.
  expect(r.effect.worst).toBeLessThan(0.45); expect(r.effect.late).toBeLessThan(15);
  for (const x of Object.values(r)) {
    expect(x.steps).toBe(1); expect(x.outside).toBeLessThan(1e-4); expect(x.step).toBeLessThan(0.02);
    expect(x.moves).toBeGreaterThan(80); expect(x.points).toBeLessThan(x.moves / 2);
  }
});

test('taking a fader, drawing a line and letting go make no burst and no gap', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const run = async (channel: 't1' | 'master', steps: [number, (d: { hold: (c: string, t: string, v: number) => void; letGo: (c: string, t: string) => void; apply: (s: object) => void; setMix: (m: object) => void; prime: (tick: number, time: number) => void }, now: number) => void][]) => {
      const ctx = new OfflineAudioContext(2, T.rate * 2, T.rate), p = { ...T.song(), master: { style: 'clean', volume: channel === 'master' ? 0.2 : 1 } };
      p.tracks[0].volume = channel === 'master' ? 1 : 0.2;
      const d = new T.desk.Desk(ctx, T.mix.deskOf(p), T.mix.mixLevels(p));
      d.out.connect(ctx.destination);
      const s = ctx.createConstantSource(); s.connect(d.stereo('t1')); s.start();
      for (const [at, fn] of steps) void ctx.suspend(at).then(() => { fn(d, ctx.currentTime); return ctx.resume(); });
      const x = (await ctx.startRendering()).getChannelData(0);
      let top = 0, low = 9, step = 0; for (let i = 0.2 * T.rate; i < x.length; i++) { top = Math.max(top, x[i]); low = Math.min(low, x[i]); step = Math.max(step, Math.abs(x[i] - x[i - 1])); }
      return { top, low, step, end: x[x.length - 1] };
    };
    const withLine = (() => { const p = T.song(); p.tracks[0].volume = 0.2; const q = T.m.addLane(p, 't1', 'volume'); return { desk: T.mix.deskOf(q), mix: T.mix.mixLevels(q), plain: T.mix.deskOf(p), was: T.mix.mixLevels(p) }; })();
    return {
      hand: await run('t1', [[0.5, (d) => d.hold('t1', 'volume', 0.2)], [0.8, (d) => d.hold('t1', 'volume', 0.25)], [1.2, (d) => d.letGo('t1', 'volume')]]),
      master: await run('master', [[0.5, (d) => d.hold('master', 'volume', 0.2)], [0.8, (d) => d.hold('master', 'volume', 0.25)], [1.2, (d) => d.letGo('master', 'volume')]]),
      line: await run('t1', [[0.5, (d, now) => { d.setMix(withLine.mix); d.apply(withLine.desk); d.prime(0, now + 0.005); }], [1.2, (d) => { d.setMix(withLine.was); d.apply(withLine.plain); }]]),
    };
  });
  console.log(JSON.stringify(r));
  for (const x of Object.values(r)) { expect(x.top).toBeLessThan(0.2505); expect(x.low).toBeGreaterThan(0.1995); expect(x.step).toBeLessThan(0.002); expect(x.end).toBeCloseTo(0.2, 3); }
});
