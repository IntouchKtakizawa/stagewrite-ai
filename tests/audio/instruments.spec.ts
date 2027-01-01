// Samplers, pads and the synthesiser, measured on single notes and on exported songs.
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(setup); });

async function setup() {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [m, { importAudio }, { encodeWav }, daw, inst, presets, params, kits, player, voice] = await Promise.all([
    load('/tests/audio/measure.ts'), load('/src/audio/clips/buffers.ts'), load('/src/audio/wav.ts'), load('/src/state/daw.ts'), load('/src/audio/instruments/index.ts'), load('/src/audio/instruments/presets/index.ts'), load('/src/audio/instruments/synth/params.ts'), load('/src/audio/instruments/kits.ts'), load('/src/audio/player.ts'), load('/src/audio/instruments/voice.ts')]);
  /** Keep a sound in the store and get the way to name it. */
  const sound = async (name: string, seconds: number, f: (t: number, i: number) => number) => {
    const x = Float32Array.from({ length: Math.round(48000 * seconds) }, (_, i) => f(i / 48000, i));
    return `asset:${(await importAudio(await (await encodeWav([x, x], 48000, 24)).arrayBuffer(), name, 'audio/wav')).info.id}`;
  };
  const sine = (hz: number, amp = 0.5) => (t: number) => amp * Math.sin(2 * Math.PI * hz * t);
  const sampler = (s: string, p = {}) => ({ type: 'sampler', name: 's', sound: s, params: p });
  const pads = (list: object[]) => ({ type: 'pads', name: 'p', pads: list.map((p) => ({ ...daw.PAD_DEFAULTS, name: 'x', ...p })) });
  const synth = (preset: string, p = {}) => ({ type: 'synth', preset, name: preset, params: p });
  const note = (pitch: number, time: number, dur: number, vel = 0.8) => ({ pitch, time, dur, vel });
  /** Biggest jump between two samples, against what the sound itself does. */
  const jump = (x: Float32Array, a: number, b: number) => { let w = 0; for (let i = Math.round(a * 48000); i < b * 48000; i++) w = Math.max(w, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2])); return w; };
  Object.assign(window, { T: { ...m, sound, sine, sampler, pads, synth, note, jump, daw, ...inst, ...presets, ...params, ...kits, Player: player.Player, levelAt: voice.levelAt } });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const inPage = <R,>(page: Page, fn: (T: any) => Promise<R>) => page.evaluate(`(${fn.toString()})(window.T)`) as Promise<R>;

test('a sampler plays in tune, from the right place and in the right direction', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    // 440 Hz in the first half and 880 Hz in the second, so that places in the sound can be told apart.
    const s = await T.sound('halves', 2, (t: number) => 0.5 * Math.sin(2 * Math.PI * (t < 1 ? 440 : 880) * t));
    const at = async (p: object, pitch: number, hz: number, a = 0.2, b = 0.45, d = 0.6) => { const [x] = await T.play(T.sampler(s, p), [T.note(pitch, 0, d, 1)], d + 0.2); return T.db(T.strength(x, hz, a, b)); };
    const tune = async (p: object, pitch: number, hz: number) => { const [x] = await T.play(T.sampler(s, p), [T.note(pitch, 0, 0.8, 1)], 1); return T.tuning(x, hz, 0.02, 0.48).cents; };
    return {
      cents: [await tune({ root: 69 }, 69, 440), await tune({ root: 69 }, 81, 880), await tune({ root: 57 }, 60, 523.251), await tune({ root: 69, tune: -2.5 }, 69, 440 * 2 ** (-2.5 / 12))],
      plain: await at({ root: 60 }, 60, 440), start: await at({ root: 60, start: 0.5 }, 60, 880), startOld: await at({ root: 60, start: 0.5 }, 60, 440),
      reverse: await at({ root: 60, reverse: 1 }, 60, 880), reverseEnd: await at({ root: 60, reverse: 1, end: 0.5 }, 60, 440),
      afterEnd: await at({ root: 60, end: 0.1 }, 60, 440, 0.25, 0.5),
    };
  });
  r.cents.forEach((c) => expect(Math.abs(c)).toBeLessThanOrEqual(2));
  for (const v of [r.plain, r.start, r.reverse, r.reverseEnd]) expect(v).toBeGreaterThan(-8);
  expect(r.startOld).toBeLessThan(-40);
  expect(r.afterEnd).toBeLessThan(-100);
});

