import { describe, expect, it } from 'vitest';
import { newProject, newTrack, type Project } from '../../state/project';
import { makeStack, setHidden, updateStack } from '../../state/stacks';
import { listRows, rowOf } from '../band/channels';
import { dropAt } from './trackDrop';

const song = (): Project => ({ ...newProject(), band: [], tracks: ['a', 'b', 'c', 'd'].map((id) => ({ ...newTrack('piano', id), id })) });
const open = makeStack(song(), ['b', 'c'], { id: 'f', name: 'F', colour: 0, closed: false }), closed = updateStack(open, 'f', { closed: true });
const ids = (p: Project) => listRows(p).map((c) => c.id).join(' ');
const at = (p: Project, y: number, whole = false) => { const d = dropAt(listRows(p), y, whole); return [d.line, d.stack, d.before, d.onto]; };

describe('the rows of the timeline', () => {
  it('has one for a folder, and none for what is folded away or hidden', () => {
    expect(ids(open)).toBe('a f b c d');
    expect(ids(closed)).toBe('a f d');
    expect(ids(setHidden(open, ['c', 'd'], true))).toBe('a f b');
    expect(ids(setHidden(open, ['b', 'c'], true))).toBe('a d');
    expect(rowOf(closed, listRows(closed), 'c')).toBe(1);
  });
  it('shows a hidden track that is soloed, because it silences the rest', () => {
    const p = setHidden(song(), ['b'], true);
    expect(ids(p)).toBe('a c d');
    expect(ids({ ...p, tracks: p.tracks.map((t) => (t.id === 'b' ? { ...t, solo: true } : t)) })).toBe('a b c d');
  });
});

describe('dropping a track', () => {
  it('goes between rows, by the half that is pointed at', () => {
    expect(at(open, 0.2)).toEqual([0, null, 'a', false]);
    expect(at(open, 0.8)).toEqual([1, null, 'b', false]);
    expect(at(open, 9)).toEqual([5, null, null, false]);
  });
  it('goes into an open folder at the place that is pointed at, and tells its end from what follows', () => {
    expect(at(open, 1.5)).toEqual([2, 'f', 'b', false]);
    expect(at(open, 2.8)).toEqual([3, 'f', 'c', false]);
    expect(at(open, 3.8)).toEqual([4, 'f', null, false]);
    expect(at(open, 4.2)).toEqual([4, null, 'd', false]);
  });
  it('falls into a closed one, or passes it at its edges', () => {
    expect(at(closed, 1.1)).toEqual([1, null, 'b', false]);
    expect(at(closed, 1.5)).toEqual([1, 'f', null, true]);
    expect(at(closed, 1.9)).toEqual([2, null, 'd', false]);
  });
  it('keeps a folder out of other folders', () => {
    expect(at(open, 2.2, true)).toEqual([1, null, 'b', false]);
    expect(at(open, 3.6, true)).toEqual([4, null, 'd', false]);
    expect(at(closed, 0.3, true)).toEqual([0, null, 'a', false]);
  });
});
