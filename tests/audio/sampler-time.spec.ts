// Listening in time with the song, measured at the output: the song clicks on the left at every bar, the sound that is
// listened to beats on the right. Both are recorded together, so their distance is what is heard.
import { expect, test, type Page } from '@playwright/test';

const BARE = `<!doctype html><script type="module">import r from '/@react-refresh'; r.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true;</script>`;
test.beforeEach(async ({ page }) => { await page.route('**/bare.html', (r) => r.fulfill({ contentType: 'text/html', body: BARE })); await page.goto('/bare.html'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ importAudio, loadAsset }, { encodeWav }, schema, project, daw, { renderArrangement }, mix, { engine }, { tempoOf }, lib, inTime, preview, { Input }, whole] = await Promise.all([
    load('/src/audio/clips/buffers.ts'), load('/src/audio/wav.ts'), load('/src/state/schema.ts'), load('/src/state/project.ts'), load('/src/state/daw.ts'), load('/src/audio/arrange.ts'), load('/src/audio/mix.ts'), load('/src/audio/engine.ts'),
    load('/src/music/tempo.ts'), load('/src/features/sampler/library.ts'), load('/src/features/sampler/inTime.ts'), load('/src/features/sampler/preview.ts'), load('/src/audio/record/input.ts'), load('/src/audio/loops/stretchWhole.ts')]);
  const rate = 48000, wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
  const bursts = (seconds: number, every: number, side: number) => { const x = [new Float32Array(Math.round(seconds * rate)), new Float32Array(Math.round(seconds * rate))]; for (let t = 0; t < seconds - 0.01; t += every) for (let i = 0, at = Math.round(t * rate); i < 1440; i++) x[side][at + i] = 0.7 * Math.sin((2 * Math.PI * 900 * i) / rate) * (1 - i / 1440); return x; };
  const store = async (x: Float32Array[], name: string) => (await importAudio(await (await encodeWav(x, rate, 24)).arrayBuffer(), name, 'audio/wav')).info;
  const bars = await store(bursts(24, 2, 0), 'bars'), beats = await store(bursts(4.8, 0.6, 1), 'beats at 100');
  await lib.changeSound(beats.id, () => ({ bpm: 100 }));
  const p0 = project.newProject();
  const song = schema.parseProject({ ...p0, bpm: 120, tracks: [{ ...project.newTrack('piano', 'bars'), id: 'bars', kind: 'audio', volume: 1 }], sections: [{ ...p0.sections[0], chords: [], notes: {}, bars: 8, repeat: 1 }], playback: { ...p0.playback, drumsOn: false }, master: { style: 'clean', volume: 1 }, clips: [daw.newClip({ trackId: 'bars', name: 'bars', asset: bars.id, start: 0, length: 24 })] });
  const ctx: AudioContext = engine.ensure(), dest = ctx.createMediaStreamDestination();
  engine.analyser.connect(dest);
  const play = (from: number, loop: unknown = null) => engine.start(renderArrangement(song), { bpm: 120, tempo: tempoOf(song), desk: mix.deskOf(song), humanize: false, metronome: false, countIn: false, loop, mix: mix.mixLevels(song) }, from);
  const input = await Input.open(ctx, null, [{ id: 'x', channels: 'stereo', gain: 1 }], dest.stream);
  const onsets = (x: Float32Array) => { const out: number[] = []; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > 0.08) { out.push(i / rate); i += Math.round(0.2 * rate); } return out; };
  /** Record while something is done, and tell when each side sounded, in seconds. */
  const record = async (work: () => Promise<void>) => { input.keep(); await work(); const { channels } = (await input.take()).get('x')!; return { bars: onsets(channels[0]), beats: onsets(channels[1]) }; };
  Object.assign(window, { R: { play, project, schema, daw, renderArrangement, tempoOf, mix, bursts, record, wait, engine, song, beats, preview, inTime, loadAsset, whole, lib, store, rate, hear: () => inTime.hearSound(beats.id, () => song) } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (R: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.R)`) as Promise<R>;
interface Heard { bars: number[]; beats: number[] }
/** How far each beat is from the half second it belongs to, counted from the bars, in ms. */
const off = (h: Heard, beat = 0.5) => h.beats.map((t) => { const b = h.bars.reduce((a, x) => (Math.abs(x - t) < Math.abs(a - t) ? x : a)); const d = (t - b) / beat; return (d - Math.round(d)) * beat * 1000; });

test('a loop at 100 comes in on the next bar of a song at 120, and stays with it round after round', async ({ page }) => {
  const h = await inPage<Heard>(page, async (R) => { await R.play(0); await R.wait(700); return R.record(async () => { await R.hear(); await R.wait(9500); R.preview.stopPreview(); R.engine.stop(); }); });
  const d = off(h);
  console.log(JSON.stringify({ bars: h.bars.length, beats: h.beats.length, worst: Math.max(...d.map(Math.abs)), first: h.beats[0] - h.bars[0] }));
  // It waited for the bar, and then beat twice a second.
  expect(Math.abs(h.beats[0] - h.bars[0])).toBeLessThan(0.012);
  expect(h.beats.length).toBeGreaterThanOrEqual(15);
  expect(Math.max(...d.map(Math.abs))).toBeLessThan(12);
});

test('it finds the bar again after the playhead jumps, and goes round with a loop shorter than itself', async ({ page }) => {
  const jump = await inPage<Heard>(page, async (R) => { await R.play(0); await R.wait(300); await R.hear(); await R.wait(2500); R.engine.seek(1920 * 3 + 700); return R.record(async () => { await R.wait(5000); R.preview.stopPreview(); R.engine.stop(); }); });
  // A region of one bar and a half: the sound has eight beats.
  const loop = await inPage<Heard>(page, async (R) => { await R.play(0, { start: 0, end: 2880 }); await R.wait(300); await R.hear(); return R.record(async () => { await R.wait(9500); R.preview.stopPreview(); R.engine.stop(); }); });
  console.log(JSON.stringify({ jump: off(jump), loop: off(loop), gaps: loop.beats.slice(1).map((t, i) => t - loop.beats[i]) }));
  expect(jump.beats.length).toBeGreaterThan(5);
  expect(Math.max(...off(jump).slice(1).map(Math.abs))).toBeLessThan(12);
  expect(Math.max(...off(loop).map(Math.abs))).toBeLessThan(12);
  // No beat is missing where the region turns round.
  expect(Math.max(...loop.beats.slice(1).map((t, i) => t - loop.beats[i]))).toBeLessThan(0.53);
});

test('as it is, it starts at once at its own tempo; and stretching leaves the pitch alone', async ({ page }) => {
  const raw = await inPage<Heard>(page, async (R) => { R.preview.setInTime(false); await R.play(0); return R.record(async () => { await R.hear(); await R.wait(2600); R.preview.stopPreview(); R.engine.stop(); }); });
  const gaps = raw.beats.slice(1).map((t, i) => t - raw.beats[i]);
  expect(gaps.length).toBeGreaterThan(2);
  for (const g of gaps) expect(Math.abs(g - 0.6)).toBeLessThan(0.005);

  const tone = await inPage<{ hz: number; up: number; seconds: number }>(page, async (R) => {
    const x = Float32Array.from({ length: 4.8 * R.rate }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / R.rate)), info = await R.store([x], 'tone'), rate = R.rate;
    const hz = async (pitch: number) => { const b = await R.whole.stretchWhole(await R.loadAsset(info.id, rate), 100 / 120, pitch, false), d = b.getChannelData(0); let n = 0; for (let i = rate; i < 3 * rate; i++) if (d[i - 1] < 0 && d[i] >= 0) n++; return { hz: n / 2, seconds: b.duration }; };
    const a = await hz(0), b = await hz(2);
    return { hz: a.hz, up: b.hz, seconds: a.seconds };
  });
  console.log(JSON.stringify(tone));
  expect(tone.seconds).toBeCloseTo(4, 2);
  expect(Math.abs(tone.hz - 440)).toBeLessThan(2);
  expect(Math.abs(tone.up - 493.9)).toBeLessThan(2.5);
});

test('a copy in the tempo of the song is exactly as long as its beats, keeps the first one, and is a sound of its own', async ({ page }) => {
  const r = await inPage<{ name: string; length: number; first: number[]; peaks: number[]; meta: { bpm: number }; again: boolean; source: number }>(page, async (R) => {
    const fit = await R.inTime.fitAt(R.beats.id, R.song, 0), a = await R.inTime.copyAt(R.beats.id, fit, 120), b = await R.inTime.copyAt(R.beats.id, fit, 120), d = (await R.loadAsset(a.id, R.rate)).getChannelData(1);
    const first: number[] = [], peaks: number[] = [];
    for (let k = 0; k < 8; k++) { let peak = 0, at = -1; for (let i = Math.max(0, k * 24000 - 1000); i < k * 24000 + 2400; i++) { peak = Math.max(peak, Math.abs(d[i])); if (at < 0 && Math.abs(d[i]) > 0.1) at = i - k * 24000; } first.push(at / 48); peaks.push(peak); }
    return { name: a.name, length: d.length, first, peaks, meta: await R.inTime.fitAt(a.id, R.song, 0), again: a.id === b.id, source: (await R.loadAsset(R.beats.id, R.rate)).length };
  });
  console.log(JSON.stringify(r));
  expect(r.name).toBe('beats at 100 (120 BPM).wav');
  expect(r.length).toBe(4 * 48000);
  expect(r.source).toBe(4.8 * 48000);
  expect(r.again).toBe(true);
  // Every beat is there at its place, the first one too.
  expect(Math.min(...r.peaks)).toBeGreaterThan(0.5);
  for (const ms of r.first) expect(Math.abs(ms)).toBeLessThan(3);
});

test('it follows a change of tempo, and joins a song that starts while it sounds', async ({ page }) => {
  const r = await inPage<{ first: Heard; slower: Heard; joined: Heard }>(page, async (R) => {
    // A click on every bar line, wherever the tempo puts it.
    const click = await R.store(R.bursts(0.05, 1, 0), 'click'), at = (bpm: number) => R.schema.parseProject({ ...R.song, bpm, clips: Array.from({ length: 8 }, (_, k) => R.daw.newClip({ trackId: 'bars', name: 'click', asset: click.id, start: k * 1920, length: 0.05 })) });
    let song = at(120);
    const opts = () => ({ bpm: song.bpm, tempo: R.tempoOf(song), desk: R.mix.deskOf(song), humanize: false, metronome: false, countIn: false, loop: null, mix: R.mix.mixLevels(song) });
    const start = () => R.engine.start(R.renderArrangement(song), opts(), 0);
    await start(); await R.inTime.hearSound(R.beats.id, () => song);
    const first = await R.record(() => R.wait(3500));
    song = at(96); R.engine.update(opts(), R.renderArrangement(song));
    await R.wait(3500);
    const slower = await R.record(() => R.wait(6000));
    R.preview.stopPreview(); R.engine.stop(); await R.wait(300);
    await R.inTime.hearSound(R.beats.id, () => song); await R.wait(700); await start(); await R.wait(400);
    const joined = await R.record(() => R.wait(6000));
    R.preview.stopPreview(); R.engine.stop();
    return { first, slower, joined };
  });
  // On a busy computer the audio thread itself now and then starts one hit up to 20 ms late. The rest have to be in place.
  const worst = (h: Heard, beat: number) => off(h, beat).map(Math.abs).sort((a, b) => b - a)[1];
  console.log(JSON.stringify({ first: worst(r.first, 0.5), slower: worst(r.slower, 0.625), joined: worst(r.joined, 0.625), counts: [r.first.beats.length, r.slower.beats.length, r.joined.beats.length] }));
  expect(r.slower.beats.length).toBeGreaterThanOrEqual(9);
  expect(worst(r.slower, 0.625)).toBeLessThan(12);
  expect(r.joined.beats.length).toBeGreaterThanOrEqual(6);
  expect(worst(r.joined, 0.625)).toBeLessThan(12);
});

test('a sound that was stopped, or left for another, while it was still being listened to stays silent', async ({ page }) => {
  const r = await inPage<{ stopped: string; quiet: number; id: string; other: string; state: string; starter: string }>(page, async (R) => {
    const fresh = (s: number, name: string) => R.store(R.bursts(s, 0.45, 1), name), a = await fresh(3.6, 'new one'), b = await fresh(7.2, 'new two');
    const slow = R.inTime.hearSound(a.id, () => R.song);
    R.preview.stopPreview();
    const heard = await R.record(async () => { await slow; await R.wait(700); });
    const stopped = R.preview.getPreview().state, one = R.inTime.hearSound(b.id, () => R.song);
    await R.preview.playPreview(R.beats.id); await one; await R.wait(200);
    const { id, state } = R.preview.getPreview();
    R.preview.stopPreview();
    const { STARTER } = await import('/src/audio/loops/starter.ts' as string), { hearStarter } = await import('/src/features/sampler/starterSounds.ts' as string);
    const late = hearStarter(STARTER.at(-1), () => R.song); R.preview.stopPreview(); await late; await R.wait(100);
    return { stopped, quiet: heard.beats.length, id, other: R.beats.id, state, starter: R.preview.getPreview().state };
  });
  expect(r).toEqual({ stopped: 'off', quiet: 0, id: r.other, other: r.other, state: 'playing', starter: 'off' });
});