test('a loop goes on without a click for as long as the key is down', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    // The loop does not fit the wave, so without a crossfade it has to click.
    const s = await T.sound('tone', 1, T.sine(333.3)), p = { root: 60, loop: 1, loopStart: 0.4, loopEnd: 0.6137, release: 0.1 };
    const run = async (x: object, d = 3) => (await T.play(T.sampler(s, { ...p, ...x }), [T.note(60, 0, d, 1)], d + 0.5))[0];
    const soft = await run({ xfade: 0.05 }), hard = await run({ xfade: 0 }), off = await run({ loop: 0 }), high = await run({ xfade: 0.05 });
    return { level: T.db(T.rms(soft, 2, 2.9)), soft: T.jump(soft, 0.1, 2.9), hard: T.jump(hard, 0.1, 2.9), own: T.jump(off, 0.1, 0.9), off: T.rms(off, 1.1, 2), after: T.db(T.rms(soft, 3.2, 3.5)), same: high.length };
  });
  expect(r.level).toBeGreaterThan(-13);
  expect(r.hard).toBeGreaterThan(r.own * 10);
  expect(r.soft).toBeLessThan(r.own * 2);
  expect(r.off).toBe(0);
  expect(r.after).toBeLessThan(-80);
});

test('envelopes, velocity, one-shot and release do what their controls say', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const s = await T.sound('tone', 4, T.sine(500, 0.5)), full = 0.5 / Math.SQRT2;
    const run = async (p: object, d = 1, vel = 1, pitch = 60) => (await T.play(T.sampler(s, { root: 60, ...p }), [T.note(pitch, 0, d, vel)], 4.5))[0];
    const lvl = (x: Float32Array, t: number) => T.db(T.rms(x, t - 0.01, t + 0.01) / full);
    const e = await run({ attack: 0.4, decay: 0.3, sustain: 0.25, release: 0.5 }, 1.5), shape = { attack: 0.4, decay: 0.3, sustain: 0.25, release: 0.5 };
    const short = await run({ release: 0.05 }), long = await run({ release: 1 }), shot = await run({ oneShot: 1 }, 0.1), held = await run({ oneShot: 0 }, 0.1);
    const v = async (vel: number, sense: number) => lvl(await run({ velocity: sense }, 1, vel), 0.5);
    return {
      attack: [lvl(e, 0.2), T.db(T.levelAt(shape, 0.2))], decay: [lvl(e, 0.5), T.db(T.levelAt(shape, 0.5))], sustain: lvl(e, 1.4), done: lvl(e, 2.1),
      short: lvl(short, 1.08), longMid: lvl(long, 1.25), longEnd: lvl(long, 2.1), shot: lvl(shot, 3), held: lvl(held, 1),
      velocity: [await v(1, 1), await v(0.5, 1), await v(0.5, 0), await v(0.5, 0.5)],
      synth: await (async () => { const [x] = await T.play(T.synth('lead-square', { sustain: 0, decay: 0.3 }), [T.note(60, 0, 2)], 2.2), [y] = await T.play(T.synth('lead-square'), [T.note(60, 0, 2)], 2.2); return [T.db(T.rms(x, 1, 1.5)), T.db(T.rms(y, 1, 1.5)), T.db(T.rms(y, 2.14, 2.2))]; })(),
    };
  });
  for (const [is, should] of [r.attack, r.decay]) expect(Math.abs(is - should)).toBeLessThan(0.7);
  expect(r.sustain).toBeCloseTo(-12, 0);
  expect(r.done).toBeLessThan(-60);
  expect(r.short).toBeLessThan(-60);
  expect(r.longMid).toBeGreaterThan(-22);
  expect(r.longMid).toBeLessThan(-12);
  expect(r.longEnd).toBeLessThan(-60);
  expect(r.shot).toBeGreaterThan(-1);
  expect(r.held).toBeLessThan(-100);
  expect(r.velocity[0]).toBeCloseTo(0, 0);
  expect(r.velocity[1]).toBeCloseTo(-9, 0);
  expect(r.velocity[2]).toBeCloseTo(0, 0);
  expect(r.velocity[3]).toBeGreaterThan(r.velocity[1] + 3);
  expect(r.synth[0]).toBeLessThan(r.synth[1] - 30);
  expect(r.synth[2]).toBeLessThan(r.synth[1] - 40);
});

