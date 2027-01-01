// When a section goes somewhere, everything that lies over it goes along, and nothing else changes.
import { describe, expect, it } from 'vitest';
import { laneValue } from '../audio/automation';
import { renderArrangement } from '../audio/arrange';
import { barTicks, COMMON_TIME, PPQ } from '../music/timing';
import { tempoOf } from '../music/tempo';
import { newClip } from './daw';
import { duplicateSection, emptyProject, emptySection, moveSection, newTrack, removeSection, restoreSection, setSectionBars, setSectionRepeat, setSectionTimeSignature, setTimeSignature, updateSection, type Project } from './project';
import { cutTime, insertTime } from './ripple';

const BAR = barTicks(COMMON_TIME), L = 2 * BAR;
/** Three sections of two bars at 120, which is four seconds each. */
const song = (over: Partial<Project> = {}): Project => ({
  ...emptyProject(), bpm: 120, tracks: [{ ...newTrack('piano', 'Voice'), id: 'v', kind: 'audio' }, { ...newTrack('piano', 'Kit'), id: 'k' }],
  sections: ['A', 'B', 'C'].map((name) => ({ ...emptySection(name, 2), id: name })), ...over,
});
const clip = (id: string, start: number, length: number, more = {}) => newClip({ id, trackId: 'v', name: id, asset: 'x', start, offset: 0, length, ...more });
const at = (p: Project) => p.clips.map((c) => [c.start / BAR, Math.round(c.offset * 1000) / 1000, Math.round(c.length * 1000) / 1000]).sort((a, b) => a[0] - b[0]);

describe('recordings', () => {
  const p = song({ clips: [clip('a', 0, 4), clip('b', L, 4), clip('c', 2 * L, 4)] });
  it('move with their section and keep their identity', () => {
    const q = moveSection(p, 2, 0);
    expect(Object.fromEntries(q.clips.map((c) => [c.id, c.start / BAR]))).toEqual({ c: 0, a: 2, b: 4 });
    const back = moveSection(q, 0, 2);
    expect([...back.clips].sort((a, b) => a.start - b.start)).toEqual(p.clips);
  });
  it('are copied with it, under ids of their own', () => {
    const q = duplicateSection(p, 0);
    expect(at(q)).toEqual([[0, 0, 4], [2, 0, 4], [4, 0, 4], [6, 0, 4]]);
    expect(new Set(q.clips.map((c) => c.id)).size).toBe(4);
  });
  it('go with it when it is deleted, and come back with it', () => {
    const q = removeSection(p, 1);
    expect(q.clips.map((c) => [c.id, c.start / BAR])).toEqual([['a', 0], ['c', 2]]);
    const back = restoreSection(q, 1, p.sections[1], p);
    expect([...back.clips].sort((a, b) => a.start - b.start)).toEqual(p.clips);
  });
  it('are cut where they cross an edge, and every part plays the same moment of the file as before', () => {
    const long = song({ clips: [clip('all', 0, 12)] }), q = moveSection(long, 0, 2);
    expect(at(q)).toEqual([[0, 4, 8], [4, 0, 4]]);
    for (const c of q.clips) expect(Math.max(c.fadeIn, c.fadeOut)).toBeGreaterThan(0);
    expect(at(removeSection(long, 1))).toEqual([[0, 0, 4], [2, 8, 4]]);
  });
  it('stay after the last section when they were there', () => {
    const q = removeSection(song({ clips: [clip('tail', 3 * L + BAR, 4)] }), 0);
    expect(q.clips[0].start / BAR).toBe(5);
  });
  it('stay where they are when the only section is emptied', () => {
    const one = song({ sections: [{ ...emptySection('A', 2), id: 'A' }], clips: [clip('a', 0, 4)] });
    expect(removeSection(one, 0).clips).toEqual(one.clips);
  });
  it('that are takes stay takes of each other', () => {
    const q = duplicateSection(song({ clips: [clip('t1', 0, 4, { takes: 'g' }), clip('t2', 0, 4, { takes: 'g', mute: true })] }), 0);
    const [first, second] = [0, L].map((s) => q.clips.filter((c) => c.start === s));
    expect(first.map((c) => c.takes)).toEqual(['g', 'g']);
    expect(second[0].takes).toBe(second[1].takes);
    expect(second[0].takes).not.toBe('g');
  });
});

