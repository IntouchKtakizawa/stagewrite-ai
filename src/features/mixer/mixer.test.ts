import { describe, expect, it } from 'vitest';
import { effectOf, ALL_EFFECTS } from '../../audio/fx/registry';
import type { ParamDef } from '../../audio/fx/types';
import { measure } from './bs1770';
import { findEffects } from './catalog';
import { chainsFor, kindOf, VOCAL_PRESETS, vocalPresetOf } from './chains';
import { newProject, newTrack } from '../../state/project';
import { dbToGain } from '../../audio/fx/dsp';
import { KERNELS } from '../../audio/fx/kernels';
import { dB, peak, run, tone as wave } from '../../audio/fx/testing';
import { fillParams } from '../../audio/fx/types';
import { compressorOut, eq3Response, hzToX, levelCurve, pitchOf, xToHz } from './curves';
import { matchTrim, measureLoudness } from './loudness';
import { replaceInserts, setInsertParams, setMasterStyle } from '../../state/mixer';
import { finishOf } from './finish';
import { fromRecipes } from './inserts';
import { MASTER_PRESETS, masterChain } from './masterPresets';
import { parsePresets } from './presets';
import { nudge, parseValue, tidy } from './values';

const tone = (hz: number, db: number, seconds: number, rate = 48000) => Float32Array.from({ length: seconds * rate }, (_, i) => 10 ** (db / 20) * Math.sin((2 * Math.PI * hz * i) / rate));

describe.each([['own', measure], ['in use', measureLoudness]])('loudness (%s)', (_name, meter) => {
  it.each([44100, 48000])('reads the test tones of EBU Tech 3341 at %i Hz', (rate) => {
    for (const level of [-23, -33]) { const x = tone(1000, level, 5, rate), m = meter([x, x], rate); expect(m.integrated).toBeCloseTo(level, 1); expect(m.shortTermMax).toBeCloseTo(level, 1); expect(m.samplePeak).toBeCloseTo(level, 1); }
  });
  // A low sample rate keeps these long songs quick to measure.
  it('leaves quiet parts out', () => {
    const rate = 16000, x = new Float32Array(rate * 24);
    [[-36, 0, 4], [-23, 4, 20], [-36, 20, 24]].forEach(([level, a, b]) => x.set(tone(1000, level, b - a, rate), a * rate));
    expect(meter([x, x], rate).integrated).toBeCloseTo(-23, 0);
  }, 30000);
  it('measures the range', () => {
    const rate = 16000, x = new Float32Array(rate * 40);
    x.set(tone(1000, -20, 20, rate)); x.set(tone(1000, -30, 20, rate), rate * 20);
    expect(Math.abs(meter([x, x], rate).range - 10)).toBeLessThan(1);
  }, 30000);
  it('finds peaks between the samples', () => {
    const x = Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin((Math.PI / 2) * i + Math.PI / 4)), m = meter([x, x], 48000);
    expect(m.samplePeak).toBeCloseTo(-9.03, 1);
    expect(Math.abs(m.truePeak + 6.02)).toBeLessThan(0.3);
  });
  it('knows silence', () => { const m = meter([new Float32Array(48000), new Float32Array(48000)], 48000); expect([m.integrated, m.truePeak, m.range]).toEqual([-Infinity, -Infinity, 0]); });
});

it('level matching only turns down', () => {
  expect(matchTrim(-10, -16)).toBeCloseTo(0.501, 3);
  expect([matchTrim(-16, -10), matchTrim(-Infinity, -10)]).toEqual([1, 1]);
});

it('every master preset works in this version, with values its effects know, and ends in a limiter', () => {
  for (const preset of MASTER_PRESETS) {
    const chain = masterChain(preset);
    expect(chain.length).toBeGreaterThan(2);
    expect(chain.at(-1)!.type).toBe('limiter');
    for (const r of chain) for (const [id, v] of Object.entries(r.params ?? {})) { const d = effectOf(r.type)!.params.find((x) => x.id === id); expect(d, `${r.type} ${id}`).toBeDefined(); expect(v).toBeGreaterThanOrEqual(d!.min); expect(v).toBeLessThanOrEqual(d!.max); }
  }
});