test('voices are limited, and a glide starts from the note that still sounds', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const s = await T.sound('long', 4, T.sine(440)), base = { root: 69, sustain: 1 };
    const [two] = await T.play(T.sampler(s, { ...base, voices: 1 }), [T.note(69, 0, 2), T.note(76, 0.5, 1.5)], 2.5), [free] = await T.play(T.sampler(s, base), [T.note(69, 0, 2), T.note(76, 0.5, 1.5)], 2.5);
    const e = 440 * 2 ** (7 / 12), lvl = (x: Float32Array, hz: number, a: number, b: number) => T.db(T.strength(x, hz, a, b));
    const glide = async (patch: object, gap: number) => { const [x] = await T.play(patch, [T.note(57, 0, 0.5), T.note(68, 0.5 + gap, 1)], 2); return lvl(x, 415.305, 0.5 + gap + 0.005, 0.6 + gap); };
    return {
      cut: lvl(two, 440, 0.6, 1.5), kept: lvl(free, 440, 0.6, 1.5), next: lvl(two, e, 0.6, 1.5),
      joined: await glide(T.sampler(s, { ...base, glide: 0.4 }), -0.05), apart: await glide(T.sampler(s, { ...base, glide: 0.4 }), 0.5),
      synthJoined: await glide(T.synth('lead-square', { glide: 0.4, lfoPitch: 0 }), -0.05), synthApart: await glide(T.synth('lead-square', { glide: 0.4, lfoPitch: 0 }), 0.4),
      stringJoined: await glide(T.synth('gtr-clean', { glide: 0.4 }), -0.05), stringApart: await glide(T.synth('gtr-clean', { glide: 0.4 }), 0.4),
    };
  });
  expect(r.cut).toBeLessThan(-70);
  expect(r.kept).toBeGreaterThan(-12);
  expect(r.next).toBeGreaterThan(-12);
  expect(r.joined).toBeLessThan(r.apart - 12);
  expect(r.synthJoined).toBeLessThan(r.synthApart - 9);
  expect(r.stringJoined).toBeLessThan(r.stringApart - 9);
});

test('pads choke each other, whatever order they are planned in', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const long = await T.sound('open', 2, T.sine(700)), tick = await T.sound('closed', 0.05, T.sine(3000));
    const kit = (over = {}) => T.pads([{ note: 46, sound: long, choke: 1, ...over }, { note: 42, sound: tick, choke: 1 }, { note: 36, sound: long, pitch: -12, choke: 0 }]);
    const run = async (p: object, notes: object[]) => { const [x] = await T.play(p, notes, 2.2); return { open: T.db(T.strength(x, 700, 0.6, 1.4)), other: T.db(T.strength(x, 350, 0.6, 1.4)), before: T.db(T.strength(x, 700, 0.1, 0.45)) }; };
    const a = T.note(46, 0, 0.1), b = T.note(42, 0.5, 0.1), c = T.note(36, 0, 0.1);
    const x = await T.play(kit(), [a, b, c], 2.2), y = await T.play(kit(), [b, c, a], 2.2);
    let worst = 0; for (let i = 0; i < x[0].length; i++) worst = Math.max(worst, Math.abs(x[0][i] - y[0][i]));
    return { choked: await run(kit(), [a, b, c]), free: await run(kit(), [a, c]), order: T.db(worst), muted: await run(kit({ mute: true }), [a, c]), solo: await run(kit({ solo: true }), [a, c]) };
  });
  expect(r.choked.before).toBeGreaterThan(-12);
  expect(r.choked.open).toBeLessThan(-80);
  expect(r.choked.other).toBeGreaterThan(-12);
  expect(r.free.open).toBeGreaterThan(-12);
  expect(r.order).toBeLessThan(-90);
  expect(r.muted.open).toBeLessThan(-100);
  expect(r.muted.other).toBeGreaterThan(-12);
  expect(r.solo.open).toBeGreaterThan(-12);
  expect(r.solo.other).toBeLessThan(-100);
});

