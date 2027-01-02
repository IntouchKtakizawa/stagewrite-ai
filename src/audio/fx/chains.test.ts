import { describe, expect, it } from 'vitest';
import { DAW_LIMITS, parseInsert } from '../../state/daw';
import { CHAINS } from './chains';
import { KERNELS } from './kernels';
import { played, rmsDb, run } from './kernels/testVoices';
import { effectOf } from './registry';
import { fillParams } from './types';

const VOICE = ['Clean Studio Vocal', 'Indie Rock Vocal', 'Warm Acoustic Vocal', 'Pop Vocal', 'Dreamy Vocal', 'Telephone Vocal', 'Vintage Radio Vocal', 'Lo-Fi Vocal', 'Wide Backing Vocal', 'Spoken Voice',
  'Modern Rap Vocal', 'Melodic Trap Vocal', 'Heavy Pitch Correction', 'Natural Pitch Correction', 'Airy Pop Vocal', 'Aggressive Rap', 'Robotic Vocal', 'Electronic Vocal', 'Background Harmonies', 'Plate Reverb Vocal', 'Midnight R&B', 'Modern Trap', 'Clean Rap', 'Dreamy Rap', 'Ad-lib', 'Natural Studio'];
const GUITAR = ['Indie Clean', 'Dream Pop', 'Classic Rock', 'Modern Metal', 'Blues', 'Ambient', 'Lo-Fi', 'Acoustic Enhancement', 'Amp and Echo'];
/** Effects that may still be missing from the registry. Any other unknown name is a mistake. */
const PROMISED = new Set(['eq8', 'gate', 'expander', 'transient', 'deesser', 'multiband', 'delay', 'pingpong', 'slapback', 'convolver', 'chorus', 'flanger', 'phaser', 'tremolo', 'vibrato', 'tape', 'tube', 'overdrive', 'distortion', 'fuzz', 'bitcrusher', 'lofi', 'imager', 'filter']);

describe('chains', () => {
  it('has every chain by its name, once', () => {
    expect(CHAINS.filter((c) => c.for === 'voice').map((c) => c.name)).toEqual(VOICE);
    expect(CHAINS.filter((c) => c.for === 'guitar').map((c) => c.name)).toEqual(GUITAR);
    expect(CHAINS.filter((c) => c.for === 'bass').length).toBeGreaterThan(2);
    for (const kind of ['keys', 'synth', 'strings', 'drums'] as const) expect(CHAINS.filter((c) => c.for === kind && c.inserts.some((i) => i.type === 'reverb')).length, `${kind} with a reverb`).toBeGreaterThan(0);
    expect(new Set(CHAINS.map((c) => c.id)).size).toBe(CHAINS.length);
  });

  it('ships all eight rap and R&B vocal presets with fully available effects', () => {
    const names = ['Midnight R&B', 'Modern Trap', 'Clean Rap', 'Dreamy Rap', 'Aggressive Rap', 'Telephone Vocal', 'Ad-lib', 'Natural Studio'];
    for (const name of names) {
      const matches = CHAINS.filter((c) => c.for === 'voice' && c.name === name);
      expect(matches).toHaveLength(1);
      for (const insert of matches[0].inserts) expect(effectOf(insert.type), `${name}: ${insert.type}`).toBeDefined();
    }
    const inserts = (name: string) => CHAINS.find((c) => c.name === name)!.inserts;
    expect(inserts('Clean Rap').some((i) => i.type === 'tune')).toBe(false);
    expect(inserts('Modern Trap').find((i) => i.type === 'tune')?.params.strength).toBe(100);
    expect(inserts('Natural Studio').find((i) => i.type === 'tune')?.params.strength).toBeLessThan(50);
    expect(inserts('Ad-lib').map((i) => i.type)).toEqual(expect.arrayContaining(['shifter', 'doubler', 'pingpong']));
  });

  it.each(CHAINS.map((c) => [`${c.for}: ${c.name}`, c] as const))('%s uses effects and controls that exist, within their limits', (_, c) => {
    expect(c.inserts.length).toBeGreaterThan(1); expect(c.inserts.length).toBeLessThanOrEqual(DAW_LIMITS.inserts);
    for (const i of c.inserts) {
      const e = effectOf(i.type);
      if (!e) { expect(PROMISED.has(i.type), `${i.type} is not an effect`).toBe(true); continue; }
      for (const [id, v] of Object.entries(i.params)) {
        const d = e.params.find((x) => x.id === id);
        expect(d, `${i.type} has no ${id}`).toBeDefined();
        expect(v, `${i.type} ${id}`).toBeGreaterThanOrEqual(d!.min); expect(v, `${i.type} ${id}`).toBeLessThanOrEqual(d!.max);
      }
      // A saved song brings all of it back.
      expect(parseInsert({ id: 'x1', type: i.type, on: true, params: i.params })?.params).toEqual(i.params);
    }
  });

  it.each(['voice', 'guitar', 'bass', 'keys', 'synth', 'strings', 'drums'] as const)('keeps the level of a channel with %s about where it was', (kind) => {
    const sr = 48000, kernels = new Map(KERNELS.map((k) => [k.id, k])), report: string[] = [], wrong: string[] = [];
    const source = played(sr, 1.5);
    for (const c of CHAINS.filter((x) => x.for === kind)) {
      let l = source[c.for], r = l;
      for (const i of c.inserts) { const k = kernels.get(i.type); if (k) [l, r] = run(k.create(sr), fillParams(k.params, i.params), l, r); }
      let peak = 0; for (const x of [l, r]) for (const v of x) peak = Math.max(peak, Math.abs(v));
      const change = Math.max(rmsDb(l), rmsDb(r)) - rmsDb(source[c.for]);
      report.push(`${c.name} ${change.toFixed(1)}/${peak.toFixed(2)}`);
      if (change < -4 || change > (c.for === 'voice' ? 3 : 7) || peak > 1) wrong.push(report.at(-1)!);
    }
    console.log('change of level in dB / peak:', report.join(', '));
    expect(wrong).toEqual([]);
  }, 120_000);
});
