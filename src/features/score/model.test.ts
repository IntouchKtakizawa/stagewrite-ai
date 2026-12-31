import { describe, expect, it } from 'vitest';
import { emptySection, newProject, type Project, type Section } from '../../state/project';
import type { TimeSignature } from '../../music/timing';
import { layoutScore, type ScoreStaff } from './layout';
import { scoreBars, sectionScoreKey, slashTicks, tempoMarks } from './model';

const T = (num: number, den: TimeSignature['den'], groups?: number[]): TimeSignature => ({ num, den, ...(groups ? { groups } : {}) });
function song(...parts: Partial<Section>[]): Project {
  return { ...newProject(), tonic: 0, mode: 'major', bpm: 120, sections: parts.map((x, i) => ({ ...emptySection(`S${i}`, 2), ...x })) };
}
const written = (p: Project) => scoreBars(p.sections, p.timeSig, p.sections.map((s) => sectionScoreKey(p, s, false, false).fifths), tempoMarks(p));
const slash: ScoreStaff = { id: 'chords', name: 'Chords', kind: 'slash', clef: 'treble', octave: 0, bars: [] };

describe('key and metre signatures', () => {
  const p = song({}, { key: { tonic: 3, mode: 'major' }, timeSig: T(7, 8) }, { key: { tonic: 3, mode: 'major' }, timeSig: T(7, 8, [3, 2, 2]) }, {});
  it('are written where they change, and announced at the end of the line before', () => {
    const bars = written(p);
    expect(bars.map((b) => b.fifths)).toEqual([0, 0, -3, -3, -3, -3, 0, 0]);
    // Another grouping of the same metre is not another metre.
    expect(bars.map((b) => b.signed)).toEqual([true, false, true, false, false, false, true, false]);
    expect(bars.map((b) => b.caution)).toEqual([undefined, { was: 0, fifths: -3, ts: T(7, 8) }, undefined, undefined, undefined, { was: -3, fifths: 0, ts: p.timeSig }, undefined, undefined]);
  });
  it('have room on their line', () => {
    const bars = written(p), systems = layoutScore(bars, [slash], { width: 1000, narrow: false, tempo: true });
    const plain = layoutScore(bars.map((b) => ({ ...b, caution: undefined })), [slash], { width: 1000, narrow: false, tempo: true });
    expect(systems.map((s) => bars[s.from].fifths)).toEqual([0, -3, -3, 0]);
    expect(systems[1].header).toBeGreaterThan(systems[0].header);
    expect(systems[0].widths[1] / systems[0].widths[0]).toBeGreaterThan(plain[0].widths[1] / plain[0].widths[0]);
  });
  it('follow the spelling asked for in Settings', () => {
    const s = { ...emptySection('A', 1), key: { tonic: 1, mode: 'major' as const } };
    expect([sectionScoreKey(p, s, false, false).fifths, sectionScoreKey(p, s, false, true).fifths]).toEqual([-5, 7]);
  });
});

describe('slashes', () => {
  it.each([
    [T(4, 4), [0, 480, 960, 1440]], [T(3, 4), [0, 480, 960]], [T(2, 2), [0, 960]], [T(6, 8), [0, 720]], [T(12, 8), [0, 720, 1440, 2160]],
    [T(5, 4), [0, 480, 960, 1440, 1920]], [T(7, 8), [0, 480, 960]], [T(7, 8, [3, 2, 2]), [0, 720, 1200]], [T(5, 8, [2, 3]), [0, 480]],
  ])('stand on the beats of %o', (ts, at) => {
    expect(slashTicks({ ts, ticks: (1920 / ts.den) * ts.num })).toEqual(at);
  });
  it('stop where a short bar does', () => expect(slashTicks({ ts: T(4, 4), ticks: 960 })).toEqual([0, 480]));
});

describe('tempo marks', () => {
  const at = (tick: number, bpm: number, glide = false) => ({ id: `${tick}`, tick, bpm, ...(glide ? { glide } : {}) });
  it('stand where the tempo changes the first time a section plays', () => {
    // Two bars of S0 played twice, then S1. The second pass of S0 slows down, which its written bars cannot say.
    const p = { ...song({ repeat: 2 }, {}), tempo: [at(1920, 90), at(3840, 100), at(3840 * 2 + 1920, 140, true)] };
    expect(written(p).map((b) => b.tempi)).toEqual([[{ tick: 0, bpm: 120 }], [{ tick: 0, bpm: 90 }], [{ tick: 0, bpm: 100 }], [{ tick: 0, bpm: 140 }]]);
  });
  it('say that a change is gradual', () => {
    const p = { ...song({}, {}), tempo: [at(960, 80), at(1920 + 480, 60, true)] };
    expect(written(p).map((b) => b.tempi)).toEqual([[{ tick: 0, bpm: 120 }, { tick: 960, bpm: 80 }, { tick: 960, word: 'rit.' }], [{ tick: 480, bpm: 60 }], [], []]);
  });
});