test('every control of every engine, of the sampler and of a pad changes the sound', async ({ page }) => {
  test.setTimeout(300_000);
  const dead = await inPage(page, async (T) => {
    const out: string[] = [];
    // Two keys that overlap, so that glide, voices and placing have something to do.
    const notes = [T.note(52, 0, 0.7, 0.6), T.note(64, 0.5, 0.6, 0.6)];
    const compare = async (name: string, a: object, b: object) => {
      const x = await T.play(a, notes, 1.8), y = await T.play(b, notes, 1.8);
      let d = 0, s = 0;
      for (const c of [0, 1]) for (let i = 0; i < x[c].length; i++) { d += (x[c][i] - y[c][i]) ** 2; s += x[c][i] ** 2; }
      if (!(10 * Math.log10(d / s) > -45)) out.push(`${name} ${(10 * Math.log10(d / s)).toFixed(1)}`);
    };
    // Controls that shape something are tried with that something turned up.
    const lit = { cutoff: 1800, reso: 6, fenv: 24, fsustain: 40, sustain: 50, decay: 0.4, lfoPitch: 0.2, lfoFilter: 6, lfoAmp: 30, lfoPan: 30, lfoRate: 4, voices: 16 };
    const more: Record<string, object> = { analog: { mix: 50, unison: 3, detune: 0.1, pitchEnv: 5, morph: 20, lfoMix: 20, sub: 20, noise: 20 }, fm: { level2: 50, level3: 50, level4: 50, hold1: 50, hold2: 50, hold3: 50, hold4: 50 }, string: { body: 1, scrape: 30 }, modal: { strike: 40 } };
    const first: Record<string, string> = { analog: 'keys-poly', fm: 'ep-tine', string: 'gtr-nylon', modal: 'vibraphone' };
    for (const [engine, defs] of Object.entries(T.ENGINE_PARAMS) as [string, { id: string; min: number; max: number; def: number; options?: string[] }[]][]) {
      for (const d of defs) {
        const base: Record<string, number> = { ...lit, ...more[engine] }, was = base[d.id] ?? T.synthParams(T.synth(first[engine])).find((x: { id: string }) => x.id === d.id).def;
        const to = d.id === 'voices' ? 1 : d.options ? (was === 0 ? 1 : 0) : was > (d.min + d.max) / 2 ? d.min + (d.max - d.min) * 0.2 : d.min + (d.max - d.min) * 0.7;
        await compare(`${engine}.${d.id}`, T.synth(first[engine], base), T.synth(first[engine], { ...base, [d.id]: to }));
      }
    }
    const s = await T.sound('rich', 1.2, (t: number) => 0.3 * Math.sin(1500 * t) * (1 + Math.sin(9 * t)) + 0.2 * Math.sin(9000 * t));
    const sBase: Record<string, number> = { loop: 1, loopStart: 0.3, loopEnd: 0.5, sustain: 0.5 };
    for (const d of T.SAMPLER_PARAMS) {
      const base = d.id === 'oneShot' ? { sustain: 0.5 } : sBase, was = base[d.id as 'sustain'] ?? d.def;
      const to = d.id === 'voices' ? 1 : d.options ? 1 - was : was > (d.min + d.max) / 2 ? d.min + (d.max - d.min) * 0.2 : d.min + (d.max - d.min) * 0.7;
      await compare(`sampler.${d.id}`, T.sampler(s, base), T.sampler(s, { ...base, [d.id]: to }));
    }
    const pad = { note: 52, sound: s }, other = { note: 64, sound: s };
    for (const [k, v] of Object.entries({ start: 0.3, end: 0.4, gain: 0.4, pan: 0.8, pitch: 5, reverse: true, attack: 0.3, oneShot: false, tone: 900, mute: true, solo: true })) await compare(`pad.${k}`, T.pads([pad, other]), T.pads([{ ...pad, [k]: v }, other]));
    await compare('pad.release', T.pads([{ ...pad, oneShot: false, release: 0.01 }]), T.pads([{ ...pad, oneShot: false, release: 0.5 }]));
    await compare('pad.choke', T.pads([pad, other]), T.pads([{ ...pad, choke: 2 }, { ...other, choke: 2 }]));
    return out;
  });
  expect(dead).toEqual([]);
});