describe('the rest', () => {
  it('blocks go on where their pattern was when they are cut', () => {
    const lanes = [{ note: 36, steps: [{ at: 0, vel: 127, prob: 1 }] }, { note: 38, steps: [{ at: 24, vel: 127, prob: 1 }] }];
    const p = song({ patterns: [{ id: 'x', name: 'x', steps: 32, swing: 0, humanize: 0, lanes }], blocks: [{ id: 'b', trackId: 'k', patternId: 'x', start: BAR, length: 4 * BAR }] });
    const hits = (q: Project) => renderArrangement(q).notes.map((n) => [n.tick / BAR, n.pitch]);
    expect(hits(p)).toEqual([[1, 36], [2.5, 38], [3, 36], [4.5, 38]]);
    // A and B change places: what sounded in bars 3 and 4 is now in 1 and 2.
    expect(hits(moveSection(p, 1, 0))).toEqual([[0.5, 38], [1, 36], [3, 36], [4.5, 38]]);
  });
  it.each(['linear', 'smooth', 'hold', 'slow', 'fast'] as const)('a %s line has the same value at the same moment of the music', (curve) => {
    const points = [{ id: '1', tick: BAR, value: 0.1, curve }, { id: '2', tick: 5 * BAR, value: 0.9, curve: 'linear' as const }], l = { id: 'l', channel: 'v', target: 'volume', on: true, points };
    const p = song({ automation: [l] }), q = moveSection(p, 0, 2);
    for (let t = 0; t < 3 * L; t += 173) expect(laneValue(q.automation[0], t), String(t)).toBeCloseTo(laneValue(l, t < 2 * L ? t + L : t - 2 * L), 2);
  });
  it('markers and tempo go along, and each part keeps its speed', () => {
    const p = song({ markers: [{ id: 'm', name: 'Drop', tick: L }], tempo: [{ id: 't', tick: L, bpm: 60 }, { id: 'u', tick: 2 * L, bpm: 90 }] });
    const q = moveSection(p, 1, 0);
    expect(q.markers).toEqual([{ id: 'm', name: 'Drop', tick: 0 }]);
    expect([q.bpm, ...[L, 2 * L].map((t) => Math.round(tempoOf(q).bpmAt(t) * 1e6) / 1e6)]).toEqual([60, 120, 90]);
    expect(tempoOf(q).seconds(3 * L)).toBeCloseTo(tempoOf(p).seconds(3 * L), 6);
  });
  it('a song of chords and notes only is not touched', () => {
    const p = song(), q = moveSection(p, 0, 1);
    expect([q.clips, q.tempo, q.markers, q.automation]).toEqual([p.clips, p.tempo, p.markers, p.automation]);
    expect(q.clips).toBe(p.clips);
  });
});

describe('time', () => {
  it('can be cut out and put in', () => {
    const p = song({ clips: [clip('all', 0, 12)] });
    expect(at(cutTime(p, BAR, 2 * BAR))).toEqual([[0, 0, 2], [1, 4, 8]]);
    expect(at(insertTime(p, BAR, BAR))).toEqual([[0, 0, 2], [2, 2, 10]]);
  });
  it('that changes gradually takes as long as a smooth change does', () => {
    const map = tempoOf({ bpm: 60, tempo: [{ id: 'g', tick: 16 * PPQ, bpm: 120, glide: true }] });
    // 16 beats while the tempo rises in a line from 60 to 120: 16 / 60 minutes times ln 2.
    expect(map.seconds(16 * PPQ)).toBeCloseTo(16 * Math.LN2, 3);
    expect([map.bpmAt(0) > 60, map.bpmAt(16 * PPQ)]).toEqual([true, 120]);
    for (const t of [0, 777, 5000, 16 * PPQ, 20000]) expect(map.tick(map.seconds(t))).toBeCloseTo(t, 6);
  });
});

describe('a section that changes its metre', () => {
  const block = (id: string, start: number, length: number) => ({ id, trackId: 'k', patternId: 'x', start, length });
  const full = song({
    sections: ['A', 'B', 'C'].map((name) => ({ ...emptySection(name, 2), id: name, repeat: name === 'B' ? 2 : 1 })),
    clips: [clip('a', 480, 9), clip('b1', L, 1), clip('tail', L + BAR + 1800, 2), clip('b2', 2 * L + 960, 1), clip('c', 3 * L, 4), clip('after', 5 * L, 3)],
    patterns: [{ id: 'x', name: 'x', steps: 16, swing: 0, humanize: 0, lanes: [] }],
    blocks: [block('whole', L, L), block('last', 2 * L + BAR + 1440, 480), block('next', 3 * L, BAR)],
    markers: [{ id: 'm', tick: 3 * L, name: 'Solo' }], tempo: [{ id: 't', tick: 3 * L, bpm: 90 }],
    automation: [{ id: 'l', channel: 'v', target: 'volume', on: true, points: [{ id: 'p', tick: 0, value: 0.2, curve: 'linear' }, { id: 'q', tick: 3 * L + 480, value: 0.9, curve: 'linear' }] }],
  });
  const starts = (p: Project) => Object.fromEntries(p.clips.map((c) => [c.id, c.start]));
  it('takes everything after it along when it gets shorter, and loses no recording', () => {
    const q = setSectionTimeSignature(full, 1, { num: 3, den: 4 }), S = 2 * 1440, by = 2 * (S - L);
    expect(starts(q)).toEqual({ a: 480, b1: L, tail: L + S, b2: L + S + 960, c: 3 * L + by, after: 5 * L + by });
    expect(q.clips.map((c) => [c.length, c.offset])).toEqual(full.clips.map((c) => [c.length, c.offset]));
    // A drum block that filled the section still fills it. One in the bar that is gone went with it.
    expect(q.blocks.map((b) => [b.id, b.start, b.length])).toEqual([['whole', L, S], ['next', 3 * L + by, BAR]]);
    expect([q.markers[0].tick, q.tempo[0].tick]).toEqual([3 * L + by, 3 * L + by]);
    expect(q.automation[0].points.map((x) => x.tick)).toEqual([0, 3 * L + by + 480]);
  });
  it('takes it along when it gets longer', () => {
    const q = setSectionTimeSignature(full, 1, { num: 5, den: 4 }), S = 2 * 2400;
    expect(starts(q)).toEqual({ a: 480, b1: L, tail: L + BAR + 1800, b2: L + S + 960, c: L + 2 * S, after: 5 * L + 2 * (S - L) });
    expect(setSectionTimeSignature(q, 1, null).clips).toEqual(full.clips);
  });
  it('is the same for the metre of the song, except in sections with their own', () => {
    const p = setSectionTimeSignature(full, 1, { num: 4, den: 4 }), q = setTimeSignature(p, { num: 6, den: 8 }), S = 2 * 1440;
    expect(p.clips).toBe(full.clips);
    expect(starts(q).c).toBe(3 * L + (S - L));
    expect(q.tempo[0].tick).toBe(3 * L + (S - L));
  });
  it('keeps a beat from the list whole on the way through a short metre', () => {
    const back = setTimeSignature(setTimeSignature(full, { num: 3, den: 4 }), COMMON_TIME);
    expect(back.playback.drums).toEqual(full.playback.drums);
  });
});

