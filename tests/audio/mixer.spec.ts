// What the mixer does to the sound, measured: routing, sends, buses, the order of effects, bouncing, and
// changes made while the song plays.
import { expect, test, type Page } from '@playwright/test';

// The app stops the engine when it opens its song, so wait until it has.
test.beforeEach(async ({ page }) => { await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ importAudio }, { encodeWav }, schema, project, daw, { renderArrangement }, { renderPcm }, mix, registry, mixer, bounce, { engine }, desk] = await Promise.all([
    '/src/audio/clips/buffers.ts', '/src/audio/wav.ts', '/src/state/schema.ts', '/src/state/project.ts', '/src/state/daw.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/fx/registry.ts', '/src/state/mixer.ts', '/src/features/mixer/bounce.ts', '/src/audio/engine.ts', '/src/audio/desk.ts'].map(load));
  const rate = 48000;
  const sound = async (name: string, seconds: number, l: (t: number, i: number) => number, r = l) => {
    const n = Math.round(rate * seconds), ch = [l, r].map((f) => Float32Array.from({ length: n }, (_, i) => f(i / rate, i)));
    return (await importAudio(await (await encodeWav(ch, rate, 24)).arrayBuffer(), name, 'audio/wav')).info;
  };
  /** Two audio tracks, t1 and t2, a clean master and `buses` named by their ids. */
  const song = (buses: string[] = [], over = {}) => {
    const p = project.newProject(), audio = ['t1', 't2'].map((id) => ({ ...project.newTrack('piano', id), id, kind: 'audio', volume: 1 }));
    return schema.parseProject({ ...p, bpm: 120, tracks: audio, sections: [{ ...p.sections[0], chords: [], notes: {}, bars: 2, repeat: 1 }], playback: { ...p.playback, drumsOn: false, humanize: false }, master: { style: 'clean', volume: 1 }, buses: buses.map((id) => ({ id, name: id, colour: 0, volume: 1, pan: 0, mute: false, solo: false })), ...over });
  };
  const render = async (p: never, o = {}) => (await renderPcm(renderArrangement(p), { bpm: 120, humanize: (p as { playback: { humanize: boolean } }).playback.humanize, mix: mix.mixLevels(p), sampleRate: rate, bits: 24, project: p, ...o })) as Float32Array[];
  const rms = (x: Float32Array, a: number, b: number) => { let s = 0; const i0 = Math.round(a * rate), i1 = Math.round(b * rate); for (let i = i0; i < i1; i++) s += x[i] * x[i]; return Math.sqrt(s / (i1 - i0)); };
  const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
  const tone = (hz = 440, a = 0.5) => (t: number) => a * Math.sin(2 * Math.PI * hz * t);
  /** Level of a render between one and one and a half seconds, against the tone at full level. */
  const level = async (p: never) => { const [l] = await render(p); return db(rms(l, 1, 1.5) / 0.35355); };
  /** The biggest difference between two renders, against the peak of the first. */
  const apart = (a: Float32Array[], b: Float32Array[], from = 0, to = Infinity) => { let d = 0, peak = 0; for (const c of [0, 1]) for (let i = Math.round(from * rate); i < Math.min(a[c].length, b[c].length, to * rate); i++) { d = Math.max(d, Math.abs(a[c][i] - b[c][i])); peak = Math.max(peak, Math.abs(a[c][i])); } return { diff: db(d / peak), peak: db(peak) }; };
  const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
  const opts = (p: never) => ({ bpm: 120, humanize: false, metronome: false, countIn: false, loop: null, mix: mix.mixLevels(p), desk: mix.deskOf(p) });
  Object.assign(window, { T: { sound, song, render, rms, db, rate, tone, level, apart, wait, opts, engine, m: mixer, project, mix, bounce, desk, arrange: renderArrangement, clip: daw.newClip, fx: registry.newInsert } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;
const near = (a: number, b: number, by = 0.1) => expect(Math.abs(a - b), `${a} should be ${b}`).toBeLessThan(by);

test('a channel goes through two buses, and sends leave before or after the fader', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m } = T, a = await T.sound('tone', 4, T.tone());
    const base = { ...T.song(['a', 'b', 'mute']), clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 0, length: 4 })] };
    const vol = T.project.setChannelVolume;
    const chain = m.setOutput(m.setOutput(vol(vol(base, 'a', 0.5), 'b', 0.25), 't1', 'a'), 'a', 'b');
    // Only the sends are heard: the channel itself goes to a bus that is muted.
    const quiet = m.setOutput(vol({ ...base, buses: base.buses.map((b: { id: string }) => ({ ...b, mute: b.id === 'mute' })) }, 't1', 0.25), 't1', 'mute');
    const muted = { ...quiet, tracks: quiet.tracks.map((t: object) => ({ ...t, mute: true })) };
    return {
      plain: await T.level(base), chain: await T.level(chain), none: await T.level(quiet),
      post: await T.level(m.addSend(quiet, 't1', 'a', 0.5, false)), pre: await T.level(m.addSend(quiet, 't1', 'a', 0.5, true)), mutedPre: await T.level(m.addSend(muted, 't1', 'a', 0.5, true)),
      both: await T.level(m.addSend(m.addSend(quiet, 't1', 'a', 0.5, true), 't1', 'b', 0.5, true)),
      refused: m.setOutput(chain, 'b', 'a') === chain,
    };
  });
  console.log(JSON.stringify(r));
  near(r.plain, 0); near(r.chain, -18.06);
  near(r.post, -18.06); near(r.pre, -6.02); near(r.both, 0);
  expect(r.none).toBeLessThan(-120); expect(r.mutedPre).toBeLessThan(-120);
  expect(r.refused).toBe(true);
});

