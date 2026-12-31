import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../audio/arrange';
import { stepsOf } from '../audio/patterns';
import type { TimeSignature } from '../music/timing';
import { editPattern, placeAll, renewPatterns, setStepVelocity } from './patterns';
import { newProject, newTrack, transposeSong, type Project } from './project';
import { chopPatterns, nearTempo } from './slices';

const FOUR: TimeSignature = { num: 4, den: 4 };
/** Pads at these seconds of a sound. */
const pads = (at: number[], seconds: number) => at.map((s, i) => ({ note: 36 + i, start: s / seconds }));
const played = (list: ReturnType<typeof chopPatterns>) => { let from = 0; const out: number[] = []; for (const p of list) { out.push(...stepsOf(p, 0, 'x').map((s) => from + s.tick)); from += p.steps * (p.grid ?? 120); } return out.sort((a, b) => a - b); };

describe('the pattern that replays a cut sound', () => {
  it('plays every slice where it was, on the step or beside it', () => {
    const [p, ...more] = chopPatterns('Loop', pads([0, 0.5, 0.77, 1.5], 2), 2, 120, FOUR);
    expect(more).toEqual([]);
    expect([p.name, p.steps, p.grid, p.swing, p.humanize]).toEqual(['Loop', 16, undefined, 0, 0]);
    expect(p.lanes.map((l) => [l.note, l.steps[0].at, l.steps[0].shift])).toEqual([[36, 0, undefined], [37, 4, undefined], [38, 6, 19], [39, 12, undefined]]);
  });
  it('follows the tempo of the sound', () => expect(played(chopPatterns('x', pads([0, 60 / 90], 240 / 90), 240 / 90, 90, FOUR))).toEqual([0, 480]));
  it('has whole bars, or the beats of a shorter sound', () => {
    expect(chopPatterns('x', pads([0, 0.5], 4.1), 4.1, 120, FOUR)[0].steps).toBe(32);
    expect(chopPatterns('x', pads([0, 0.5], 1), 1, 120, FOUR)[0].steps).toBe(8);
    expect(chopPatterns('x', pads([0, 0.5], 1.5), 1.5, 120, { num: 3, den: 4 })[0].steps).toBe(12);
    expect(chopPatterns('x', pads([0, 0.5], 1.75), 1.75, 120, { num: 7, den: 8 })[0].steps).toBe(14);
  });
  it('goes on in further patterns when the sound is long, and leaves nothing out', () => {
    const at = Array.from({ length: 40 }, (_, i) => i * 0.4), list = chopPatterns('x', pads(at, 16), 16, 120, FOUR);
    expect(list.map((p) => p.steps)).toEqual([64, 64]);
    expect(played(list)).toEqual(at.map((s) => Math.round(s * 960)));
    const late = chopPatterns('x', pads([0, 2.05], 2.1), 2.1, 120, FOUR);
    expect(played(late)).toEqual([0, 1968]);
  });
  it('is not written for a single piece', () => expect(chopPatterns('x', pads([0], 2), 2, 120, FOUR)).toEqual([]));
  it('takes half and double the tempo as the same', () => expect([nearTempo(60, 120), nearTempo(174, 90), nearTempo(100, 120)]).toEqual([120, 87, 100]));
});

describe('a track of cut pads', () => {
  const s = newProject(), track = { ...newTrack('piano', 'Loop'), id: 't', patch: { type: 'pads' as const, name: 'Loop', pads: [] } };
  const base: Project = { ...s, tracks: [track], patterns: [], blocks: [] }, was = chopPatterns('Loop', pads([0, 1], 2), 2, 120, FOUR), next = chopPatterns('Loop', pads([0, 0.5, 1], 2), 2, 120, FOUR);
  const p = placeAll(base, 't', was, 1920)!;
  it('plays its pattern, though it is an instrument', () => expect(renderArrangement(p).notes.filter((n) => n.channel === 't').map((n) => n.tick)).toEqual([1920, 2880]));
  it('renews a pattern that nobody changed, and keeps one that somebody did', () => {
    const r = renewPatterns(p, 't', was, next)!;
    expect(r.patterns.map((x) => [x.id, x.lanes.length])).toEqual([[was[0].id, 3]]);
    expect(r.blocks).toBe(p.blocks);
    expect(renewPatterns(editPattern(p, was[0].id, (x) => setStepVelocity(x, 36, 0, 40)), 't', was, next)).toBeNull();
    expect(renewPatterns(base, 't', was, next)).toBeNull();
  });
  it('keeps its keys when the song goes to another key', () => {
    const q = { ...p, sections: p.sections.map((x) => ({ ...x, notes: { t: [{ id: 'n', pitch: 37, start: 0, dur: 100, vel: 90 }] } })) };
    expect(transposeSong(q, 3).sections[0].notes.t[0].pitch).toBe(37);
  });
});