it('a finish keeps its name when the user sets the drive or the ceiling, and every preset has a sound of its own', () => {
  for (const preset of MASTER_PRESETS) {
    const inserts = fromRecipes(masterChain(preset)), p = setMasterStyle(replaceInserts(newProject(), 'master', inserts), 'clean');
    expect(finishOf(p)).toBe(preset.id);
    expect(finishOf(setInsertParams(p, inserts.at(-1)!.id, { gain: 11, ceiling: -2 }))).toBe(preset.id);
    expect(finishOf(setInsertParams(p, inserts.at(-1)!.id, { release: 300 }))).toBe('own');
  }
});

describe('finding effects', () => {
  it('gives no dry sound for words that ask for space', () => { for (const w of ['reverb', 'room']) { const found = chainsFor(w, 'voice').map((c) => c.id); expect(found.length).toBeGreaterThan(1); expect(found, w).not.toContain('voice-spoken'); } });
  it('by name, use and other words', () => {
    const first = (words: string) => findEffects(words, new Set())[0]?.effects[0]?.id;
    expect(first('delay')).toBe('delay');
    expect([first('limi'), first('echo'), first('vocal zzz')]).toEqual(['limiter', 'delay', undefined]);
    expect(['bass boost', 'autotune', 'auto-tune', 'pan', 'robot', 'muffled', 'compresor', 'equalizer', 'reverb'].map(first)).toEqual(['eq3', 'tune', 'tune', 'gain', 'tune', 'eq3', 'compressor', 'eq3', 'reverb']);
  });
  it('offers a channel the chains for what it plays', () => {
    const p = newProject(), kind = (over: object) => kindOf({ ...p, tracks: [{ ...newTrack('piano', 'T'), id: 't', ...over }] }, 't'), synth = (preset: string) => ({ patch: { type: 'synth' as const, preset, name: '', params: {} } });
    expect([kind({}), kind({ instrument: 'strings' }), kind({ instrument: 'lead' }), kind({ instrument: 'bass' }), kind({ instrument: 'ukulele' }), kind({ kind: 'audio' })]).toEqual(['keys', 'strings', 'synth', 'bass', 'guitar', null]);
    // The sound that was chosen counts, not the instrument the track was made with.
    expect([kind(synth('bass-acid-saw')), kind(synth('ep-tine')), kind(synth('gtr-steel'))]).toEqual(['bass', 'keys', 'guitar']);
    for (const k of ['voice', 'guitar', 'bass', 'keys', 'synth', 'strings', 'drums']) expect(chainsFor('', k)[0].for).toBe(k);
  });
  it('finds the new effects by what people call them', () => { for (const [w, id] of [['vocoder', 'vocoder'], ['talkbox', 'vocoder'], ['chipmunk', 'shifter'], ['formant', 'shifter'], ['tape delay', 'tapedelay'], ['dub', 'tapedelay']]) expect(findEffects(w, new Set()).flatMap((s) => s.effects.map((e) => e.id)), w).toContain(id); });
  it('shows all, favourites first', () => {
    const shelves = findEffects('', new Set(['gain']));
    expect(shelves[0]).toMatchObject({ title: 'Favourites', effects: [{ id: 'gain' }] });
    expect(new Set(shelves.slice(1).flatMap((s) => s.effects.map((e) => e.id))).size).toBe(ALL_EFFECTS.length);
  });
});