describe('a section that is repeated or made longer', () => {
  const starts = (p: Project) => Object.fromEntries(p.clips.map((c) => [c.id, c.start / BAR]));
  const p = song({
    clips: [clip('a', 0, 4), clip('long', BAR, 8), clip('b', L, 4), clip('c', 2 * L, 4)],
    patterns: [{ id: 'x', name: 'x', steps: 16, swing: 0, humanize: 0, lanes: [] }], blocks: [{ id: 'd', trackId: 'k', patternId: 'x', start: L, length: L }],
    markers: [{ id: 'm', tick: L, name: 'Solo' }], tempo: [{ id: 't', tick: 2 * L, bpm: 90 }],
    automation: [{ id: 'l', channel: 'v', target: 'volume', on: true, points: [{ id: 'p', tick: 0, value: 0.2, curve: 'linear' }, { id: 'q', tick: L, value: 0.9, curve: 'linear' }] }],
  });
  it.each([
    ['repeats', (q: Project) => setSectionRepeat(q, 0, 3), (q: Project) => setSectionRepeat(q, 0, 1)],
    ['bars', (q: Project) => setSectionBars(q, 0, 6), (q: Project) => setSectionBars(q, 0, 2)],
    ['a note further on', (q: Project) => updateSection(q, 0, (s) => ({ ...s, notes: { k: [{ id: 'n', pitch: 60, start: 5 * BAR, dur: 120, vel: 100 }] } })), (q: Project) => updateSection(q, 0, (s) => ({ ...s, notes: {} }))],
  ])('takes what comes later along, whole, and back: %s', (_how, more, less) => {
    const q = more(p);
    expect(starts(q)).toEqual({ a: 0, long: 1, b: 6, c: 8 });
    expect(q.clips.map((c) => c.length)).toEqual(p.clips.map((c) => c.length));
    expect([q.blocks[0].start, q.markers[0].tick, q.tempo[0].tick, q.automation[0].points[1].tick]).toEqual([6 * BAR, 6 * BAR, 8 * BAR, 6 * BAR]);
    const back = less(q);
    expect([back.clips, back.blocks, back.markers, back.tempo, back.automation]).toEqual([p.clips, p.blocks, p.markers, p.tempo, p.automation]);
  });
  it('keeps the parts of takes in line with their takes', () => {
    const t = { takes: 'g', take: 1 }, q = setSectionRepeat(song({ clips: [clip('lane', BAR, 8, { ...t, mute: true }), clip('one', BAR, 2, { ...t, piece: true }), clip('two', L + BAR, 2, { ...t, piece: true })] }), 0, 2);
    expect(starts(q)).toEqual({ lane: 1, one: 1, two: 3 });
  });
  it('loses no recording of a repeat that is gone', () => {
    expect(starts(setSectionRepeat(setSectionRepeat(p, 0, 2), 0, 1))).toEqual(starts(p));
    expect(setSectionRepeat({ ...setSectionRepeat(p, 0, 2), clips: [clip('again', L + BAR, 2)] }, 0, 1).clips.map((c) => c.start)).toEqual([L]);
  });
  it('leaves recordings alone when it is the last one, also those after its end', () => {
    const one = song({ sections: [{ ...emptySection('A', 2), id: 'A' }], clips: [clip('in', BAR, 2), clip('after', 5 * BAR, 4)] });
    for (const q of [setSectionBars(one, 0, 8), setSectionRepeat(one, 0, 4), setSectionBars(one, 0, 1), setSectionRepeat(setSectionRepeat(one, 0, 4), 0, 1)]) expect(starts(q)).toEqual({ in: 1, after: 5 });
  });
});
