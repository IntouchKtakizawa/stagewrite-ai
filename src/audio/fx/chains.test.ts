import { describe, expect, it } from 'vitest';
import { DAW_LIMITS, parseInsert } from '../../state/daw';
import { CHAINS } from './chains';
import { KERNELS } from './kernels';
import { noise, pluck, rmsDb, run, sing } from './kernels/testVoices';
import { effectOf } from './registry';
import { fillParams } from './types';

const VOICE = ['Clean Studio Vocal', 'Indie Rock Vocal', 'Warm Acoustic Vocal', 'Pop Vocal', 'Dreamy Vocal', 'Telephone Vocal', 'Vintage Radio Vocal', 'Lo-Fi Vocal', 'Wide Backing Vocal', 'Spoken Voice'];
const GUITAR = ['Indie Clean', 'Dream Pop', 'Classic Rock', 'Modern Metal', 'Blues', 'Ambient', 'Lo-Fi', 'Acoustic Enhancement'];
/** Effects that may still be missing from the registry. Any other unknown name is a mistake. */
const PROMISED = new Set(['eq8', 'gate', 'expander', 'transient', 'deesser', 'multiband', 'delay', 'pingpong', 'slapback', 'convolver', 'chorus', 'flanger', 'phaser', 'tremolo', 'vibrato', 'tape', 'tube', 'overdrive', 'distortion', 'fuzz', 'bitcrusher', 'lofi', 'imager', 'filter']);

/** Kick, snare and hats, two beats of each. */
function beat(sr: number): Float32Array {
  const out = new Float32Array(sr * 1.5), hiss = noise();
  for (let i = 0; i < out.length; i++) {
    const kick = (i / sr) % 0.75, snare = (i / sr + 0.375) % 0.75, hat = (i / sr) % 0.1875;
    out[i] = 0.6 * Math.sin(2 * Math.PI * (50 * kick - 8 * Math.exp(-kick * 25))) * Math.exp(-kick * 9) + hiss() * (0.3 * Math.exp(-snare * 18) + 0.08 * Math.exp(-hat * 60));
  }
  return out;
}

describe('chains', () => {
  it('has every chain by its name, once', () => {
    expect(CHAINS.filter((c) => c.for === 'voice').map((c) => c.name)).toEqual(VOICE);
    expect(CHAINS.filter((c) => c.for === 'guitar').map((c) => c.name)).toEqual(GUITAR);
    expect(CHAINS.filter((c) => c.for === 'bass').length).toBeGreaterThan(2);
    for (const kind of ['keys', 'drums'] as const) expect(CHAINS.filter((c) => c.for === kind && c.inserts.some((i) => i.type === 'reverb')).length, `${kind} with a reverb`).toBeGreaterThan(0);
    expect(new Set(CHAINS.map((c) => c.id)).size).toBe(CHAINS.length);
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

  it('keeps the level of the channel about where it was', () => {
    const sr = 48000, kernels = new Map(KERNELS.map((k) => [k.id, k])), report: string[] = [], wrong: string[] = [];
    const source = { voice: sing(sr, { seconds: 1.5, vowel: 'aFemale', breath: 0.1, hiss: 0.05, level: 0.4, pitch: (t) => (t % 0.7 < 0.1 ? null : 60 + Math.floor(t * 2)) }), guitar: pluck(sr, [40, 47, 52, 56], 1.5, 0.75), bass: pluck(sr, [28], 1.5, 0.75), keys: pluck(sr, [48, 55, 60, 64], 1.5, 0.75), drums: beat(sr) };
    for (const c of CHAINS) {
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
