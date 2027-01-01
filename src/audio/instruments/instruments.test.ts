import { afterEach, describe, expect, it, vi } from 'vitest';
import { Biquad } from '../fx/dsp';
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
import { NEW_KITS } from '../../state/format';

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
/** LUFS of the whole of it, with the filters of ITU-R BS.1770 at 48 kHz. */
function weighted(x: Float32Array): number {
  const shelf = new Biquad(RATE), low = new Biquad(RATE);
  shelf.set('highshelf', 1500, Math.SQRT1_2, 4); low.set('highpass', 38, 0.5);
  let s = 0; for (const v of x) s += low.left(shelf.left(v)) ** 2;
  return -0.691 + 10 * Math.log10(s / x.length);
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
  it('have a whole set each, in groups that cut each other off', () => {
    for (const k of KITS.filter((x) => x.id in NEW_KITS)) {
      // The id of a drum is found by what its kit begins with.
      expect(k.id).toMatch(/^[a-z]+$/);
      expect(k.pieces.length, k.id).toBeGreaterThanOrEqual(16);
      expect(k.pieces.length, k.id).toBeLessThanOrEqual(20);
      if (k.id !== 'motion') for (const n of [35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 46, 48, 49, 51]) expect(k.pieces.some((p) => p.note === n), `${k.id} ${n}`).toBe(true);
    }
    for (const k of KITS) for (const p of kitPatch(k).pads) expect(p.choke, `${k.id} ${p.name}`).toBe(/hat/i.test(p.name) ? 1 : /conga/.test(p.name) && p.name !== 'Low conga' ? 2 : /triangle/.test(p.name) ? 3 : 0);
  });
  it('made for an 808 leave it the low end, and those for fast rolls have hats that are over in time', () => {
    const power = (x: Float32Array, a: number, b: number) => { let s = 0; for (let i = Math.round(a * RATE); i < Math.min(x.length, b * RATE); i++) s += x[i] * x[i]; return s; };
    const x = (key: string) => renderDrum(DRUMS[key].spec, RATE, key);
    for (const id of ['drill', 'hardtrap', 'boombap']) { const k = x(`${id}-kick`); expect(10 * Math.log10(power(k, 0.15, 1) / power(k, 0, 1)), id).toBeLessThan(-20); }
    // At 150 beats a minute a thirty-second note is 50 ms.
    for (const id of ['drill', 'hardtrap', 'glitch']) { const h = x(`${id}-hat`), loose = x(`${id}-hat2`), open = x(`${id}-open`); expect(h.length / RATE, id).toBeLessThan(0.05); expect(loose.length).toBeGreaterThan(h.length * 2); expect(open.length).toBeGreaterThan(loose.length * 2); }
  });
  it('are about as loud as they are written down to be, and a beat on one as loud as on another', () => {
    const beats = new Map<string, number>();
    for (const k of KITS) {
      const at = (note: number) => { const p = k.pieces.find((q) => q.note === note); return p ? renderDrum(p.spec, RATE, p.key) : new Float32Array(1); }, out = new Float32Array(RATE * 2);
      const put = (x: Float32Array, beat: number, g: number) => { for (let i = 0, j = beat * RATE / 4; i < x.length && j < out.length; i++, j++) out[j] += x[i] * g; };
      const hat = at(42), kick = at(36), snare = at(38);
      for (let i = 0; i < 8; i++) put(hat, i, 0.7);
      for (const i of [0, 4]) { put(kick, i, 1); put(snare, i + 2, 1); }
      beats.set(k.id, weighted(out));
      if (k.id in NEW_KITS) for (const p of k.pieces) {
        const x = renderDrum(p.spec, RATE, p.key); let sum = 0, best = 0;
        for (let i = 0; i < x.length; i++) { sum += x[i] * x[i]; if (i >= 1440) sum -= x[i - 1440] * x[i - 1440]; best = Math.max(best, sum); }
        // Very short knocks reach full scale first.
        expect(Math.abs(10 * Math.log10(best / 1440) - p.spec.level), p.key).toBeLessThan(4);
      }
    }
    const old = [...beats].filter(([id]) => !(id in NEW_KITS)).map(([, v]) => v).sort((a, b) => a - b), middle = old[old.length >> 1];
    for (const id of Object.keys(NEW_KITS)) expect(Math.abs(beats.get(id)! - middle), `${id} ${beats.get(id)} ${middle}`).toBeLessThan(1.5);
  }, 60_000);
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