describe('values', () => {
  const def = (o: Partial<ParamDef>): ParamDef => ({ id: 'x', name: 'X', min: 0, max: 100, def: 0, unit: '', ...o });
  const hz = def({ min: 20, max: 20000, unit: 'Hz', scale: 'log' });
  it('are read as people type them', () => {
    expect([parseValue(hz, '2.5k'), parseValue(hz, '440 Hz'), parseValue(hz, '1,5 kHz'), parseValue(hz, 'loud')]).toEqual([2500, 440, 1500, null]);
    expect([parseValue(def({ min: -60, max: 0, unit: 'dB' }), '−18 dB'), parseValue(def({ unit: 's' }), '250 ms'), parseValue(def({ max: 2000, unit: 'ms' }), '1 s'), parseValue(def({ min: 1, max: 20, unit: ':1' }), '4:1')]).toEqual([-18, 0.25, 1000, 4]);
  });
  it('always move on a key press, and stay within the limits', () => {
    for (const d of [hz, def({ min: -18, max: 18, unit: 'dB' }), def({ min: 0, max: 200, unit: '%' }), def({ min: 0, max: 4, step: 1 })]) { const v = tidy(d, (d.min + d.max) / 3); expect(nudge(d, v, 1)).toBeGreaterThan(v); expect(nudge(d, v, -1)).toBeLessThan(v); expect(nudge(d, d.max, 10)).toBe(d.max); }
  });
});

describe('pictures', () => {
  it('draw what the effects do', () => {
    const p = { low: -6, mid: 0, high: 4, lowHz: 120, midHz: 1000, highHz: 8000 };
    expect(eq3Response(p, 25, 48000)).toBeCloseTo(-6, 0);
    expect(Math.abs(eq3Response(p, 1000, 48000))).toBeLessThan(0.3);
    expect(xToHz(hzToX(440))).toBeCloseTo(440);
    const c = { threshold: -20, ratio: 4, knee: 6 };
    expect([compressorOut(c, -40), compressorOut(c, 0)]).toEqual([-40, -15]);
    expect(compressorOut({ ...c, knee: 0 }, -20)).toBe(-20);
  });
  it('draw the levels a gate, an expander and a limiter give', () => {
    for (const [id, set] of [['expander', { threshold: -30, ratio: 3, knee: 6, range: 20 }], ['gate', { threshold: -30, range: 24 }], ['limiter', { gain: 12, ceiling: -3 }]] as const) {
      const fx = KERNELS.find((k) => k.id === id)!, p = fillParams(fx.params, set), curve = levelCurve(id)!;
      for (const level of [-55, -42, -34, -24, -6]) { const x = wave(1000, dbToGain(level), 1.5); expect(Math.abs(dB(peak(run(fx, set, x).l, 1.2, 1.45)) - curve(p, level)), `${id} ${level}`).toBeLessThan(0.7); }
    }
  });
  it('name notes', () => expect([pitchOf(69), pitchOf(60.4), pitchOf(0)]).toEqual([{ name: 'A4', cents: 0 }, { name: 'C4', cents: 40 }, null]));
});

it('recognises all eight quick vocal presets and only labels an unchanged chain', () => {
  expect(VOCAL_PRESETS.map((c) => c.name)).toEqual(['Midnight R&B', 'Modern Trap', 'Clean Rap', 'Dreamy Rap', 'Aggressive Rap', 'Telephone Vocal', 'Ad-lib', 'Natural Studio']);
  for (const c of VOCAL_PRESETS) {
    const inserts = fromRecipes(c.inserts);
    expect(vocalPresetOf(inserts)?.id).toBe(c.id);
    expect(vocalPresetOf([{ ...inserts[0], on: false }, ...inserts.slice(1)])).toBeUndefined();
    const def = effectOf(inserts[0].type)!.params[0], params = { ...inserts[0].params, [def.id]: inserts[0].params[def.id] === def.min ? def.max : def.min };
    expect(vocalPresetOf([{ ...inserts[0], params }, ...inserts.slice(1)])).toBeUndefined();
  }
  expect(vocalPresetOf([])).toBeUndefined();
});

it('saved presets survive damage', () => {
  expect(parsePresets('nonsense')).toEqual({ effects: {}, channels: [] });
  expect(parsePresets(JSON.stringify({ effects: { eq3: [{ name: ' Air ', params: { high: 3, low: 'x' } }, 4] }, channels: [{ id: 'a', name: '', inserts: [{ type: 'eq3', params: null }, {}] }] }))).toEqual({
    effects: { eq3: [{ name: 'Air', params: { high: 3 } }] }, channels: [{ id: 'a', name: 'Preset', inserts: [{ type: 'eq3', on: true, params: {} }] }],
  });
});
