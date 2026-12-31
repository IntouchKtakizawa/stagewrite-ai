import { describe, expect, it } from 'vitest';
import type { BassStyle, CompStyle } from './presets';
import { renderArrangement } from './arrange';
import { emptySection, newProject, type Project } from '../state/project';
import { barTicks, groupStarts, PPQ, STEP_TICKS, type TimeSignature } from '../music/timing';

const T = (num: number, den: TimeSignature['den'], groups?: number[]): TimeSignature => ({ num, den, ...(groups ? { groups } : {}) });
/** Two bars, a chord in each, so that what repeats can be seen to repeat. */
function song(ts: TimeSignature, comp: CompStyle, bass: BassStyle, beats = [barTicks(ts) / PPQ, barTicks(ts) / PPQ]): Project {
  const p = newProject();
  return { ...p, timeSig: ts, playback: { ...p.playback, comp, bass, instrument: 'piano', swing: 0, drumsOn: true, drums: { kick: [], snare: [], hat: Array(16).fill(true), open: [], tom: [], ride: [] } as unknown as Project['playback']['drums'] },
    sections: [{ ...emptySection('A', 2), chords: beats.map((b, i) => ({ id: `${i}`, root: 0, quality: '' as const, beats: b })) }] };
}
/** Steps at which a channel starts a note, and those that are the loudest of its bar. */
function heard(p: Project, channel: string) {
  const at = new Map<number, number>();
  for (const n of renderArrangement(p).notes) if (n.channel === channel && n.drum !== 'crash') at.set(n.tick / STEP_TICKS, Math.max(at.get(n.tick / STEP_TICKS) ?? 0, n.vel));
  return at;
}
const starts = (p: Project, channel: string) => [...heard(p, channel).keys()].sort((a, b) => a - b);
const ODD = [T(6, 8, [3, 3]), T(7, 8, [2, 2, 3]), T(7, 8, [3, 2, 2]), T(5, 8, [2, 3]), T(12, 8, [3, 3, 3, 3]), T(8, 8, [3, 3, 2])];

describe('the band in a metre with felt beats', () => {
  it.each(ODD)('puts its accents on them in %o', (ts) => {
    const felt = groupStarts(ts).map((t) => t / STEP_TICKS), bar = barTicks(ts) / STEP_TICKS, two = [...felt, ...felt.map((t) => t + bar)];
    for (const [comp, bass] of [['pulse', 'eighths'], ['strum', 'fifths'], ['offbeat', 'walk']] as const) {
      const p = song(ts, comp, bass), chords = heard(p, 'chords'), low = heard(p, 'bass');
      const loud = (m: Map<number, number>, over: number) => [...m].filter(([, v]) => v >= over).map(([t]) => t).sort((a, b) => a - b);
      if (comp === 'offbeat') expect(starts(p, 'chords')).toEqual(two.filter((_, i) => (i % felt.length) % 2));
      else expect(loud(chords, 0.6)).toEqual(two);
      expect(bass === 'eighths' ? loud(low, 0.8) : starts(p, 'bass')).toEqual(two);
    }
    // The last felt beat of the section is a fill, and hats before it are stronger on the beat.
    const drums = renderArrangement(song(ts, 'pulse', 'off')).notes.filter((n) => n.channel === 'drums');
    expect(Math.min(...drums.filter((n) => n.drum === 'tom' || n.drum === 'snare').map((n) => n.tick / STEP_TICKS))).toBe(two[two.length - 1]);
    expect([...new Set(drums.filter((n) => n.drum === 'hat' && n.vel === 1).map((n) => n.tick / STEP_TICKS))]).toEqual(two.slice(1, -1));
  });
  it('counts from the bar, not from the chord', () => {
    // The second chord comes in on the last three eighths of the first bar of 7/8 and holds through the second.
    const p = song(T(7, 8, [2, 2, 3]), 'pulse', 'fifths', [2, 5]);
    expect(starts(p, 'bass')).toEqual([0, 4, 8, 14, 18, 22]);
  });
  it('never lets a note of the band ring past the end of its chord', () => {
    for (const ts of ODD) for (const comp of ['sustain', 'pulse', 'strum', 'offbeat'] as const) for (const bass of ['root', 'eighths', 'fifths', 'walk'] as const) {
      const p = song(ts, comp, bass);
      for (const n of renderArrangement(p).notes) if (n.channel === 'chords' || n.channel === 'bass') { const end = (Math.floor(n.tick / barTicks(ts)) + 1) * barTicks(ts); expect(n.tick + n.dur, `${comp} ${bass}`).toBeLessThanOrEqual(end); }
    }
  });
  it('plays off the beat in a metre of one felt beat as it does without groups', () => {
    const at = (ts: TimeSignature) => starts(song(ts, 'offbeat', 'eighths', [3]), 'chords');
    expect(at(T(3, 8, [3]))).toEqual(at(T(3, 8)));
    expect(at(T(3, 8, [3])).length).toBeGreaterThan(0);
  });
  it('leaves a song that does not say how its beats are grouped as it was', () => {
    const p = song(T(7, 8), 'pulse', 'eighths');
    expect([...heard(p, 'bass')].filter(([, v]) => v === 0.8).map(([t]) => t).slice(0, 4)).toEqual([0, 4, 8, 12]);
  });
});