test('removing a bus takes its sound away and undoing brings back every sample', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m } = T, { startHistory, change, undo } = await import(/* @vite-ignore */ '/src/state/history.ts' as string), a = await T.sound('tone', 4, T.tone());
    let p = { ...T.song(['a', 'b']), clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 0, length: 4 }), T.clip({ trackId: 't2', name: 'x', asset: a.id, start: 480, length: 2 })] };
    p = m.addInserts(m.addSend(m.setOutput(p, 't1', 'a'), 't2', 'a', 0.5, true), 'a', [T.fx('gain', { gain: -12 })]);
    p = m.addLane(p, 'a', 'volume');
    const before = await T.render(p), h = change(startHistory(p), m.removeBus(p, 'a'), {}, 0);
    const without = await T.render(h.present), back = await T.render(undo(h).present);
    return { bus: T.db(T.rms(before[0], 0.1, 0.4) / 0.35355), without: T.db(T.rms(without[0], 0.1, 0.4) / 0.35355), changed: T.apart(before, without).diff, back: T.apart(before, back).diff };
  });
  console.log(JSON.stringify(r));
  near(r.bus, -12); near(r.without, 0);
  expect(r.changed).toBeGreaterThan(-20);
  expect(r.back).toBeLessThan(-120);
});

test('the order of effects matters', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m } = T, a = await T.sound('tone', 4, T.tone());
    const p = m.addInserts({ ...T.song(), clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 0, length: 4 })] }, 't1', [{ ...T.fx('gain', { gain: 12 }), id: 'g' }, { ...T.fx('limiter', { ceiling: -6 }), id: 'l' }]);
    const peak = async (q: never) => { const [l] = await T.render(q); let v = 0; for (let i = 48000; i < 72000; i++) v = Math.max(v, Math.abs(l[i])); return T.db(v); };
    return { limitedLast: await peak(p), gainLast: await peak(m.moveInsert(p, 'l', 't1', 0)), bypassed: await peak(m.setInsertOn(m.setInsertOn(p, 'l', false), 'g', false)), onMaster: await peak(m.moveInsert(p, 'l', 'master', 0)) };
  });
  console.log(JSON.stringify(r));
  near(r.limitedLast, -6, 0.15); near(r.gainLast, 6, 0.3); near(r.bypassed, -6.02, 0.02); near(r.onMaster, -6, 0.15);
});

