// Recording, measured: a "player" repeats what the desk plays into the input, and the recording has to land
// where the original is. The input is a stream made in the page. No microphone is involved.
import { expect, test, type Page } from '@playwright/test';

/** A page with the modules and without the app, whose own song would otherwise play on the same engine. */
const BARE = `<!doctype html><script type="module">import r from '/@react-refresh'; r.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true;</script>`;
const open = async (page: Page) => { await page.goto('/bare.html'); await page.evaluate(setup); };
test.beforeEach(async ({ page }) => { await page.route('**/bare.html', (r) => r.fulfill({ contentType: 'text/html', body: BARE })); await open(page); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ importAudio, loadAsset }, { encodeWav }, schema, project, daw, { renderArrangement }, mix, { engine }, rec, { tempoOf }, studio, assets] = await Promise.all([
    load('/src/audio/clips/buffers.ts'), load('/src/audio/wav.ts'), load('/src/state/schema.ts'), load('/src/state/project.ts'), load('/src/state/daw.ts'), load('/src/audio/arrange.ts'), load('/src/audio/mix.ts'), load('/src/audio/engine.ts'),
    load('/src/app/recording.ts'), load('/src/music/tempo.ts'), load('/src/app/studio.tsx'), load('/src/state/assets.ts')]);
  const rate = 48000, wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
  // A click on every half second, each with its own height, so that none can be taken for another.
  const x = new Float32Array(rate * 16);
  for (let k = 0; k < 32; k++) for (let i = 0; i < 48; i++) x[k * 24000 + i] = (0.3 + 0.02 * k) * (1 - i / 48);
  const beat = (await importAudio(await (await encodeWav([x], rate, 24)).arrayBuffer(), 'beat', 'audio/wav')).info;
  const p0 = project.newProject();
  const track = (id: string) => ({ ...project.newTrack('piano', id), id, kind: 'audio', volume: 1 });
  let song = schema.parseProject({ ...p0, bpm: 120, tracks: [track('beat'), track('vox')], sections: [{ ...p0.sections[0], chords: [], notes: {}, bars: 2, repeat: 1 }], playback: { ...p0.playback, drumsOn: false }, master: { style: 'clean', volume: 1 }, clips: [daw.newClip({ trackId: 'beat', name: 'beat', asset: beat.id, start: 0, length: 16 })] });
  const toasts: string[] = [], ctx = engine.ensure();
  const dest = ctx.createMediaStreamDestination();
  engine.analyser.connect(dest);
  rec.feedRecorder(dest.stream);
  let edits = 0, countIn = false, loop: unknown = null;
  type Taking = { trackIds: string[]; from: number; to: number; loop: boolean };
  const heardWith = (r: Taking) => ({ ...renderArrangement(song), clips: rec.heardMeanwhile(song, r).filter((c: { mute: boolean }) => !c.mute) });
  rec.connectRecorder({
    join: (r: Taking) => engine.update({ open: true, loop: r.loop ? loop : null }, heardWith(r)),
    leave: () => engine.update({ open: false }, renderArrangement(song)),
    api: { current: () => song, update: (fn: (p: unknown) => unknown) => { const was = song; song = fn(song); if (song !== was) edits++; } }, toast: (m: string) => toasts.push(m), halt: () => engine.stop(),
    begin: async (from: number, r: Taking) => (await engine.start(heardWith(r), { bpm: 120, tempo: tempoOf(song), desk: mix.deskOf(song), humanize: false, metronome: false, countIn, open: true, loop: r.loop ? loop : null, mix: mix.mixLevels(song) }, from)).started,
  });
  /** Clicks heard in a clip: the song time of each in seconds, and its height. */
  const clicks = async (c: { asset: string; offset: number; length: number; start: number }) => {
    const b = await loadAsset(c.asset, rate), d = b.getChannelData(0), out: { at: number; h: number }[] = [];
    const a = Math.round(c.offset * rate), e = Math.min(d.length, a + Math.round(c.length * rate));
    for (let i = Math.max(0, a); i < e; i++) if (Math.abs(d[i]) > 0.15) { let h = 0; for (let k = 0; k < 200 && i + k < e; k++) h = Math.max(h, Math.abs(d[i + k])); out.push({ at: c.start / 960 + (i - a) / rate, h }); i += 6000; }
    return out;
  };
  /** Arm the track and measure the way the panel does. The delay of the page's own stream differs each time it is opened. */
  const calibrate = async () => { await rec.arm('vox'); return rec.measureInput(dest); };
  const play = (from: number) => engine.start(renderArrangement(song), { bpm: 120, tempo: tempoOf(song), desk: mix.deskOf(song), humanize: false, metronome: false, countIn: false, loop: null, mix: mix.mixLevels(song) }, from);
  Object.assign(window, { R: { play, rec, engine, wait, clicks, calibrate, toasts, assets, studio, song: () => song, edits: () => edits, dest, mix, change: (fn: (p: unknown) => unknown) => { song = fn(song); }, set: (o: { countIn?: boolean; loop?: unknown }) => { countIn = o.countIn ?? false; loop = o.loop ?? null; }, vox: () => song.clips.filter((c: { trackId: string }) => c.trackId === 'vox') } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (R: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.R)`) as Promise<R>;
/** Distance of each click from the half second it belongs to, in ms. */
const drift = (c: { at: number }[]) => c.map((x) => (x.at - Math.round(x.at * 2) / 2) * 1000);

test('what is played along with the song lands on the beat', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    const late = await R.calibrate();
    R.set({ countIn: true });
    await R.rec.startRecording();
    await R.wait(2000 + 3200);
    await R.rec.stopRecording();
    const [c] = R.vox(), info = c && await R.assets.getAsset(c.asset);
    return { late, clips: R.vox().length, start: c?.start, length: c?.length, heard: c ? await R.clicks(c) : [], source: info?.source, toasts: R.toasts, left: (await R.assets.audioKeys('chunks')).length + (await R.assets.audioKeys('takes')).length, status: R.rec.getRecording().status };
  });
  console.log(JSON.stringify(r));
  expect(r.late).not.toBeNull();
  expect(r.clips).toBe(1);
  expect(r.start).toBe(0);
  expect(r.heard.length).toBeGreaterThanOrEqual(6);
  for (const d of drift(r.heard)) expect(Math.abs(d)).toBeLessThan(3);
  // Heights say which beat was heard: the first click of the song is the first in the recording.
  r.heard.forEach((h, i) => expect(Math.abs(h.h - (0.3 + 0.02 * i))).toBeLessThan(0.0135));
  expect([r.source, r.left, r.status]).toEqual(['recording', 0, 'ready']);
});

test('recording round a loop keeps every take in place', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    await R.calibrate();
    R.set({ loop: { start: 1920, end: 3840 } });
    R.studio.setUi({ loopRegion: { start: 1920, end: 3840 } });
    R.engine.seek(1920);
    await R.rec.startRecording();
    await R.wait(5000);
    await R.rec.stopRecording();
    return Promise.all(R.vox().map(async (c: { start: number; mute: boolean; takes: string; asset: string }) => ({ start: c.start, mute: c.mute, takes: c.takes, asset: c.asset, heard: await R.clicks(c) })));
  });
  console.log(JSON.stringify(r.map((c) => ({ ...c, heard: c.heard.length, drift: drift(c.heard) }))));
  expect(r.length).toBe(3);
  expect(new Set(r.map((c) => c.asset)).size).toBe(1);
  expect(r.map((c) => c.mute)).toEqual([true, false, true]);
  for (const c of r) { expect(c.start).toBe(1920); for (const d of drift(c.heard)) expect(Math.abs(d)).toBeLessThan(3); }
  // The click right where the loop turns is softened, because the song is entered in the middle of it.
  expect(r[1].heard.length).toBeGreaterThanOrEqual(3);
});

test('punching in replaces only the region, and the old take can come back', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    await R.calibrate();
    await R.rec.startRecording(); await R.wait(4300); await R.rec.stopRecording();
    const first = R.vox()[0].asset;
    R.studio.setUi({ loopRegion: { start: 1920, end: 2880 } });
    R.rec.setInput({ punch: true });
    R.engine.seek(1920);
    await R.rec.startRecording(); await R.wait(3600); await R.rec.stopRecording();
    return { first, clips: await Promise.all(R.vox().map(async (c: { start: number; mute: boolean; length: number; asset: string }) => ({ start: c.start, mute: c.mute, length: c.length, asset: c.asset, heard: await R.clicks(c) }))), toasts: R.toasts };
  });
  console.log(JSON.stringify(r.clips.map((c) => ({ ...c, asset: c.asset === r.first ? 'old' : 'new', heard: drift(c.heard) }))));
  const heard = r.clips.filter((c) => !c.mute).sort((a, b) => a.start - b.start);
  expect(heard.map((c) => [c.start, c.asset === r.first])).toEqual([[0, true], [1920, false], [2880, true]]);
  // Both takes stay whole behind what is heard, so either can have the joint moved.
  expect(r.clips.filter((c) => c.mute).map((c) => [c.start, c.asset === r.first])).toEqual([[0, true], [1920, false]]);
  expect(r.clips.find((c) => c.mute)!.length).toBeGreaterThan(4);
  for (const c of r.clips) for (const d of drift(c.heard)) expect(Math.abs(d)).toBeLessThan(3);
});

test('punching in where the metre changes runs up through the bar before, and fills the region exactly', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    // One bar of 4/4, then two of 7/8.
    R.change((p: { sections: object[] }) => ({ ...p, sections: [{ ...p.sections[0], bars: 1 }, { ...p.sections[0], id: 'odd', bars: 2, timeSig: { num: 7, den: 8 } }] }));
    await R.calibrate();
    R.rec.setInput({ punch: true });
    const from: number[] = [];
    for (const [start, end] of [[1920, 3600], [3600, 5280]]) {
      R.studio.setUi({ loopRegion: { start, end } });
      R.engine.seek(start);
      await R.rec.startRecording(); from.push(R.engine.tick); await R.wait(4300); await R.rec.stopRecording();
    }
    return { from, clips: await Promise.all(R.vox().map(async (c: { start: number; length: number }) => ({ start: c.start, length: c.length, heard: await R.clicks(c) }))) };
  });
  console.log(JSON.stringify([r.from, r.clips.map((c) => ({ ...c, heard: drift(c.heard) }))]));
  // The run-up is four quarters before the change, and seven eighths before the next bar.
  expect(r.from[0]).toBeLessThan(240);
  expect(Math.abs(r.from[1] - 1920)).toBeLessThan(240);
  expect(r.clips.map((c) => c.start).sort((a, b) => a - b)).toEqual([1920, 3600]);
  for (const c of r.clips) { expect(c.length).toBeCloseTo(1.75, 3); expect(c.heard.length).toBeGreaterThan(0); for (const d of drift(c.heard)) expect(Math.abs(d)).toBeLessThan(3); }
});

test('a take that was cut off is recovered from the disk', async ({ page }) => {
  await inPage(page, async (R) => { await R.rec.arm('vox'); await R.rec.startRecording(); await R.wait(3600); });
  // Leaving the page in the middle is what a crash looks like to the next visit.
  await open(page);
  const r = await inPage(page, async (R) => {
    const t = await R.rec.strandedTakes(), id = t.length ? await R.rec.recoverTake(t[0]) : null, info = id && await R.assets.getAsset(id);
    return { found: t.length, seconds: info?.seconds ?? 0, name: info?.name, left: (await R.rec.strandedTakes()).length + (await R.assets.audioKeys('chunks')).length };
  });
  console.log(JSON.stringify(r));
  expect(r.found).toBe(1);
  expect(r.seconds).toBeGreaterThan(2.4);
  expect(r.left).toBe(0);
});

test('a take that was cut off goes back to its place, on the beat', async ({ page }) => {
  const song = await inPage(page, async (R) => {
    await R.calibrate();
    R.engine.seek(1920);
    await R.rec.startRecording(); await R.wait(4300);
    return R.song();
  });
  await open(page);
  await page.evaluate((s) => { (window as unknown as { song0: unknown }).song0 = s; }, song);
  const r = await inPage(page, async (R) => {
    R.change(() => (window as unknown as { song0: unknown }).song0);
    const said = await R.rec.putBackTakes(await R.rec.strandedTakes()), [c] = R.vox();
    return { said, clips: R.vox().length, start: c?.start, heard: c ? await R.clicks(c) : [], left: (await R.rec.strandedTakes()).length };
  });
  console.log(JSON.stringify(r));
  expect(r.said).toEqual({ saved: 1, placed: 1 });
  expect([r.clips, r.start, r.left]).toEqual([1, 1920, 0]);
  expect(r.heard.length).toBeGreaterThanOrEqual(4);
  for (const d of drift(r.heard)) expect(Math.abs(d)).toBeLessThan(3);
  // Each click has its own height, which says that it is the right one.
  r.heard.forEach((h) => expect(Math.abs(h.h - (0.3 + 0.02 * Math.round(h.at * 2)))).toBeLessThan(0.0135));
});

test('a discarded recording leaves nothing behind', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    await R.rec.arm('vox'); await R.rec.startRecording(); await R.wait(1500); await R.rec.cancelRecording();
    return { clips: R.vox().length, left: (await R.assets.audioKeys('chunks')).length + (await R.assets.audioKeys('takes')).length, status: R.rec.getRecording().status, playing: R.engine.playing };
  });
  expect(r).toEqual({ clips: 0, left: 0, status: 'ready', playing: false });
});

test('stopping before playback has begun records nothing, and does not use the place of what played before', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    await R.rec.arm('vox'); await R.rec.startRecording(); await R.wait(1500); await R.rec.stopRecording();
    const before = JSON.stringify(R.vox());
    const starting = R.rec.startRecording();
    while (R.rec.getRecording().status !== 'recording') await R.wait(0);
    await R.rec.stopRecording(); await starting;
    return { same: JSON.stringify(R.vox()) === before, left: (await R.assets.audioKeys('chunks')).length + (await R.assets.audioKeys('takes')).length, status: R.rec.getRecording().status, playing: R.engine.playing };
  });
  expect(r).toEqual({ same: true, left: 0, status: 'ready', playing: false });
});

test('recording waits for the measuring of the delay, which would take its sound away', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    await R.rec.arm('vox');
    const measuring = R.rec.measureInput();
    await R.rec.startRecording();
    const during = R.rec.getRecording().status;
    await measuring;
    await R.rec.startRecording(); await R.wait(1500); await R.rec.stopRecording();
    return { during, clips: R.vox().length };
  });
  expect(r).toEqual({ during: 'ready', clips: 1 });
});

test('a recording that cannot be saved can be had again, to its last moment', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    await R.rec.arm('vox'); await R.rec.startRecording(); await R.wait(2700);
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a: [unknown, IDBValidKey?]) { if (this.name === 'data') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a); };
    await R.rec.stopRecording();
    IDBObjectStore.prototype.put = put;
    const said = R.toasts.at(-1), clips = R.vox().length, [t] = await R.rec.strandedTakes(), id = t && await R.rec.recoverTake(t);
    return { said, clips, seconds: id ? (await R.assets.getAsset(id)).seconds : 0 };
  });
  console.log(JSON.stringify(r));
  expect(r.said).toMatch(/could not be saved.*offered again/);
  expect(r.clips).toBe(0);
  expect(r.seconds).toBeGreaterThan(2.6);
});

test('importing a file again repairs a damaged one', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    const good = new Uint8Array(1000).map((_, i) => i % 251).buffer, about = { name: 'x', mime: 'audio/wav', kind: 'import', seconds: 1, sampleRate: 48000, channels: 1 };
    const { id } = await R.assets.putAsset(good, about), bad = new Uint8Array(good.slice(0)); bad[500] ^= 255;
    await R.assets.writeAudio([['data', id, bad.buffer]]);
    const damaged = await R.assets.damagedAssets([id]);
    await R.assets.putAsset(good, about);
    return { damaged: damaged.length, after: (await R.assets.damagedAssets([id])).length };
  });
  expect(r).toEqual({ damaged: 1, after: 0 });
});

test('losing the database in the middle of the work fails out loud, and is over when it is back', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    const row = ['sounds', 'x', { a: 1 }], open = indexedDB.open.bind(indexedDB);
    await R.assets.writeAudio([row]);
    // Another tab asks for the database to be deleted: this one lets go of it, and cannot have it again for now.
    await new Promise((ok) => { const q = indexedDB.deleteDatabase('stagewrite-audio'); q.onsuccess = ok; q.onerror = ok; });
    IDBFactory.prototype.open = () => { throw new Error('refused'); };
    const write = () => R.assets.writeAudio([row]).then(() => 'kept', (e: Error) => e.name);
    const during = [await write(), await write()];
    IDBFactory.prototype.open = open;
    return { during, after: await write(), there: (await R.assets.audioKeys('sounds')).includes('x') };
  });
  expect(r).toEqual({ during: ['StorageError', 'StorageError'], after: 'kept', there: true });
});

test('recording begins and ends in the playing song without stopping it, and only that part is new', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    await R.calibrate();
    await R.rec.startRecording(); await R.wait(6600); await R.rec.stopRecording();
    const first = R.vox()[0].asset, home = R.engine.tick;
    // Play the song, then press Record twice while it plays.
    R.set({}); await R.play(0); await R.wait(1700);
    const trail = R.engine.journey.length, press = R.engine.tick;
    await R.rec.startRecording(); await R.wait(2000);
    const release = R.engine.tick;
    await R.rec.finishRecording();
    const still = R.engine.playing, rounds = R.engine.journey.length - trail;
    await R.wait(300);
    const on = R.engine.tick; R.engine.stop();
    return { first, home, press, release, still, rounds, on, status: R.rec.getRecording().status, clips: await Promise.all(R.vox().map(async (c: { start: number; mute: boolean; length: number; asset: string }) => ({ start: c.start, mute: c.mute, length: c.length, asset: c.asset, heard: await R.clicks(c) }))), toasts: R.toasts };
  });
  console.log(JSON.stringify({ ...r, clips: r.clips.map((c) => ({ ...c, asset: c.asset === r.first ? 'old' : 'new', heard: drift(c.heard) })) }));
  expect([r.home, r.still, r.rounds, r.status]).toEqual([0, true, 0, 'ready']);
  expect(r.on).toBeGreaterThan(r.release);
  const heard = r.clips.filter((c) => !c.mute).sort((a, b) => a.start - b.start);
  expect(heard.map((c) => c.asset === r.first)).toEqual([true, false, true]);
  // Within a twentieth of a second of the presses, and the old take goes on after it.
  expect(Math.abs(heard[1].start - r.press)).toBeLessThan(50);
  expect(Math.abs(heard[2].start - r.release)).toBeLessThan(60);
  for (const c of r.clips) for (const d of drift(c.heard)) expect(Math.abs(d)).toBeLessThan(3);
  expect(heard[1].heard.length).toBeGreaterThanOrEqual(3);
  // The old take was silent meanwhile, or each click in the input would be as loud as two.
  for (const c of heard[1].heard) expect(Math.abs(c.h - (0.3 + 0.02 * Math.round(c.at * 2)))).toBeLessThan(0.02);
});

test('what was played along without recording lands on the beat when it is kept afterwards', async ({ page }) => {
  const r = await inPage(page, async (R) => {
    await R.calibrate();
    R.rec.setInput({ remember: true });
    await R.play(1920); await R.wait(3200); R.engine.stop(); await R.wait(200);
    await R.rec.keepPast();
    const [c] = R.vox();
    return { clips: R.vox().length, start: c?.start, heard: c ? await R.clicks(c) : [] };
  });
  console.log(JSON.stringify({ ...r, heard: drift(r.heard) }));
  expect([r.clips, r.start]).toEqual([1, 1920]);
  expect(r.heard.length).toBeGreaterThanOrEqual(5);
  for (const d of drift(r.heard)) expect(Math.abs(d)).toBeLessThan(3);
  r.heard.forEach((h) => expect(Math.abs(h.h - (0.3 + 0.02 * Math.round(h.at * 2)))).toBeLessThan(0.0135));
});
