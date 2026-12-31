import { beforeEach, describe, expect, it } from 'vitest';
import { clearClip, getClips as clips, noteLevel, topLabel } from '../band/meters';
import { trims } from './reference';
import { BOTTOM, hzOf, spectrumLine, xOf } from './spectrum';

describe('over full level', () => {
  beforeEach(() => clearClip());
  it('counts one long time once, keeps how far it went and where each began', () => {
    noteLevel('a', 0.9, 0, 0); expect(clips().a).toBeUndefined();
    noteLevel('a', 1.2, 100, 480); noteLevel('a', 1.5, 200, 500); noteLevel('a', 1.1, 450, 700);
    expect(clips().a).toEqual({ peak: 1.5, times: 1, at: [480] });
    noteLevel('a', 0.5, 600, 800); noteLevel('a', 1.3, 1000, 1920);
    expect(clips().a).toEqual({ peak: 1.5, times: 2, at: [480, 1920] });
  });
  it('leaves exactly full level alone, and clears one or all', () => {
    noteLevel('a', 1, 0, 0); expect(clips()).toEqual({});
    noteLevel('a', 2, 0, 0); noteLevel('b', 2, 0, 0); clearClip('a'); expect(Object.keys(clips())).toEqual(['b']); clearClip(); expect(clips()).toEqual({});
  });
  it('keeps the places of the first fifty', () => { for (let i = 0; i < 80; i++) noteLevel('a', 2, i * 1000, i); expect(clips().a.times).toBe(80); expect(clips().a.at.length).toBe(50); });
});
it('writes a level in four characters or fewer', () => { expect([0, 0.5, 1, 1.5, 0.1, 0.01, 4].map(topLabel)).toEqual(['–', '−6.0', '0.0', '+3.5', '−20', '−40', '+12']); });

describe('matching a reference', () => {
  const file = (integrated: number) => ({ integrated }) as never, db = (v: number) => 20 * Math.log10(v);
  it('turns down the louder one, whichever it is', () => {
    let t = trims({ file: file(-9), match: true, song: -15 }); expect(db(t.reference)).toBeCloseTo(-6); expect(t.song).toBe(1);
    t = trims({ file: file(-20), match: true, song: -15 }); expect(t.reference).toBe(1); expect(db(t.song)).toBeCloseTo(-5);
  });
  it('leaves both alone when it is off or the song is not known', () => { expect(trims({ file: file(-9), match: false, song: -15 })).toEqual({ reference: 1, song: 1 }); expect(trims({ file: file(-9), match: true, song: null })).toEqual({ reference: 1, song: 1 }); });
});

describe('the axis of the spectrum', () => {
  it('gives every octave the same width', () => { expect(xOf(20)).toBe(0); expect(xOf(20000)).toBeCloseTo(1); expect(xOf(200) - xOf(100)).toBeCloseTo(xOf(8000) - xOf(4000)); expect(hzOf(xOf(440))).toBeCloseTo(440); });
  it('keeps a single loud reading in view', () => {
    const bins = new Float32Array(4096).fill(-200), hertz = 48000 / 8192; bins[Math.round(9000 / hertz)] = -10;
    const line = spectrumLine(bins, hertz, 220), top = line.indexOf(Math.max(...line));
    expect(line[top]).toBe(-10); expect(Math.abs(top - xOf(9000) * 220)).toBeLessThan(2); expect(Math.min(...line)).toBe(BOTTOM);
  });
});