test('a bounced channel sounds like the channel', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m } = T, a = await T.sound('chirp', 3.5, (t: number) => 0.6 * Math.sin(2 * Math.PI * (120 * t + 260 * t * t)) * Math.exp(-0.4 * t), (t: number) => 0.4 * Math.sin(2 * Math.PI * 700 * t));
    const notes = [60, 64, 67, 72].map((pitch, i) => ({ id: `n${i}`, pitch, start: i * 900, dur: 960, vel: 100 }));
    const base = T.song(['a', 'b']);
    const p0 = { ...base, sections: [{ ...base.sections[0], chords: [{ id: 'c', root: 0, quality: '', beats: 8 }], notes: { t2: notes } }], playback: { ...base.playback, drumsOn: true, humanize: true, mix: { ...base.playback.mix, drums: 0.6 } } };
    const compare = async (p: { playback: object }, id: string) => {
      const { gain, ...done } = await T.bounce.bounceChannel(p, id, { sampleRate: 48000 }), q = m.placeBounce(p, id, { ...done, gain }, 'new');
      // Everything else is muted on both sides.
      const only = (s: { tracks: { id: string }[]; playback: { mute: object } }, keep: string) => ({ ...s, tracks: s.tracks.map((t) => (t.id === keep ? t : { ...t, mute: true })), playback: { ...s.playback, mute: { chords: keep !== 'chords', bass: keep !== 'bass', drums: keep !== 'drums' } } });
      const [x, y] = [await T.render(only(p as never, id)), await T.render(only(q, 'new'))];
      // The clip fades in over its first two milliseconds, and stops with the song.
      return { ...T.apart(x, y, 0.003, 3.99), whole: T.db(T.rms(x[0], 0, 4)), length: [T.arrange(p).total, T.arrange(q).total], gain, rings: done.rings };
    };
    // A recording with effects, turned to one side, quieter, through a bus and with a send before the fader.
    let audio = { ...p0, clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 240, length: 3 })] };
    audio = m.addInserts(audio, 't1', [T.fx('gain', { gain: 9 }), T.fx('compressor', { threshold: -30, ratio: 4 }), T.fx('limiter', { ceiling: 0 })]);
    audio = T.project.setChannelVolume(m.addSend(m.setOutput(m.setChannelPan(audio, 't1', 0.4), 't1', 'a'), 't1', 'b', 0.4, true), 't1', 0.5);
    // Piano notes: a mono sound, where pan follows another law.
    const piano = m.setChannelPan({ ...p0, tracks: p0.tracks.map((t: { id: string }) => (t.id === 't2' ? { ...t, kind: 'instrument', volume: 0.7 } : t)) }, 't2', -0.8);
    const loud = m.addInserts({ ...p0, clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 0, length: 3 })] }, 't1', [T.fx('gain', { gain: 20 })]);
    const reversed = await T.bounce.bounceChannel(T.song(), 't1').then(() => '', (e: Error) => e.message);
    return { audio: await compare(audio, 't1'), piano: await compare(piano, 't2'), pianoFx: await compare(m.addInserts(piano, 't2', [T.fx('reverb', { decay: 3 })]), 't2'), drums: await compare(p0, 'drums'), loud: await compare(loud, 't1'), empty: reversed };
  });
  console.log(JSON.stringify(r));
  for (const x of [r.audio, r.piano, r.pianoFx, r.drums, r.loud]) {
    expect(x.whole).toBeGreaterThan(-60);
    expect(x.diff).toBeLessThan(-60);
    expect(x.length[1]).toBe(x.length[0]);
  }
  expect(r.loud.gain).toBeGreaterThan(1.5); expect(r.pianoFx.rings).toBe(true);
  expect(r.empty).toMatch(/plays nothing/);
});

test('a channel whose effects were removed is the channel it was before', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const sides = async (change: boolean, held = false) => {
      const ctx = new OfflineAudioContext(2, 48000, 48000), p = T.m.setChannelPan(T.song(['a']), 't1', 0.7);
      const plain = { ...p, tracks: p.tracks.map((t: object) => ({ ...t, kind: 'instrument' })) }, wired = T.m.addSend(plain, 't1', 'a', 0, true);
      const desk = new T.desk.Desk(ctx, T.mix.deskOf(plain), T.mix.mixLevels(plain));
      desk.voices('t1');
      const src = ctx.createConstantSource(); src.start(); desk.out.connect(ctx.destination);
      if (change) { desk.apply(T.mix.deskOf(wired)); if (held) src.connect(desk.voices('t1')); desk.apply(T.mix.deskOf(plain)); }
      if (!held) src.connect(desk.voices('t1'));
      const b = await ctx.startRendering(); return [0, 1].map((c) => b.getChannelData(c)[40000]);
    };
    return { never: await sides(false), after: await sides(true), held: await sides(true, true) };
  });
  console.log(JSON.stringify(r));
  for (const c of [0, 1]) { expect(r.after[c]).toBeCloseTo(r.never[c], 4); expect(r.held[c]).toBeCloseTo(r.never[c], 4); }
});