test('live playing gives the same samples as an export', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const s = await T.sound('tone', 1, T.sine(440)), kit = T.kitPatch(T.KITS[0]);
    const patches: Record<string, object> = { analog: T.synth('bass-acid-saw'), fm: T.synth('ep-tine'), string: T.synth('gtr-steel'), modal: T.synth('vibraphone'), sampler: T.sampler(s, { loop: 1, glide: 0.1 }), pads: kit, hits: T.SOUNDS.find((x: { id: string }) => x.id === 'kit-recorded').patch, recorded: T.SOUNDS.find((x: { id: string }) => x.id === 'recorded-epiano').patch, guitar: T.SOUNDS.find((x: { id: string }) => x.id === 'recorded-guitar').patch, zones: { type: 'zones', name: 'z', params: { voices: 1 }, zones: [[48, 50], [57, 60]].map(([root, low]) => ({ sound: s, low: low - 10, high: 127, soft: 0, loud: 127, root, tune: 0.2, gain: 0.7, pan: 0, loopStart: 0.3, loopEnd: 0.8, params: { choke: 1, decay: 0.3, sustain: 0.5 } })) } };
    const live = new AudioContext({ sampleRate: 48000 }), code = 'registerProcessor("tap", class extends AudioWorkletProcessor { process(i) { this.port.postMessage([currentFrame, i[0][0]?.slice() ?? new Float32Array(128)]); return true; } })';
    await live.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    await live.resume();
    const off = new OfflineAudioContext(2, 48000 * 2, 48000), out: Record<string, number> = {};
    for (const [name, patch] of Object.entries(patches)) {
      const notes = name === 'hits' ? [T.note(46, 0, 0.1, 1), T.note(36, 0.1, 0.1, 0.2), T.note(36, 0.3, 0.1, 1), T.note(42, 0.4, 0.1, 0.3), T.note(38, 0.5, 0.1, 0.4), T.note(38, 0.7, 0.1, 1), T.note(42, 0.9, 0.1, 1)] : name === 'pads' ? [T.note(46, 0, 0.1), T.note(36, 0.1, 0.1), T.note(42, 0.4, 0.1), T.note(38, 0.5, 0.1)] : [T.note(48, 0, 0.6), T.note(55, 0.5, 0.5)];
      await T.loadPatches([patch], off);
      const tap = new AudioWorkletNode(live, 'tap', { channelCount: 2, channelCountMode: 'explicit' }), dest = live.createGain(), got: [number, Float32Array][] = [];
      dest.connect(tap).connect(live.destination);
      tap.port.onmessage = (e) => { got.push(e.data); };
      // Notes are handed over one by one, shortly before they are due, as the scheduler does it.
      const start = Math.ceil(((live.currentTime + 0.2) * 48000) / 128) * 128;
      for (const n of notes) {
        while (live.currentTime < start / 48000 + n.time - 0.1) await new Promise((f) => setTimeout(f, 5));
        T.startPatch(live, dest, patch, { ...n, time: start / 48000 + n.time });
      }
      while (live.currentTime < start / 48000 + 1.7) await new Promise((f) => setTimeout(f, 20));
      dest.disconnect();
      // At a few moments Chrome puts a point of an envelope one sample to the side, here as in an export. So the export begins at the same moment.
      const whole = new OfflineAudioContext(2, start + 76800, 48000);
      await T.loadPatches([patch], whole);
      for (const n of notes) T.startPatch(whole, whole.destination, patch, { ...n, time: start / 48000 + n.time });
      const file = [(await whole.startRendering()).getChannelData(0).slice(start)];
      // Chrome sometimes gives the number of the block before once more.
      got.forEach((g, k) => { if (k) g[0] = Math.max(g[0], got[k - 1][0] + 128); });
      let d = 0, e = 0, frames = 0;
      for (const [f, l] of got) for (let i = 0; i < l.length; i++) { const at = f + i - start; if (at < 0 || at >= file[0].length) continue; frames++; d += (l[i] - file[0][at]) ** 2; e += file[0][at] ** 2; }
      out[name] = frames < 70000 ? NaN : 10 * Math.log10(d / e + 1e-20);
    }
    await live.close();
    return out;
  });
  console.log('live against export, dB', JSON.stringify(r));
  for (const v of Object.values(r)) expect(v).toBeLessThan(-50);
});

