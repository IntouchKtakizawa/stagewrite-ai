import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAW_LIMITS, parsePatch } from '../../state/daw';
import { DRUMS, KITS, kitPatch } from './kits';
import { isDrumSound, renderDrum } from './drums';
import { PRESET_CATEGORIES, PRESETS, SOUNDS } from './presets';
import { KINDS } from './presets/kinds';
import { TRIMS } from './presets/levels';
import { SAMPLER_PARAMS, velocityGain } from './sampler';
import { getSet, installSet, loadSet, registerSet, removeSet, setState, zoneFor, type SampleSet } from './sets';
import { crossfadeLoop } from './sounds';
import { renderModal } from './synth/modal';
import { ENGINE_PARAMS } from './synth/params';
import { pluckSeconds, renderPluck } from './synth/pluck';
import { levelAt } from './voice';
import { contentId } from '../../state/assets';

const RATE = 48000;
/** Pitch by where the sound looks most like itself one period later, read between samples. */
function pitchOf(x: Float32Array, about: number, from = 4800, n = 9600): number {
  const like = (lag: number) => { let s = 0; for (let i = from; i < from + n; i++) s += x[i] * x[i + lag]; return s; };
  // Several periods later the same error is several times easier to see.
  const rounds = Math.max(1, Math.round((about * 0.04)));
  const centre = (RATE / about) * rounds;
  let best = 0, at = 0;
  for (let lag = Math.floor(centre * 0.985); lag <= Math.ceil(centre * 1.015); lag++) { const v = like(lag); if (v > best) { best = v; at = lag; } }
  const a = like(at - 1), c = like(at + 1), lag = at + (a - c) / (2 * (a - 2 * best + c));
  return (RATE * rounds) / lag;
}
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

describe('strings and struck sounds', () => {
  const p = { ring: 6, tone: 70, pluck: 18, pick: 60, scrape: 10, stiff: 0, pickup: 0, course: 0, octave: 0, body: 0, bodyMix: 0 };
  it('are in tune from the lowest to the highest key', () => {
    for (const tone of [30, 70, 95]) for (const m of [28, 40, 55, 64, 76, 88]) expect(Math.abs(cents(pitchOf(renderPluck(m, { ...p, tone }, RATE), hz(m), 2400, 4800), hz(m))), `${m} ${tone}`).toBeLessThan(4);
    for (const m of [48, 60, 72]) expect(Math.abs(cents(pitchOf(renderModal(m, { model: 1, ring: 100, bright: 20, mallet: 30, strike: 0, warble: 0 }, RATE), hz(m)), hz(m)))).toBeLessThan(4);
  });
  it('ring for as long as they are told and end in silence', () => {
    for (const x of [renderPluck(52, p, RATE), renderPluck(40, { ...p, ring: 20 }, RATE), renderModal(60, { model: 9, ring: 400, bright: 50, mallet: 60, strike: 10, warble: 0 }, RATE)]) {
      expect(x.length / RATE).toBeLessThanOrEqual(8.01);
      expect(Math.abs(x[x.length - 1])).toBeLessThan(1e-4);
      expect(x.every(Number.isFinite)).toBe(true);
    }
    expect(pluckSeconds(40, 4)).toBeGreaterThan(pluckSeconds(76, 4));
  });
  it('come out the same every time', () => expect(renderPluck(60, p, RATE)).toEqual(renderPluck(60, p, RATE)));
});

describe('presets', () => {
  it('have ids of their own and names of their own', () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    expect(new Set(SOUNDS.map((s) => s.name)).size).toBe(SOUNDS.length);
    expect(PRESETS.length).toBeGreaterThanOrEqual(250);
    for (const c of PRESET_CATEGORIES) expect(PRESETS.filter((p) => p.category === c).length, c).toBeGreaterThanOrEqual(20);
  });
  it('fill every kind of instrument that someone may look for, and none is left out', () => {
    expect(Object.fromEntries(KINDS.map(([name, holds]) => [name, SOUNDS.filter(holds).length]).filter(([, n]) => (n as number) < 6))).toEqual({});
    expect(SOUNDS.filter((s) => !KINDS.some(([, holds]) => holds(s))).map((s) => s.id)).toEqual([]);
  });
  it('all have an envelope, a filter, velocity, a limit of voices and movement', () => {
    for (const [engine, defs] of Object.entries(ENGINE_PARAMS)) for (const id of ['attack', 'decay', 'sustain', 'release', 'cutoff', 'reso', 'velocity', 'voices', 'lfoRate', 'lfoPitch', 'lfoFilter', 'lfoAmp']) expect(defs.some((d) => d.id === id), `${engine} ${id}`).toBe(true);
  });
  it('have a level that was measured', () => expect(PRESETS.filter((p) => !(p.id in TRIMS)).map((p) => p.id)).toEqual([]));
  it('only set controls that exist, within their range', () => {
    const wrong = PRESETS.flatMap((p) => Object.entries(p.params).filter(([id, v]) => { const d = ENGINE_PARAMS[p.engine].find((x) => x.id === id); return !d || v < d.min || v > d.max; }).map(([id, v]) => `${p.id}.${id}=${v}`));
    expect(wrong).toEqual([]);
  });
  it('survive being saved in a song', () => { for (const s of SOUNDS) expect(parsePatch(JSON.parse(JSON.stringify(s.patch))), s.id).toEqual(s.patch); });
  it('have controls that a song can keep', () => {
    for (const list of [...Object.values(ENGINE_PARAMS), SAMPLER_PARAMS]) {
      expect(new Set(list.map((d) => d.id)).size).toBe(list.length);
      expect(list.length).toBeLessThanOrEqual(DAW_LIMITS.params);
      for (const d of list) { expect(d.id).toMatch(/^[A-Za-z0-9]+$/); expect(d.def).toBeGreaterThanOrEqual(d.min); expect(d.def).toBeLessThanOrEqual(d.max); }
    }
  });
});