test('everything can be changed while the song plays on', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m, engine, wait } = T, a = await T.sound('tone', 8, T.tone()), longer = (p: { sections: object[] }) => ({ ...p, sections: [{ ...p.sections[0], bars: 4 }] });
    let p = longer({ ...T.song(), clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 0, length: 8 })] } as never) as never;
    const buf = new Float32Array(1024), now = () => { engine.analyser.getFloatTimeDomainData(buf); return T.db(Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length) / 0.35355); };
    let lowest = 0;
    await engine.start(T.arrange(p), T.opts(p), 0);
    // The audio device takes its time on a busy machine.
    for (let n = 0; n < 100 && (engine.tick < 200 || now() < -1); n++) await wait(50);
    const step = async (q: unknown) => { p = q as never; engine.update(T.opts(p), T.arrange(p)); const until = performance.now() + 350; while (performance.now() < until) { lowest = Math.min(lowest, now()); await wait(8); } return now(); };
    const out: Record<string, number> = { start: now() }, ticks = [engine.tick];
    out.effect = await step(m.addInserts(p, 't1', [{ ...T.fx('gain', { gain: -6 }), id: 'g' }, { ...T.fx('eq3'), id: 'e' }]));
    out.turned = await step(m.setInsertParams(p, 'g', { gain: -12 })); ticks.push(engine.tick);
    out.bypassed = await step(m.setInsertOn(p, 'g', false));
    out.reordered = await step(m.setInsertOn(m.moveInsert(p, 'g', 't1', 2), 'g', true));
    const bus = { ...m.newBus(p), id: 'b', volume: 0.5 };
    out.bus = await step(m.setOutput(m.addBus(p, bus), 't1', 'b')); engine.levels('b'); ticks.push(engine.tick);
    out.panned = await step(m.setChannelPan(p, 'b', 1)); const lr = engine.levels('b');
    out.removed = await step(m.removeBus(p, 'b'));
    // A line on a send, taken away again in the middle of a slope, leaves the send at its own level.
    let q = m.setOutput(m.addSend(m.addBus(m.addBus(p, { ...bus, id: 's', volume: 1 }), { ...bus, id: 'm', mute: true }), 't1', 's', 1), 't1', 'm');
    q = m.addLane(q, 't1', 'send:s'); const lane = q.automation[0].id;
    q = m.addPoint(m.addPoint(q, lane, 0, 1), lane, 7680, 0);
    out.lane = await step(q); out.laneGone = await step(m.removeLane(q, lane)); ticks.push(engine.tick);
    const playing = engine.playing; engine.stop();
    return { ...out, lowest, ticks, playing, lr };
  });
  console.log(JSON.stringify(r));
  const o = r as unknown as Record<string, number>;
  near(o.start, 0, 0.3); near(o.effect, -6, 0.3); near(o.turned, -12, 0.3); near(o.bypassed, 0, 0.3); near(o.reordered, -12, 0.3); near(o.bus, -18, 0.4); near(o.removed, -12, 0.3);
  expect(r.lr.left).toBeLessThan(0.001); expect(r.lr.right).toBeGreaterThan(0.05);
  expect(o.lane).toBeLessThan(-12.5); near(o.laneGone, -12, 0.3);
  expect(r.playing).toBe(true);
  expect(r.ticks).toEqual([...r.ticks].sort((x, y) => x - y)); expect(new Set(r.ticks).size).toBe(4);
  // Never a hole: nothing went under the quietest setting by more than the moment of a change.
  expect(r.lowest).toBeGreaterThan(-30);
});

test('before and after in mastering changes what is heard at matched levels, and gives everything back', async ({ page }) => {
  test.setTimeout(120000);
  const project = {
    schemaVersion: 3, id: 'ab', name: 'Compare', tonic: 0, mode: 'major', genre: 'pop', mood: 'happy', complexity: 'standard', length: 4, bpm: 240, timeSig: { num: 4, den: 4 },
    tracks: [{ id: 't0', name: 'Lead', instrument: 'piano', volume: 0.8, pan: 0, mute: false, solo: false, clef: 'treble' }], playback: { loop: true },
    sections: [{ id: 's0', name: 'Verse', repeat: 1, bars: 4, chords: [], notes: { t0: Array.from({ length: 16 }, (_, i) => ({ id: `n${i}`, pitch: 60, start: i * 480, dur: 480, vel: 90 })) } }],
    activeSection: 0, notes: '', folder: '', favourite: false, createdAt: 1, updatedAt: Date.now(),
  };
  await page.evaluate((p) => {
    localStorage.clear();
    localStorage.setItem('stagewrite3:journal', JSON.stringify({ project: p, closing: true }));
    localStorage.setItem('stagewrite3:current', 'ab');
    localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', editor: 'mixer', inspectorOpen: true, split: 0.4 }));
  }, project);
  // The song that is open is saved on the way out; the seed has to come after that.
  const seed = await page.evaluate(() => ({ ...localStorage }));
  await page.addInitScript((s) => { if (sessionStorage.getItem('ab')) return; sessionStorage.setItem('ab', '1'); localStorage.clear(); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v as string); }, seed);
  await page.reload();
  await page.locator('.strip.master').getByRole('button', { name: 'Add an effect to Master' }).click();
  await page.getByRole('textbox', { name: 'Search effects' }).or(page.getByRole('searchbox', { name: 'Search effects' })).last().fill('gain');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Gain: .*Type a value/ }).click();
  await page.keyboard.type('-12');
  await page.keyboard.press('Enter');
  await page.locator('.mix-bar').getByText('Mastering').click();
  const view = page.locator('.mastering');
  await view.getByText('Clean', { exact: true }).click();
  await view.getByRole('button', { name: 'Measure the song' }).click();
  await view.getByRole('button', { name: 'Measure again' }).waitFor({ timeout: 60000 });
  await page.locator('.t-btn.play').click();
  /** Loudness of the last strip of the desk and of what this device plays, in dB. */
  const listen = async () => page.evaluate(async () => {
    const { engine } = await import(/* @vite-ignore */ '/src/audio/engine.ts' as string);
    await new Promise((ok) => { setTimeout(ok, 700); });
    let top = 0;
    for (const end = performance.now() + 2500; performance.now() < end;) { top = Math.max(top, engine.levels('master').peak); await new Promise((ok) => { setTimeout(ok, 15); }); }
    return { strip: 20 * Math.log10(top), monitor: 20 * Math.log10(engine.monitorLevel) };
  });
  const after = await listen();
  await view.getByText('Without chain').click();
  const before = await listen();
  await view.getByText('With chain', { exact: true }).click();
  const again = await listen();
  console.log('compare', JSON.stringify({ after, before, again }));
  expect(before.strip - after.strip).toBeGreaterThan(10);
  expect(before.strip - after.strip).toBeLessThan(14);
  expect(Math.abs(before.strip + before.monitor - after.strip - after.monitor)).toBeLessThan(2);
  // Peaks are read while it plays and the notes are humanized, so readings differ a little. The two states lie 12 dB apart.
  expect(Math.abs(again.strip - after.strip)).toBeLessThan(3);
  // Another range to play sends the real song to the engine, and the switch has to say so.
  await view.getByText('Without chain').click();
  await page.locator('.transport').getByText('Section', { exact: true }).click();
  const ranged = await listen();
  await expect(view.locator('[aria-checked="true"], [aria-pressed="true"]').filter({ hasText: 'With chain' })).toHaveCount(1);
  expect(Math.abs(ranged.strip - after.strip)).toBeLessThan(3);
  expect(ranged.monitor).toBeCloseTo(0, 3);
  await page.locator('.mix-bar').getByText('Channels').click();
  expect(await page.evaluate(async () => (await import(/* @vite-ignore */ '/src/audio/engine.ts' as string)).engine.monitorLevel)).toBeCloseTo(1, 3);
});

