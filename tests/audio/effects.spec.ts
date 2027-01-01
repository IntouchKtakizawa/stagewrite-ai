// Every effect, run by the browser in its audio thread and measured on the samples that come out.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

/** Helpers that live in the page: a sound with something for every effect to work on, and a way to put it through one. */
async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [registry, host, desk, { importAudio }, { encodeWav }, assets] = await Promise.all([load('/src/audio/fx/registry.ts'), load('/src/audio/fx/host.ts'), load('/src/audio/desk.ts'), load('/src/audio/clips/buffers.ts'), load('/src/audio/wav.ts'), load('/src/state/assets.ts')]);
  const rate = 48000;
  let seed = 11; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
  /** Hits of a low and a high tone with hissing in between, different on each side, then silence. */
  const material = (seconds: number, ring = 0) => {
    const l = new Float32Array(Math.round((seconds + ring) * rate)), r = new Float32Array(l.length);
    for (let i = 0; i < seconds * rate; i++) { const t = i / rate, hit = Math.exp(-((t * 4) % 1) * 4), hiss = noise() * 0.15 * Math.exp(-(((t + 0.12) * 4) % 1) * 12); l[i] = hit * (0.3 * Math.sin(2 * Math.PI * 110 * t) + 0.12 * Math.sin(2 * Math.PI * 1760 * t)) + hiss; r[i] = hit * (0.25 * Math.sin(2 * Math.PI * 110 * t) + 0.12 * Math.sin(2 * Math.PI * 2640 * t)) + hiss * 0.6; }
    return [l, r];
  };
  /** Through the effects by the same code that songs use, `latency` taken off. */
  const through = async (inserts: object[], sound: Float32Array[]) => {
    const ctx = new OfflineAudioContext(2, sound[0].length + rate * 0.1, rate), buffer = ctx.createBuffer(2, sound[0].length, rate), source = ctx.createBufferSource(), errors: string[] = [];
    sound.forEach((x, c) => buffer.copyToChannel(x as Float32Array<ArrayBuffer>, c));
    source.buffer = buffer;
    await host.prepareFx(ctx, inserts);
    let at: AudioNode = source, late = 0;
    for (const i of inserts) { const n = host.makeFx(ctx, i, (m: string) => errors.push(m)); if (!n) continue; at.connect(n.input); at = n.output; late += n.latency; }
    at.connect(ctx.destination); source.start();
    const t = performance.now(), out = await ctx.startRendering(), ms = performance.now() - t, skip = Math.round(late * rate);
    return { out: [0, 1].map((c) => out.getChannelData(c).slice(skip, skip + sound[0].length)), ms, errors };
  };
  const rms = (x: Float32Array, a = 0, b = x.length / rate) => { let s = 0; const i0 = Math.round(a * rate), i1 = Math.round(b * rate); for (let i = i0; i < i1; i++) s += x[i] * x[i]; return Math.sqrt(s / (i1 - i0)); };
  const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
  const difference = (a: Float32Array, b: Float32Array) => { let d = 0; for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs(a[i] - b[i])); return d; };
  const store = async (name: string, channels: Float32Array[]) => (await importAudio(await (await encodeWav(channels, rate, 24)).arrayBuffer(), name, 'audio/wav')).info.id as string;
  Object.assign(window, { E: { registry, host, Desk: desk.Desk, assets, rate, material, through, rms, db, difference, store, fx: registry.newInsert } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (E: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.E)`) as Promise<R>;

interface Row { id: string; name: string; finite: boolean; level: number; differs: number; bypass: number; errors: string[]; twice: number }

test('every effect works in the audio thread: audible, different, and gone when bypassed', async ({ page }) => {
  const rows = await inPage(page, async (E) => {
    const sound = E.material(1.5), rows: Row[] = [];
    for (const e of E.registry.EFFECTS) {
      // At its defaults an effect may rightly do nothing, so take a preset, or the last choice where there is none.
      // The noise reduction changes nothing before it knows a noise, so it gets a loud one.
      const set = e.id === 'denoise' ? Object.fromEntries(e.params.map((d: { id: string; def: number }) => [d.id, /^n\d/.test(d.id) ? -80 : d.def])) : e.presets?.[0]?.params ?? Object.fromEntries(e.params.map((d: { id: string; max: number }) => [d.id, d.max]));
      const i = E.fx(e.id, set), a = await E.through([i], sound), b = await E.through([i], sound), off = await E.through([{ ...i, on: false }], sound);
      rows.push({ id: e.id, name: e.presets?.[0]?.name ?? 'all up', finite: a.out.every((x: Float32Array) => x.every(Number.isFinite)), level: E.db(E.rms(a.out[0]) / E.rms(sound[0])), differs: E.difference(a.out[0], sound[0]) + E.difference(a.out[1], sound[1]), bypass: Math.max(E.difference(off.out[0], sound[0]), E.difference(off.out[1], sound[1])), errors: [...a.errors, ...off.errors], twice: E.difference(a.out[0], b.out[0]) });
    }
    return rows;
  });
  for (const r of rows) console.log(`${r.id.padEnd(12)} ${r.name.padEnd(26)} ${r.level.toFixed(1).padStart(6)} dB  differs by ${r.differs.toFixed(3)}`);
  for (const r of rows) {
    expect.soft(r.finite, r.id).toBe(true); expect.soft(r.errors, r.id).toEqual([]);
    // With every control up the tuner is set to silent.
    if (r.id === 'tuner') expect.soft(r.level, r.id).toBeLessThan(-100); else expect.soft(r.level, r.id).toBeGreaterThan(-30);
    expect.soft(r.level, r.id).toBeLessThan(20);
    if (r.id === 'loudness') expect.soft(r.differs, r.id).toBe(0); else expect.soft(r.differs, r.id).toBeGreaterThan(0.01);
    expect.soft(r.bypass, `${r.id} bypassed`).toBeLessThan(1e-6);
    expect.soft(r.twice, `${r.id} rendered twice`).toBeLessThan(1e-6);
  }
});

test('the convolution reverb answers with the file it is given, at once and for as long as it is told', async ({ page }) => {
  const r = await inPage(page, async (E) => {
    const { rate } = E, file = new Float32Array(rate); file[0] = 0.5; file[4800] = -0.25; file[24000] = 0.125;
    const id = await E.store('ir', [file, file]), click = [new Float32Array(rate * 2), new Float32Array(rate * 2)]; click[0][1000] = click[1][1000] = 1;
    const set = { mix: 100, lowcut: 20, highcut: 20000, length: 12 }, wet = await E.through([{ ...E.fx('convolution', set), asset: id }], click);
    // The two filters after it spread a click a little, so add up the few samples around each place.
    const near = (x: Float32Array, i: number) => { let s = 0; for (let k = i; k < i + 12; k++) s += x[k]; return s; };
    const x = wet.out[0], hits = [near(x, 1000), near(x, 5800), near(x, 25000)], before = E.rms(x, 0, 0.0205);
    const short = (await E.through([{ ...E.fx('convolution', { ...set, length: 0.3 }), asset: id }], click)).out[0], late = (await E.through([{ ...E.fx('convolution', { ...set, predelay: 100 }), asset: id }], click)).out[0];
    const dry = (await E.through([{ ...E.fx('convolution', { ...set, mix: 0 }), asset: id }], click)).out[0];
    const one = [click[0], new Float32Array(rate * 2)], room = (await E.through([E.fx('convolution', { mix: 100, room: 3 })], one)).out, noise = E.material(2);
    const level = E.db(E.rms((await E.through([E.fx('convolution', { mix: 100 })], noise)).out[0], 0.5, 2) / E.rms(noise[0], 0.5, 2));
    return { hits, before, short: near(short, 25000), late: near(late, 5800), dry: E.difference(dry, click[0]), left: E.db(E.rms(room[0], 0.1, 0.6)), right: E.db(E.rms(room[1], 0.1, 0.6)), level };
  });
  console.log(JSON.stringify(r));
  expect(r.before).toBe(0);
  expect(r.hits[1] / r.hits[0]).toBeCloseTo(-0.5, 1); expect(r.hits[2] / r.hits[0]).toBeCloseTo(0.25, 1); expect(r.hits[0]).toBeGreaterThan(0.5);
  expect(Math.abs(r.short)).toBeLessThan(0.02); expect(r.late).toBeGreaterThan(0.5); expect(r.dry).toBeLessThan(1e-6);
  // A sound on the left is answered from both sides.
  expect(Math.abs(r.left - r.right)).toBeLessThan(4); expect(Math.abs(r.level)).toBeLessThan(10);
});

test('a missing impulse response stops the export, unless the effect is bypassed, and spares other effects', async ({ page }) => {
  const r = await inPage(page, async (E) => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [schema, project, daw, { renderArrangement }, { renderPcm }, mix] = await Promise.all([load('/src/state/schema.ts'), load('/src/state/project.ts'), load('/src/state/daw.ts'), load('/src/audio/arrange.ts'), load('/src/audio/renderAudio.ts'), load('/src/audio/mix.ts')]);
    const base = project.newProject(), track = { ...project.newTrack('piano', 'Audio'), id: 't1', kind: 'audio', volume: 1 }, tone = await E.store('tone', E.material(1));
    const render = async (inserts: object[]) => {
      const p = schema.parseProject({ ...base, bpm: 120, tracks: [track], sections: [{ ...base.sections[0], chords: [], notes: {}, bars: 1, repeat: 1 }], playback: { ...base.playback, drumsOn: false }, master: { style: 'clean', volume: 1 } });
      p.clips = [daw.newClip({ trackId: 't1', name: 'x', asset: tone, start: 0, length: 1 })]; p.strips = { t1: { inserts, sends: [], output: 'master' } };
      try { const out = await renderPcm(renderArrangement(p), { bpm: 120, humanize: false, mix: mix.mixLevels(p), sampleRate: 48000, bits: 24, project: p }); return E.db(E.rms(out[0], 0, 1)) as number; } catch (e) { return (e as Error).message; }
    };
    const gone = { ...E.fx('convolution'), asset: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, ir = await E.store('ir', [E.material(0.4)[0]]);
    const plain = await render([]), present = await render([{ ...E.fx('convolution', { mix: 40 }), asset: ir }]), missing = await render([gone]), bypassed = await render([{ ...gone, on: false }]);
    // Live: the effect with the missing file is taken out with a message, the one beside it goes on, and the file is found once it is there.
    const ctx = new OfflineAudioContext(2, 48000, 48000), failed: string[] = [], quiet = E.fx('gain', { gain: -12 }), spec = { strips: { a: { inserts: [gone, quiet], sends: [], output: 'master' } }, buses: [], master: { style: 'clean', volume: 1 }, lanes: [], stereo: [] };
    const desk = new E.Desk(ctx, spec); desk.onFailure = (id: string, m: string) => failed.push(`${id === gone.id} ${m}`);
    desk.setMix({ a: { gain: 1, pan: 0 } }); desk.voices('a'); desk.apply(spec);
    for (let k = 0; k < 100 && !(failed.length && desk.node('a', quiet.id)); k++) await new Promise((ok) => { setTimeout(ok, 20); });
    const wait = async (id: string) => { for (let k = 0; k < 150 && !desk.node('a', id); k++) await new Promise((ok) => { setTimeout(ok, 20); }); return !!desk.node('a', id); };
    const beside = !!desk.node('a', quiet.id), without = !!desk.node('a', gone.id);
    const bytes = await E.assets.assetBytes(ir);
    await E.assets.writeAudio([['data', gone.asset, bytes], ['info', gone.asset, { ...(await E.assets.getAsset(ir)), id: gone.asset }]]); E.assets.assetsChanged();
    desk.retry(); const found = await wait(gone.id);
    // Choosing another file is enough as well.
    const lost = { ...E.fx('convolution'), asset: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }, using = (i: object) => ({ ...spec, strips: { a: { inserts: [i], sends: [], output: 'master' } } });
    desk.apply(using(lost)); for (let k = 0; k < 150 && failed.length < 2; k++) await new Promise((ok) => { setTimeout(ok, 20); });
    desk.apply(using({ ...lost, asset: ir })); const replaced = await wait(lost.id);
    return { plain, present, missing, bypassed, failed, beside, without, found, replaced };
  });
  console.log(JSON.stringify(r));
  expect(typeof r.plain).toBe('number'); expect(typeof r.present).toBe('number'); expect(r.present).not.toBe(r.plain);
  expect(r.missing).toMatch(/Convolution reverb: its audio file is not on this device/);
  expect(r.bypassed).toBeCloseTo(r.plain as number, 5);
  expect(r.failed).toHaveLength(2); expect(r.failed[0]).toMatch(/^true .*not on this device/);
  expect(r).toMatchObject({ beside: true, without: false, found: true, replaced: true });
});

test('automation moves the convolution reverb and lets go of it again', async ({ page }) => {
  const r = await inPage(page, async (E) => {
    const { rate } = E, ctx = new OfflineAudioContext(2, rate * 3, rate), i = E.fx('convolution', { mix: 0 }), file = new Float32Array(480); file[0] = 1;
    const id = await E.store('spike', [file, file]), insert = { ...i, asset: id };
    await E.host.prepareFx(ctx, [insert]);
    const n = E.host.makeFx(ctx, insert, () => {}), src = ctx.createConstantSource();
    src.connect(n.input); n.output.connect(ctx.destination); src.start();
    const p = n.param('mix'); p.setValueAtTime(100, 1);
    n.apply(insert, new Set(['mix']));
    void ctx.suspend(2).then(() => { n.apply(insert, new Set()); return ctx.resume(); });
    const x = (await ctx.startRendering()).getChannelData(0);
    // The wet path has a low cut, so a constant only comes through dry.
    return { before: x[Math.round(rate * 0.9)], during: x[Math.round(rate * 1.9)], after: x[Math.round(rate * 2.9)], known: n.param('room') };
  });
  expect(r.before).toBeCloseTo(1, 3); expect(Math.abs(r.during)).toBeLessThan(0.01); expect(r.after).toBeCloseTo(1, 3); expect(r.known).toBeNull();
});

test('the convolution reverb changes rooms while it plays, without a gap', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  const r = await inPage(page, async (E) => {
    const { rate } = E, wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
    const run = async (change: object | null, leave = false) => {
      const ctx = new OfflineAudioContext(2, rate * 5, rate), i = E.fx('convolution', { room: 0, mix: 100 }), buffer = ctx.createBuffer(2, rate * 5, rate), src = ctx.createBufferSource();
      E.material(5).forEach((x: Float32Array, c: number) => { let s = c + 3; buffer.copyToChannel(x.map(() => { s = (s * 16807) % 2147483647; return (s / 1073741823.5 - 1) * 0.2; }) as Float32Array<ArrayBuffer>, c); });
      src.buffer = buffer; await E.host.prepareFx(ctx, [i]);
      const n = E.host.makeFx(ctx, i, () => {}); src.connect(n.input); n.output.connect(ctx.destination); src.start();
      void ctx.suspend(2).then(async () => { if (change) { n.apply({ ...i, params: { ...i.params, ...change } }, new Set()); await wait(500); } if (leave) n.dispose(); return ctx.resume(); });
      return (await ctx.startRendering()).getChannelData(0);
    };
    const same = await run(null), hall = await run({ room: 3 }), short = await run({ length: 0.1 });
    await run({ room: 4 }, true); await wait(1300);
    // Loudness every 20 ms from just before the change on.
    const lowest = (x: Float32Array) => { let m = Infinity; for (let t = 1.9; t < 4.9; t += 0.02) m = Math.min(m, E.rms(x, t, t + 0.02)); return E.db(m / E.rms(x, 1, 1.9)); };
    return { before: E.difference(same.slice(0, rate * 1.9), hall.slice(0, rate * 1.9)), hall: E.difference(same.slice(rate * 3), hall.slice(rate * 3)), short: E.difference(same.slice(rate * 3), short.slice(rate * 3)), gaps: [lowest(same), lowest(hall), lowest(short)] };
  });
  console.log(JSON.stringify(r));
  expect(errors).toEqual([]); expect(r.before).toBeLessThan(1e-6); expect(r.hall).toBeGreaterThan(0.05); expect(r.short).toBeGreaterThan(0.02);
  for (const g of r.gaps) expect(g).toBeGreaterThan(-9);
});

test('how much of the processor each effect needs', async ({ page }) => {
  const r = await inPage(page, async (E) => {
    const seconds = 10, sound = E.material(seconds), rows: { id: string; share: number }[] = [];
    const best = async (inserts: object[]) => { let ms = Infinity; for (let k = 0; k < 3; k++) ms = Math.min(ms, (await E.through(inserts, sound)).ms); return ms; };
    await best([]); const empty = await best([]), pass = await best([E.fx('polarity')]);
    for (const e of E.registry.EFFECTS) {
      // The equaliser skips bands that do nothing, and the shifter copies what is not moved, so give them work.
      const set = e.id === 'eq8' ? Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [[`on${n}`, 1], [`g${n}`, 3]])) : e.id === 'filter' ? { env: 24, lfo: 12 } : e.id === 'chorus' ? { voices: 4 } : e.id === 'phaser' ? { stages: 3 } : e.id === 'shifter' ? { pitch: 5, formants: 3 } : e.id === 'vocoder' ? { bands: 3, play: 6 } : {};
      rows.push({ id: e.id, share: ((await best([E.fx(e.id, set)])) - empty) / (seconds * 10) });
    }
    return { rows, empty, pass };
  });
  console.log(`Share of real time on one core, less an empty path (${r.empty.toFixed(0)} ms for 10 s):`);
  for (const x of [...r.rows].sort((a, b) => b.share - a.share)) console.log(`  ${x.id.padEnd(12)} ${x.share.toFixed(2)}%`);
  // Far above what any needs on a quiet machine: this only catches something gone badly wrong.
  for (const x of r.rows) expect.soft(x.share, x.id).toBeLessThan(40);
});

test('an effect comes back by itself when its missing file arrives', async ({ page }) => {
  const r = await inPage(page, async (E) => {
    const { engine } = await import(/* @vite-ignore */ '/src/audio/engine.ts' as string);
    engine.ensure();
    const desk = engine.player.desk, gone = { ...E.fx('convolution'), asset: 'cccccccccccccccccccccccccccccccc' };
    const until = async (ok: () => boolean) => { for (let k = 0; k < 150 && !ok(); k++) await new Promise((done) => { setTimeout(done, 20); }); return ok(); };
    let failed = 0;
    desk.onFailure = () => { failed++; };
    desk.voices('a');
    desk.apply({ strips: { a: { inserts: [gone], sends: [], output: 'master' } }, buses: [], master: { style: 'clean', volume: 1 }, lanes: [], stereo: [] });
    const refused = await until(() => failed > 0), before = !!desk.node('a', gone.id);
    const ir = await E.store('ir', [E.material(0.4)[0]]);
    await E.assets.writeAudio([['data', gone.asset, await E.assets.assetBytes(ir)], ['info', gone.asset, { ...(await E.assets.getAsset(ir)), id: gone.asset }]]);
    E.assets.assetsChanged();
    return { refused, before, after: await until(() => !!desk.node('a', gone.id)) };
  });
  expect(r).toEqual({ refused: true, before: false, after: true });
});

test('effects rest while a track is silent, and come back as if they had not', async ({ page }) => {
  const r = await inPage(page, async (E) => {
    const { rate } = E, gap = 24, one = E.material(1), at = gap * rate, len = at + 2 * rate;
    /** A second of sound, a long silence, and the same second again. */
    const twice = one.map((x: Float32Array) => { const y = new Float32Array(len); y.set(x.subarray(0, rate)); y.set(x.subarray(0, rate), at); return y; });
    const steady = one.map((x: Float32Array) => { const y = new Float32Array(len); for (let i = 0; i < len; i++) y[i] = x[i % rate]; return y; });
    const rows: { id: string; before: number; after: number; first: number; saved: number }[] = [];
    for (const e of E.registry.EFFECTS) {
      // The two oscillators of the vocoder beat against each other, slower than a second. In tune with each other they can be compared.
      const a = await E.through([E.fx(e.id, e.id === 'vocoder' ? { detune: 0 } : {})], twice), b = e.id === 'reverb' ? await E.through([E.fx(e.id)], steady) : null, y = a.out[0];
      let first = 0; while (first < rate && Math.abs(y[at + first]) < 1e-4) first++;
      rows.push({ id: e.id, before: E.db(E.rms(y, 0, 1)), after: E.db(E.rms(y, gap, gap + 1)), first, saved: b ? a.ms / b.ms : 0 });
    }
    // Echoes two seconds apart that hardly fades must not be cut off by the rest.
    const long = await E.through([E.fx('delay', { left: 2000, right: 2000, feedback: 95, mix: 100 })], twice);
    const echoes: number[] = []; for (let t = 2; t < 22; t += 2) echoes.push(E.db(E.rms(long.out[0], t, t + 1)));
    return { rows, echoes, errors: long.errors };
  });
  console.log(r.rows.map((x) => `${x.id} ${x.before.toFixed(1)}/${x.after.toFixed(1)} ${x.first}`).join(', '));
  // These sweep slowly, and are elsewhere in their sweep after the silence, with a rest or without one.
  // The synthesiser of the vocoder runs on through the silence, and only the very first hit meets it before its level is known.
  const sweeps = ['chorus', 'flanger', 'phaser', 'doubler'];
  for (const x of r.rows) { expect.soft(Math.abs(x.after - x.before), x.id).toBeLessThan(sweeps.includes(x.id) ? 12 : x.id === 'vocoder' ? 3.5 : 1); expect.soft(x.first, x.id).toBeLessThan(2400); }
  expect(r.rows.find((x) => x.id === 'reverb')!.saved).toBeLessThan(0.65);
  console.log('cost against steady sound', r.rows.find((x) => x.id === 'reverb')!.saved.toFixed(2), 'echoes', r.echoes.map((x) => x.toFixed(1)).join(' '));
  for (let i = 1; i < r.echoes.length; i++) expect(r.echoes[i] - r.echoes[i - 1]).toBeGreaterThan(-4);
});