test('a note joined half way sounds as it would have by then', async ({ page }) => {
  const r = await inPage(page, async (T) => {
    const out: Record<string, number> = {};
    for (const [name, patch] of Object.entries({ analog: T.synth('pad-warm'), fm: T.synth('ep-tine', { lfoPan: 0 }), string: T.synth('gtr-steel'), modal: T.synth('vibraphone', { lfoAmp: 0 }) })) {
      const [a] = await T.play(patch, [T.note(60, 0, 2)], 2), [b] = await T.play(patch, [{ ...T.note(60, 0, 1.2), offset: 0.8 }], 1.2);
      out[name] = T.db(T.rms(b, 0.05, 0.8)) - T.db(T.rms(a, 0.85, 1.6));
    }
    return out;
  });
  for (const v of Object.values(r)) expect(Math.abs(v)).toBeLessThan(1.5);
});

test('sixteen voices of the heaviest sound leave the processor room', async ({ page }) => {
  test.setTimeout(300_000);
  const r = await inPage(page, async (T) => {
    const notes = Array.from({ length: 16 }, (_, i) => T.note(40 + i * 2, 0, 4)), out: [string, number][] = [];
    for (const p of T.PRESETS) {
      const patch = { ...T.presetPatch(p), params: { voices: 16 } };
      // The first time also writes out the notes of strings and bells, which playing does ahead of time.
      if (T.ENGINE_PARAMS[p.engine] !== T.ENGINE_PARAMS.analog && T.ENGINE_PARAMS[p.engine] !== T.ENGINE_PARAMS.fm) continue;
      const t = performance.now();
      await T.play(patch, notes, 4);
      out.push([p.id, (performance.now() - t) / 4000]);
    }
    out.sort((a, b) => b[1] - a[1]);
    // Whatever else the computer is doing can only make a run slower, so the best of a few counts.
    const worst = out.slice(0, 6).map(([id, first]): [string, number] => [id, first]);
    for (const w of worst) for (let i = 0; i < 3; i++) { const t = performance.now(); await T.play({ ...T.synth(w[0]), params: { voices: 16 } }, notes, 4); w[1] = Math.min(w[1], (performance.now() - t) / 4000); }
    worst.sort((a, b) => b[1] - a[1]);
    const written: [string, number][] = [];
    for (const id of ['piano-concert', 'gtr-twelve', 'gong', 'harp']) for (const pitch of [33, 60]) { const t = performance.now(); T.prepareSynth(T.synth(id), [pitch], 48000); written.push([`${id} ${pitch}`, performance.now() - t]); }
    return { worst, middle: out[Math.floor(out.length / 2)], written };
  });
  console.log('share of one core, sixteen voices', JSON.stringify(r));
  expect(r.worst[0][1]).toBeLessThan(0.5);
  for (const [, ms] of r.written) expect(ms).toBeLessThan(250);
});