test('one channel moves the effect of another, in the song, in stems, in a bounce and live', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m, engine, wait } = T, tone = await T.sound('tone', 4, T.tone()), hit = await T.sound('hit', 4, (t: number) => (t >= 1 && t < 2 ? 0.5 * Math.sin(2 * Math.PI * 90 * t) : 0));
    let p = { ...T.song(), clips: [T.clip({ trackId: 't1', name: 'hit', asset: hit.id, start: 0, length: 4 }), T.clip({ trackId: 't2', name: 'tone', asset: tone.id, start: 0, length: 4 })] };
    p = m.addInserts(p, 't2', [{ ...T.fx('compressor', { threshold: -40, ratio: 20, attack: 1, release: 20 }), id: 'k' }]);
    const muted = (q: { tracks: { id: string }[] }) => ({ ...q, tracks: q.tracks.map((t) => (t.id === 't1' ? { ...t, mute: true } : t)) });
    const keyed = m.setInsertKey(p, 'k', 't1'), quietKey = muted(keyed);
    /** Level where the other channel is silent, and where it plays. */
    const two = (x: Float32Array) => [T.db(T.rms(x, 0.4, 0.9) / 0.35355), T.db(T.rms(x, 1.3, 1.9) / 0.35355)];
    const mute = await T.render(quietKey), own = await T.render(muted(p));
    const solo = await T.render({ ...keyed, tracks: keyed.tracks.map((t: { id: string }) => (t.id === 't2' ? { ...t, solo: true } : t)) });
    const faded = await T.render(m.setOutput({ ...T.project.setChannelVolume(keyed, 't1', 0) }, 't2', 'master'));
    // A key that comes late through its own effects: the channel it moves waits, so nothing shifts between them.
    const late = await T.render(m.addInserts(quietKey, 't1', [T.fx('overdrive', { mix: 0 })]));
    // A key that is itself a bus, fed by a channel that is not heard.
    let viaBus = m.addBus(p, { ...m.newBus(p), id: 'b', name: 'b' }); viaBus = m.setInsertKey(m.setOutput(viaBus, 't1', 'b'), 'k', 'b');
    const bus = await T.render({ ...viaBus, buses: viaBus.buses.map((b: object) => ({ ...b, mute: true })) });
    const load = (x: string) => import(/* @vite-ignore */ x), { stemsOf } = await load('/src/audio/stems.ts'), arr = T.arrange(keyed);
    const stem = stemsOf(keyed, arr, 'tracks', true).find((x: { name: string }) => x.name === 't2')!, stemPcm = await T.render(stem.project, { mix: stem.mix });
    const done = await T.bounce.bounceChannel(keyed, 't2', { sampleRate: 48000 }), bounced = await T.render(m.placeBounce(keyed, 't2', done, 'new'), {});
    const back = muted({ ...m.placeBounce(keyed, 't2', done, 'new') });
    // Live, muted all along, from before the hit into it.
    const buf = new Float32Array(1024), now = () => { engine.analyser.getFloatTimeDomainData(buf); return T.db(Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length) / 0.35355); };
    await engine.start(T.arrange(quietKey), T.opts(quietKey), 0);
    const at = async (tick: number) => { for (let n = 0; n < 400 && engine.tick < tick; n++) await wait(10); return now(); };
    const live = [await at(700), await at(1500)];
    // Its own sound again, while it plays.
    const p2 = m.setInsertKey(quietKey, 'k', null); engine.update(T.opts(p2), T.arrange(p2)); live.push(await at(2300)); engine.stop();
    return {
      mute: two(mute[0]), own: two(own[0]), solo: two(solo[0]), faded: two(faded[0]), bus: two(bus[0]), stem: two(stemPcm[0]), late: T.apart(mute, late, 0.01, 3.9), stemApart: T.apart(mute, stemPcm, 0.01, 3.9), bounceApart: T.apart(mute, await T.render(back), 0.01, 3.9), any: two(bounced[0]), live,
      loop: m.setInsertKey(m.addInserts(keyed, 't1', [{ ...T.fx('gate'), id: 'g' }]), 'g', 't2').strips.t1.inserts.at(-1).side ?? null, why: m.keyRefusal(m.addInserts(keyed, 't1', [{ ...T.fx('gate'), id: 'g' }]), 'g', 't2'),
    };
  });
  console.log(JSON.stringify(r));
  for (const x of [r.mute, r.solo, r.faded, r.bus, r.stem]) { near(x[0], 0, 0.2); expect(x[1]).toBeLessThan(-20); }
  near(r.own[0], r.own[1], 0.2);
  expect(r.late.diff).toBeLessThan(-80); expect(r.stemApart.diff).toBeLessThan(-80); expect(r.bounceApart.diff).toBeLessThan(-60);
  near(r.live[0], 0, 0.5); expect(r.live[1]).toBeLessThan(-20); near(r.live[2], r.own[0], 1);
  expect(r.loop).toBeNull(); expect(r.why).toBeTruthy();
});