describe('drum kits', () => {
  it('cover the usual drums on the usual keys', () => {
    expect(KITS.length).toBeGreaterThanOrEqual(12);
    for (const k of KITS) {
      const notes = k.pieces.map((p) => p.note);
      expect(new Set(notes).size).toBe(notes.length);
      for (const n of [36, 38, 39]) expect(notes, `${k.id} ${n}`).toContain(n);
      expect(kitPatch(k).pads.every((p) => isDrumSound(p.sound.replace('drum:', '')))).toBe(true);
    }
    expect(KITS.filter((k) => [36, 37, 38, 39, 42, 46, 49, 51].every((n) => k.pieces.some((p) => p.note === n))).length).toBeGreaterThanOrEqual(12);
  });
  it('are heard, clean, and different in every kit', () => {
    const seen = new Map<string, string>();
    for (const [key, d] of Object.entries(DRUMS)) {
      const x = renderDrum(d.spec, RATE, key);
      let peak = 0, sum = 0; for (const v of x) { peak = Math.max(peak, Math.abs(v)); sum += v; }
      expect(peak, key).toBeGreaterThan(0.02);
      expect(peak, key).toBeLessThanOrEqual(1);
      expect(Math.abs(sum / x.length), key).toBeLessThan(0.004);
      expect(Math.abs(x[x.length - 1]), key).toBeLessThan(0.001);
      const recipe = JSON.stringify(d.spec);
      expect(seen.get(recipe), key).toBeUndefined();
      seen.set(recipe, key);
    }
  }, 60_000);
});

describe('envelopes, velocity and loops', () => {
  it('rises, falls and holds', () => {
    const e = { attack: 0.1, decay: 0.3, sustain: 0.5, release: 1 };
    expect(levelAt(e, 0.05)).toBeCloseTo(0.5);
    expect(levelAt(e, 0.1)).toBeCloseTo(1);
    expect(levelAt(e, 2)).toBeCloseTo(0.5);
  });
  it('listens to the key only as much as it is told to', () => { expect(velocityGain(0.2, 0)).toBe(1); expect(velocityGain(1, 1)).toBe(1); expect(velocityGain(0.2, 1)).toBeLessThan(velocityGain(0.2, 0.5)); });
  it('joins the end of a loop to what comes before its start', () => {
    const x = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i * 0.1)), out = x.slice();
    crossfadeLoop(x, out, 300, 700, 100);
    expect(out[699]).toBeCloseTo(x[299], 1);
    expect(out[600]).toBeCloseTo(x[600], 1);
    expect(out[299]).toBe(x[299]);
  });
});

describe('sets of recordings', () => {
  const bytes = new TextEncoder().encode('sound').buffer as ArrayBuffer;
  const make = async (over: Partial<SampleSet> = {}): Promise<SampleSet> => ({ id: 'test', name: 'Test', category: 'Keys', credit: 'Nobody', base: 'https://example.invalid/', files: [{ name: 'a', bytes: 5, hash: await contentId(bytes) }, { name: 'b', bytes: 5, hash: await contentId(bytes) }], zones: [{ file: 'a', root: 48, lo: 40, hi: 55 }, { file: 'b', root: 72, lo: 60, hi: 80, velLo: 64 }], ...over });
  let forget = () => {};
  afterEach(async () => { await removeSet('test'); forget(); });

  it('are fetched only when asked, with progress, and can be removed again', async () => {
    forget = registerSet(await make());
    expect(await setState('test')).toBe('absent');
    expect(await loadSet('test', {} as BaseAudioContext)).toBe(false);
    const seen: number[] = [], fetcher = vi.fn(async () => new Response(bytes.slice(0)));
    await installSet('test', { fetcher: fetcher as unknown as typeof fetch, onProgress: (x) => seen.push(x) });
    expect(seen).toEqual([0.5, 1]);
    expect(await setState('test')).toBe('installed');
    await installSet('test', { fetcher: fetcher as unknown as typeof fetch });
    expect(fetcher).toHaveBeenCalledTimes(2);
    await removeSet('test');
    expect(await setState('test')).toBe('absent');
  });
  it('refuse damaged files and say why nothing arrived', async () => {
    forget = registerSet(await make());
    await expect(installSet('test', { fetcher: (async () => new Response('other')) as unknown as typeof fetch })).rejects.toThrow('damaged');
    await expect(installSet('test', { fetcher: (async () => new Response('', { status: 404 })) as unknown as typeof fetch })).rejects.toThrow('could not be fetched');
    expect(await setState('test')).toBe('absent');
    expect(getSet('nothing')).toBeUndefined();
    expect(await setState('nothing')).toBe('unknown');
    await expect(installSet('nothing')).rejects.toThrow('not known');
  });
  it('answer every key with the nearest recording', async () => {
    const s = await make();
    expect(zoneFor(s, 50, 1)?.file).toBe('a');
    expect(zoneFor(s, 70, 1)?.file).toBe('b');
    // Nothing covers the key when it is played softly, so what may be played softly is stretched.
    expect(zoneFor(s, 70, 0.2)?.file).toBe('a');
    expect(zoneFor(s, 20, 1)?.file).toBe('a');
  });
});
