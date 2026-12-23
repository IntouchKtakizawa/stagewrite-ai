import { describe, expect, it } from 'vitest';
import { DRUM_PRESETS, fitDrums } from '../../audio/presets';
import { stepsPerBar, TIME_SIGNATURES, type TimeSignature } from '../../music/timing';
import { clearVoice, fillChoices, fillVoice, paint, shiftVoice, stepInfo, stepPages } from './steps';

const ts = (num: number, den: 4 | 8): TimeSignature => ({ num, den });
const pop = DRUM_PRESETS.pop.pattern;
const on = (v: boolean[]) => v.flatMap((x, i) => (x ? [i] : []));

describe('step grid', () => {
  it('groups steps by the felt beat', () => {
    expect(stepInfo(ts(4, 4)).filter((s) => s.first).map((s) => s.step)).toEqual([0, 4, 8, 12]);
    expect(stepInfo(ts(6, 8)).filter((s) => s.first).map((s) => s.step)).toEqual([0, 6]);
    expect(stepInfo(ts(7, 8))).toHaveLength(14);
  });
  it('makes pages of whole beats that cover the bar once, in every metre', () => {
    expect(stepPages(ts(4, 4)).map((p) => p.label)).toEqual(['Beats 1–2', 'Beats 3–4']);
    expect(stepPages(ts(12, 8)).map((p) => p.label)).toEqual(['Beat 1', 'Beat 2', 'Beat 3', 'Beat 4']);
    for (const t of TIME_SIGNATURES) {
      const pages = stepPages(t);
      expect(pages.every((p, i) => p.from === (pages[i - 1]?.to ?? 0) && p.to - p.from <= 8)).toBe(true);
      expect(pages[pages.length - 1].to).toBe(stepsPerBar(t));
    }
  });
  it('paints runs in either direction and leaves the original alone', () => {
    const p = paint(pop, 'tom', 6, 3, true);
    expect(on(p.tom)).toEqual([3, 4, 5, 6]);
    expect(on(pop.tom)).toEqual([]);
    expect(paint(p, 'tom', 4, 5, true)).toBe(p);
    expect(on(paint(p, 'tom', 4, 4, false).tom)).toEqual([3, 5, 6]);
  });
  it('fills, clears and shifts one voice', () => {
    expect(on(fillVoice(pop, 'hat', 4, 2).hat)).toEqual([2, 6, 10, 14]);
    expect(on(clearVoice(pop, 'kick').kick)).toEqual([]);
    expect(on(shiftVoice(pop, 'snare', -5).snare)).toEqual([7, 15]);
    expect(shiftVoice(pop, 'snare', 1).kick).toEqual(pop.kick);
  });
  it('offers each fill once, and only fills that fit the bar', () => {
    for (const t of TIME_SIGNATURES) {
      const keys = fillChoices(t).map((f) => `${f.every}/${f.offset}`);
      expect(new Set(keys).size).toBe(keys.length);
      expect(fillChoices(t).every((f) => f.offset < f.every && f.every <= stepsPerBar(t))).toBe(true);
      expect(fitDrums(pop, stepsPerBar(t)).kick).toHaveLength(stepsPerBar(t));
    }
  });
});