test('a song plays on after the channel that moved an effect is deleted, and a bounce does not depend on what is soloed', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m, engine, wait } = T, tone = await T.sound('tone', 4, T.tone()), hit = await T.sound('hit', 4, (t: number) => (t >= 1 && t < 2 ? 0.5 * Math.sin(2 * Math.PI * 90 * t) : 0));
    let p = { ...T.song(), clips: [T.clip({ trackId: 't1', name: 'hit', asset: hit.id, start: 0, length: 4 }), T.clip({ trackId: 't2', name: 'tone', asset: tone.id, start: 0, length: 4 })] };
    p = m.addInserts(p, 't2', [{ ...T.fx('compressor', { threshold: -40, ratio: 20, attack: 1, release: 20 }), id: 'k' }]);
    const keyed = m.setInsertKey(p, 'k', 't1'), buf = new Float32Array(1024);
    const level = async () => { for (let n = 0; n < 400 && engine.tick < 700; n++) await wait(10); engine.analyser.getFloatTimeDomainData(buf); return T.db(Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length) / 0.35355); };
    const play = async (q: object) => { try { await engine.start(T.arrange(q), T.opts(q), 0); return await level(); } catch (e) { return String(e); } finally { engine.stop(); } };
    const before = await play(keyed), without = T.project.removeTrack(keyed, 't1'), after = [await play(without), await play(without)], back = await play(T.project.restoreTrack(without, keyed, 't1'));
    // The key is a bus, and something else is soloed while the channel is bounced.
    let viaBus = m.addBus(p, { ...m.newBus(p), id: 'b', name: 'b' }); viaBus = m.setInsertKey(m.setOutput(viaBus, 't1', 'b'), 'k', 'b');
    const done = await T.bounce.bounceChannel(T.project.toggleChannel(viaBus, 'bass', 'solo'), 't2', { sampleRate: 48000 }), placed = m.placeBounce(viaBus, 't2', done, 'new');
    const [l] = await T.render({ ...placed, tracks: placed.tracks.map((t: { id: string }) => (t.id === 't1' ? { ...t, mute: true } : t)) });
    return { before, after, back, bounced: [T.db(T.rms(l, 0.4, 0.9) / 0.35355), T.db(T.rms(l, 1.3, 1.9) / 0.35355)] };
  });
  console.log(JSON.stringify(r));
  // Without the other channel the effect hears its own sound again.
  near(r.before as number, 0, 0.5); near(r.back as number, 0, 0.5);
  for (const x of r.after) near(x as number, -31, 1);
  near(r.bounced[0], 0, 0.3); expect(r.bounced[1]).toBeLessThan(-20);
});

