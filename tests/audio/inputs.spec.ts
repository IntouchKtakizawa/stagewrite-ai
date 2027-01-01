// Several tracks from one input, what is heard of it and how late, measured in samples. The input is a stream made
// in the page, with other clicks on its left than on its right. No microphone and no interface is involved.
import { expect, test, type Page } from '@playwright/test';

const BARE = `<!doctype html><script type="module">import r from '/@react-refresh'; r.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true;</script>`;
const open = async (page: Page) => { await page.goto('/bare.html'); await page.evaluate(setup); };
test.beforeEach(async ({ page }) => { await page.route('**/bare.html', (r) => r.fulfill({ contentType: 'text/html', body: BARE })); await open(page); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ loadAsset }, schema, project, { renderArrangement }, mix, { engine }, rec, { tempoOf }, studio, assets] = await Promise.all([
    load('/src/audio/clips/buffers.ts'), load('/src/state/schema.ts'), load('/src/state/project.ts'), load('/src/audio/arrange.ts'), load('/src/audio/mix.ts'), load('/src/audio/engine.ts'),
    load('/src/app/recording.ts'), load('/src/music/tempo.ts'), load('/src/app/studio.tsx'), load('/src/state/assets.ts')]);
  const rate = 48000, wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
  const p0 = project.newProject(), track = (id: string) => ({ ...project.newTrack('piano', id), id, kind: 'audio', volume: 1 });
  const limiter = { id: 'lim', type: 'limiter', on: true, params: { gain: 0, ceiling: 0 } }, eq = { id: 'eq', type: 'eq3', on: true, params: { low: 0, mid: 0, high: 0 } };
  let edits = 0, song = schema.parseProject({ ...p0, bpm: 120, tracks: [track('vox'), track('guitar')], sections: [{ ...p0.sections[0], chords: [], notes: {}, bars: 4, repeat: 1 }], playback: { ...p0.playback, drumsOn: false }, master: { style: 'classic', volume: 1 }, strips: { vox: { inserts: [eq, limiter], sends: [], output: 'master', trim: 6 } } });
  const toasts: string[] = [], ctx: AudioContext = engine.ensure();
  /** Clicks on every quarter second: this loud on the left and on the right. One number makes a device with one channel. */
  const plug = (...heights: number[]) => {
    const b = ctx.createBuffer(heights.length, rate, rate), s = ctx.createBufferSource(), dest = new MediaStreamAudioDestinationNode(ctx, { channelCount: heights.length, channelCountMode: 'explicit' });
    heights.forEach((h, c) => { for (let k = 0; k < 4; k++) for (let i = 0; i < 24; i++) b.getChannelData(c)[k * 12000 + i] = h; });
    s.buffer = b; s.loop = true; s.connect(dest); s.start();
    rec.feedRecorder(dest.stream);
    return { source: s, stream: dest.stream, stop: () => s.stop() };
  };
  rec.connectRecorder({
    api: { current: () => song, update: (fn: (p: unknown) => unknown) => { const was = song; song = fn(song); if (song !== was) { edits++; rec.followSong(song); } } }, toast: (m: string) => toasts.push(m), halt: () => engine.stop(),
    join: () => {}, leave: () => {},
    begin: async (from: number, r: unknown) => (await engine.start({ ...renderArrangement(song), clips: rec.heardMeanwhile(song, r) }, { bpm: 120, tempo: tempoOf(song), desk: mix.deskOf(song), humanize: false, metronome: false, countIn: false, open: true, loop: null, mix: mix.mixLevels(song) }, from)).started,
  });
  const play = (from: number) => engine.start(renderArrangement(song), { bpm: 120, tempo: tempoOf(song), desk: mix.deskOf(song), humanize: false, metronome: false, countIn: false, loop: null, mix: mix.mixLevels(song) }, from);
  /** Samples at which a click begins in a stored file, and its height. */
  const clicks = async (asset: string) => {
    const b = await loadAsset(asset, rate), d: Float32Array = b.getChannelData(0), out: { at: number; h: number }[] = [];
    for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > 0.05) { out.push({ at: i, h: Math.abs(d[i + 8]) }); i += 6000; }
    return { channels: b.numberOfChannels, seconds: b.duration, clicks: out };
  };
  /** Seconds from a click at the source to the same click in the ears, and how loud it is there. */
  const toEars = async (source: AudioNode) => {
    const both = ctx.createChannelMerger(2), left = ctx.createChannelSplitter(2), ears = ctx.createChannelSplitter(2), p = ctx.createScriptProcessor(4096, 2, 1), got: Float32Array[][] = [[], []];
    source.connect(left).connect(both, 0, 0); engine.aside.connect(ears).connect(both, 0, 1);
    p.onaudioprocess = (e) => { for (const c of [0, 1]) got[c].push(e.inputBuffer.getChannelData(c).slice()); };
    both.connect(p).connect(ctx.destination);
    await wait(1600);
    source.disconnect(left); engine.aside.disconnect(ears); p.disconnect(); both.disconnect();
    const [a, b] = got.map((l) => { const x = new Float32Array(l.length * 4096); l.forEach((y, i) => x.set(y, i * 4096)); return x; });
    // The middle one of the clicks that were sent, and the first that comes after it.
    const start = a.findIndex((v, i) => i > 20000 && Math.abs(v) > 0.05 && Math.abs(a[i - 1]) < 0.01);
    let top = 0, at = -1;
    for (let i = start; i < start + 11000; i++) if (Math.abs(b[i]) > top) top = Math.abs(b[i]);
    for (let i = start; at < 0 && i < start + 11000; i++) if (Math.abs(b[i]) > top * 0.5) at = i;
    return { seconds: (at - start) / rate, top };
  };
  Object.assign(window, { R: { rec, engine, wait, plug, play, clicks, toEars, toasts, assets, studio, song: () => song, edits: () => edits, change: (fn: (p: unknown) => unknown) => { song = fn(song); rec.followSong(song); }, on: (id: string) => song.clips.filter((c: { trackId: string }) => c.trackId === id) } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (R: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.R)`) as Promise<R>;
interface Heard { channels: number; seconds: number; clicks: { at: number; h: number }[] }

test('two inputs record on two tracks at once, together to the sample and as one step', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    R.plug(0.6, 0.3);
    await R.rec.arm('vox');
    const alone = R.rec.getRecording().arms.map((a: { id: string }) => a.id);
    await R.rec.arm('guitar', { add: true });
    const { arms, got } = R.rec.getRecording();
    const before = R.edits();
    await R.rec.startRecording(); await R.wait(2500); await R.rec.stopRecording();
    const clips = [...R.on('vox'), ...R.on('guitar')];
    return { alone, arms, got, steps: R.edits() - before, clips: clips.map((c) => ({ start: c.start, offset: c.offset, length: c.length, name: c.name })), heard: await Promise.all(clips.map((c) => R.clicks(c.asset))) as Heard[], toasts: R.toasts, left: (await R.assets.audioKeys('chunks')).length + (await R.assets.audioKeys('takes')).length };
  });
  console.log(JSON.stringify({ ...r, heard: r.heard.map((h) => h.clicks.length) }));
  expect(r.alone).toEqual(['vox']);
  expect((r.arms as { id: string; channels: string }[]).map((a) => [a.id, a.channels])).toEqual([['vox', 'one'], ['guitar', 'two']]);
  expect((r.got as { channels: number }).channels).toBe(2);
  expect(r.steps).toBe(1);
  expect(r.clips.length).toBe(2);
  const [a, b] = r.clips;
  expect([a.start, a.offset, a.length]).toEqual([b.start, b.offset, b.length]);
  const [vox, guitar] = r.heard;
  expect([vox.channels, guitar.channels, vox.seconds]).toEqual([1, 1, guitar.seconds]);
  expect(vox.clicks.length).toBeGreaterThanOrEqual(8);
  expect(guitar.clicks.map((c) => c.at)).toEqual(vox.clicks.map((c) => c.at));
  for (const c of vox.clicks) expect(c.h).toBeCloseTo(0.6, 2);
  for (const c of guitar.clicks) expect(c.h).toBeCloseTo(0.3, 2);
  expect([r.left, r.toasts]).toEqual([0, []]);
});

test('two tracks that were cut off both come back', async ({ page }) => {
  await inPage(page, async (R) => { R.plug(0.6, 0.3); await R.rec.arm('vox'); await R.rec.arm('guitar', { add: true }); await R.rec.startRecording(); await R.wait(3400); });
  await open(page);
  const r = await inPage(page, async (R) => {
    const takes = await R.rec.strandedTakes(), song = takes[0]?.songId;
    R.change((p: object) => ({ ...p, id: song }));
    const said = await R.rec.putBackTakes(takes), clips = [...R.on('vox'), ...R.on('guitar')];
    return { said, places: clips.map((c) => [c.start, c.offset, c.length]), heard: await Promise.all(clips.map((c) => R.clicks(c.asset))) as Heard[], left: (await R.assets.audioKeys('chunks')).length };
  });
  expect([r.said, r.left]).toEqual([{ saved: 2, placed: 2 }, 0]);
  expect(r.places[0]).toEqual(r.places[1]);
  expect(r.heard[0].clicks.length).toBeGreaterThanOrEqual(7);
  expect(r.heard[1].clicks.map((c) => c.at)).toEqual(r.heard[0].clicks.map((c) => c.at));
  expect(r.heard.map((h) => Math.round(h.clicks[2].h * 10))).toEqual([6, 3]);
});

test('a device with one channel is not recorded as silence, and copies are recognised', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    R.plug(0.5);
    R.rec.setLane('vox', { channels: 'two' });
    await R.rec.arm('vox');
    const s = R.rec.getRecording(), mono = [s.got.channels, s.arms[0].channels];
    const added = await R.rec.arm('guitar', { add: true }), after = R.rec.getRecording().arms.length, level = await (async () => { await R.wait(600); return R.rec.inputLevel('vox').level; })();
    R.rec.disarm();
    R.plug(0.5, 0.5); await R.rec.arm('vox'); await R.wait(700);
    const { got, arms } = R.rec.getRecording();
    return { mono, added, after, level, got, again: arms[0].channels, toasts: R.toasts };
  });
  console.log(JSON.stringify(r));
  expect(r.mono).toEqual([1, 'one']);
  expect([r.added, r.after]).toEqual([false, 1]);
  expect(r.level).toBeGreaterThan(0.1);
  expect((r.toasts as string[]).some((t) => /one channel, so Input 1 is used/.test(t))).toBe(true);
  expect((r.toasts as string[]).some((t) => /two inputs can record two tracks/.test(t))).toBe(true);
  // The choice of the track is not lost by having been to another device.
  expect([(r.got as { channels: number }).channels, (r.got as { same: boolean }).same, r.again]).toEqual([2, true, 'two']);
});

test('the clip light tells a device that is too loud from a gain that is', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    const look = async () => { await R.wait(700); return R.rec.inputLevel('vox').clipped; };
    R.plug(0.6, 0.1); await R.rec.arm('vox');
    const plain = await look();
    R.rec.setLane('vox', { gain: 2 });
    const gain = await look();
    R.rec.setLane('vox', { gain: 0.5 }); await R.wait(200); R.rec.clearClip();
    const back = await look();
    await R.rec.startRecording(); await R.wait(1300); await R.rec.stopRecording();
    const h = (await R.clicks(R.on('vox')[0].asset)).clicks[1].h;
    R.rec.disarm(); R.plug(1, 0); await R.rec.arm('vox');
    return { plain, gain, back, h, device: await look() };
  });
  console.log(JSON.stringify(r));
  // Turned down after the converter, a sound that was cut off is still cut off, and the light says so.
  expect([r.plain, r.gain, r.back, r.device]).toEqual([null, 'gain', null, 'device']);
  expect(r.h).toBeCloseTo(0.3, 2);
});

test('direct and with low delay the input is heard past the late effects and the master, and nothing else moves', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    // The desk has to be there with its effects first.
    const { source } = R.plug(0.2, 0.1);
    await R.play(0); await R.wait(200); R.engine.stop();
    await R.rec.arm('vox');
    const look = async (o: object) => { R.rec.setInput(o); await R.wait(400); const { seconds, skipped } = R.rec.monitoring('vox'); return { ...(await R.toEars(source)), said: seconds, skipped, late: R.engine.outputLatency }; };
    const off = await look({ monitor: 'off' }), direct = await look({ monitor: 'direct' }), low = await look({ monitor: 'effects', lowDelay: true }), full = await look({ monitor: 'effects', lowDelay: false });
    R.rec.setInput({ monitor: 'direct' });
    R.change((p: { tracks: object[] }) => ({ ...p, tracks: p.tracks.map((t, i) => (i ? t : { ...t, volume: 0.5 })) }));
    const quiet = await look({});
    R.change((p: { tracks: object[] }) => ({ ...p, tracks: p.tracks.map((t, i) => (i ? t : { ...t, mute: true })) }));
    return { off, direct, low, full, quiet, muted: await look({}) };
  });
  console.log(JSON.stringify(r));
  expect([r.off.top, r.muted.top].every((x) => x < 0.001)).toBe(true);
  expect(r.direct.top).toBeCloseTo(0.2, 2);
  expect(r.quiet.top).toBeCloseTo(0.1, 2);
  // Six decibels of trim say that the way is through the channel of the track, and the limiter is not on it.
  expect(r.low.top).toBeCloseTo(0.4, 1);
  expect(r.low.skipped).toEqual(['Limiter']);
  expect(Math.abs(r.low.seconds - r.direct.seconds)).toBeLessThan(0.0005);
  // The limiter looks 5 ms ahead and the master 12.
  expect(r.full.seconds - r.low.seconds).toBeGreaterThan(0.016);
  expect(Math.abs((r.full.said - r.low.said) - (r.full.seconds - r.low.seconds))).toBeLessThan(0.003);
  // Where the next recording lands does not depend on how the input is heard.
  expect(Math.max(...[r.off, r.direct, r.low, r.full].map((x) => x.late)) - Math.min(...[r.off, r.direct, r.low, r.full].map((x) => x.late))).toBeLessThan(0.004);
});

test('an input that is unplugged leaves what was recorded, also when it goes while that is saved', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    const pull = (s: MediaStream) => s.getAudioTracks()[0].dispatchEvent(new Event('ended'));
    const a = R.plug(0.5, 0.2); await R.rec.arm('vox');
    await R.rec.startRecording(); await R.wait(1500); pull(a.stream);
    while (R.rec.getRecording().status !== 'idle') await R.wait(20);
    const first = { clips: R.on('vox').length, error: R.rec.getRecording().error };
    const b = R.plug(0.5, 0.2); await R.rec.arm('guitar');
    await R.rec.startRecording(); await R.wait(1500);
    const saving = R.rec.stopRecording(); pull(b.stream); await saving;
    return { first, second: { clips: R.on('guitar').length, error: R.rec.getRecording().error }, status: R.rec.getRecording().status, arms: R.rec.getRecording().arms.length, toasts: R.toasts };
  });
  console.log(JSON.stringify(r));
  expect(r.first).toEqual({ clips: 1, error: 'The input was disconnected.' });
  expect(r.second).toEqual({ clips: 1, error: 'The input was disconnected.' });
  expect([r.status, r.arms]).toEqual(['idle', 0]);
});

test('what was just played can be kept, in its place in the song or at the playhead, and only when that was asked for', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    R.plug(0.5, 0.2);
    await R.rec.arm('vox'); await R.wait(800);
    await R.rec.keepPast();
    const without = R.song().clips.length;
    R.rec.setInput({ remember: true });
    await R.play(960); await R.wait(2000); R.engine.stop();
    await R.wait(300);
    await R.rec.keepPast();
    const [along] = R.on('vox'), head = R.engine.tick;
    await R.rec.arm('guitar'); R.engine.seek(3840); await R.wait(1500);
    await R.rec.keepPast();
    const [free] = R.on('guitar');
    await R.wait(500); R.rec.setInput({ remember: false }); R.rec.setInput({ remember: true });
    const count = R.song().clips.length; await R.rec.keepPast();
    return { without, along, head, free, forgot: R.song().clips.length === count, toasts: R.toasts };
  });
  console.log(JSON.stringify(r));
  expect(r.without).toBe(0);
  const along = r.along as { start: number; length: number }, free = r.free as { start: number; length: number };
  expect(along.start).toBe(960);
  expect(Math.abs(along.length - 1.95)).toBeLessThan(0.25);
  expect(free.start).toBe(3840);
  expect(free.length).toBeGreaterThan(1);
});

test('a track that is deleted while two are recorded stays deleted, and its sound is kept', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    R.plug(0.5, 0.2); await R.rec.arm('vox'); await R.rec.arm('guitar', { add: true });
    await R.rec.startRecording(); await R.wait(1200);
    R.change((p: { tracks: { id: string }[] }) => ({ ...p, tracks: p.tracks.filter((t) => t.id !== 'guitar') }));
    await R.wait(400); await R.rec.stopRecording();
    const { arms, status } = R.rec.getRecording(), list = await R.assets.listAssets();
    return { status, arms: arms.map((a: { id: string }) => a.id), tracks: R.song().tracks.map((t: { id: string }) => t.id), clips: R.song().clips.map((c: { trackId: string }) => c.trackId), kept: list.length, left: (await R.assets.audioKeys('chunks')).length, toasts: R.toasts };
  });
  console.log(JSON.stringify(r));
  expect(r).toMatchObject({ status: 'ready', arms: ['vox'], tracks: ['vox'], clips: ['vox'], kept: 2, left: 0 });
  expect((r.toasts as string[]).join(' ')).toContain('My Sounds');
});