test('lighter playback changes what is played and never what is exported', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m, engine, wait } = T, q = await import(/* @vite-ignore */ '/src/audio/quality.ts' as string), a = await T.sound('tone', 4, T.tone(1000, 0.3));
    const p = m.addInserts({ ...T.song(), clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 0, length: 4 })] }, 't1', [T.fx('distortion', { drive: 30 }), T.fx('amp')]);
    const full = await T.render(p), buf = new Float32Array(1024), levels: number[] = [], late: number[] = [];
    let light: Float32Array[] = [];
    for (const detail of ['full', 'light']) {
      q.setQuality({ detail, buffer: detail === 'light' ? 'playback' : 'interactive' }); engine.reopen();
      if (detail === 'light') light = await T.render(p);
      await engine.start(T.arrange(p), T.opts(p), 0);
      for (let n = 0; n < 300 && engine.tick < 900; n++) await wait(10);
      engine.analyser.getFloatTimeDomainData(buf); levels.push(T.db(Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length))); late.push(engine.ctx.baseLatency); engine.stop();
    }
    q.setQuality({ detail: 'full', buffer: 'interactive' }); engine.reopen();
    return { same: full.every((c: Float32Array, k: number) => c.length === light[k].length && c.every((v, i) => v === light[k][i])), levels, late };
  });
  console.log(JSON.stringify(r));
  expect(r.same).toBe(true); expect(r.levels[0]).toBeGreaterThan(-40); near(r.levels[0], r.levels[1], 0.5);
  expect(r.late[1]).toBeGreaterThanOrEqual(r.late[0]);
});

test('a frozen channel sounds as before, does less work and leaves the export alone', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const load = (x: string) => import(/* @vite-ignore */ x), { m, engine, wait } = T;
    const [{ renderFreeze }, fz, live, { renderPcm }] = await Promise.all([load('/src/features/mixer/freeze.ts'), load('/src/state/freeze.ts'), load('/src/audio/frozen.ts'), load('/src/audio/renderAudio.ts')]);
    const a = await T.sound('chirp', 3.5, (t: number) => 0.6 * Math.sin(2 * Math.PI * (120 * t + 260 * t * t)) * Math.exp(-0.4 * t), (t: number) => 0.4 * Math.sin(2 * Math.PI * 700 * t));
    const notes = [60, 64, 67, 72].map((pitch, i) => ({ id: `n${i}`, pitch, start: i * 900, dur: 960, vel: 100 })), base = T.song(['a']);
    let p = { ...base, tracks: base.tracks.map((t: { id: string }) => (t.id === 't2' ? { ...t, kind: 'instrument', volume: 0.7 } : t)), clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 240, length: 3 })], sections: [{ ...base.sections[0], chords: [{ id: 'c', root: 0, quality: '', beats: 8 }], notes: { t2: notes } }], playback: { ...base.playback, drumsOn: true, humanize: true } };
    p = m.addInserts(p, 't1', [T.fx('gain', { gain: 14 }), T.fx('distortion', { drive: 12 }), T.fx('reverb', { decay: 1 })]);
    p = m.addSend(m.setChannelPan(m.setChannelPan(p, 't1', 0.4), 't2', -0.6), 't1', 'a', 0.4, false);
    const only = (s: { tracks: { id: string }[]; playback: object }, keep: string) => ({ ...s, tracks: s.tracks.map((t) => (t.id === keep ? t : { ...t, mute: true })), playback: { ...s.playback, mute: { chords: keep !== 'chords', bass: keep !== 'bass', drums: keep !== 'drums' } } });
    /** What the live path plays, rendered. */
    const played = async (q: never) => { const o = { ...(q as object), stereo: live.liveDesk(q).stereo, strips: live.liveDesk(q).strips, automation: live.liveDesk(q).lanes }; return renderPcm(live.liveArrangement(q), { bpm: 120, humanize: true, mix: live.liveMix(q), sampleRate: 48000, bits: 24, project: o }); };
    const out: Record<string, unknown> = {}; let all = p;
    for (const id of ['t1', 't2', 'chords', 'drums']) {
      const f = await renderFreeze(p, id, { sampleRate: 48000 }); all = fz.freeze(all, id, f);
      // Alone, against the render of the whole song's own humanising.
      const one = only(p, id), q = fz.freeze(one, id, f);
      out[id] = T.apart(await T.render(one, { whole: T.mix.mixLevels(p) }), await played(q as never), 0, 3.9).diff;
    }
    const before = await T.render(p), again = await T.render(p), after = await T.render(all), spec = live.liveDesk(all);
    await engine.start(live.liveArrangement(all), { ...T.opts(all), desk: spec, mix: live.liveMix(all) }, 0);
    for (let n = 0; n < 300 && engine.tick < 900; n++) await wait(10);
    const buf = new Float32Array(1024); engine.analyser.getFloatTimeDomainData(buf); const level = T.db(Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length)); engine.stop();
    return { ...out, exported: T.apart(before, after).diff, twice: T.apart(before, again).diff, effects: spec.strips.t1.inserts.length, notes: [...new Set(live.liveArrangement(all).notes.map((n: { channel: string }) => n.channel))], level };
  });
  console.log(JSON.stringify(r));
  const o = r as unknown as Record<string, number>;
  for (const id of ['t1', 't2', 'chords', 'drums']) expect(o[id], id).toBeLessThan(-70);
  expect(o.exported).toBeLessThan(-110); expect(o.effects).toBe(0); expect(r.notes).toEqual(['bass']); expect(o.level).toBeGreaterThan(-50);
});

test('an effect that had nothing to do for long still follows the channel that moves it', async ({ page }) => {
  const level = await inPage(page, async (T) => {
    const { m } = T, long = await T.sound('long', 12, T.tone(90)), late = await T.sound('late', 2, T.tone()), base = T.song();
    let p = { ...base, sections: [{ ...base.sections[0], bars: 6 }], tracks: base.tracks.map((t: { id: string }) => (t.id === 't1' ? { ...t, mute: true } : t)), clips: [T.clip({ trackId: 't1', name: 'long', asset: long.id, start: 8640, length: 3 }), T.clip({ trackId: 't2', name: 'late', asset: late.id, start: 9600, length: 2 })] };
    p = m.setInsertKey(m.addInserts(p, 't2', [{ ...T.fx('compressor', { threshold: -40, ratio: 20, attack: 200 }), id: 'k' }]), 'k', 't1');
    const [l] = await T.render(p); return T.db(T.rms(l, 10.01, 10.04) / 0.35355);
  });
  // The other channel began after nine seconds of silence, and one second later the slow attack is over.
  expect(level).toBeLessThan(-20);
});

test('the input of a channel is turned up, down and over before its effects', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { m } = T, a = await T.sound('tone', 4, T.tone(440, 0.1));
    const clip = (trackId: string) => T.clip({ trackId, name: 'x', asset: a.id, start: 0, length: 4 });
    const one = { ...T.song(), clips: [clip('t1')] }, two = { ...T.song(), clips: [clip('t1'), clip('t2')] };
    // Two levels that a limiter both holds at -6 dB: only a level after it would be heard.
    const held = m.addInserts(one, 't1', [T.fx('limiter', { ceiling: -6 })]);
    const [plain] = await T.render(one), [over] = await T.render(m.setInput(one, 't1', { invert: true }));
    let same = 0;
    for (let i = 0; i < plain.length; i++) same = Math.max(same, Math.abs(plain[i] + over[i]));
    return {
      base: await T.level(one), up: await T.level(m.setInput(one, 't1', { trim: 6 })), down: await T.level(m.setInput(one, 't1', { trim: -12 })),
      held: await T.level(m.setInput(held, 't1', { trim: 16 })), pushed: await T.level(m.setInput(held, 't1', { trim: 20 })),
      sum: await T.level(two), gone: await T.level(m.setInput(two, 't2', { invert: true })), same,
      cleared: JSON.stringify(m.setInput(m.setInput(one, 't1', { trim: 6, invert: true }), 't1', { trim: 0, invert: false }).strips.t1),
    };
  });
  console.log(JSON.stringify(r));
  near(r.up - r.base, 6); near(r.down - r.base, -12);
  near(r.pushed - r.held, 0);
  near(r.sum - r.base, 6.02); expect(r.gone).toBeLessThan(-120); expect(r.same).toBeLessThan(1e-6);
  expect(r.cleared).toBe('{"inserts":[],"sends":[],"output":"master"}');
});

test('a page that is held up does not play a recording twice when it goes on', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const { engine, wait } = T, a = await T.sound('tone', 8, T.tone()), song = T.song();
    const p = { ...song, sections: [{ ...song.sections[0], bars: 4 }], clips: [T.clip({ trackId: 't1', name: 'x', asset: a.id, start: 0, length: 8 })] } as never;
    const peak = () => { const b = new Float32Array(engine.analyser.fftSize); engine.analyser.getFloatTimeDomainData(b); return b.reduce((m, v) => Math.max(m, Math.abs(v)), 0); };
    await engine.start(T.arrange(p), T.opts(p), 0);
    engine.analyser.fftSize = 32768;
    for (let n = 0; n < 100 && engine.tick < 800; n++) await wait(50);
    await wait(700);
    const before = peak(), highest: number[] = [];
    for (let k = 0; k < 3; k++) { const until = performance.now() + 900; while (performance.now() < until); await wait(450); highest.push(peak()); }
    const playing = engine.playing; engine.stop();
    return { before, highest, playing };
  });
  console.log(JSON.stringify(r));
  expect(r.playing).toBe(true); expect(r.before).toBeGreaterThan(0.1);
  for (const x of r.highest) expect(Math.abs(20 * Math.log10(x / r.before))).toBeLessThan(0.3);
});
