import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../../music/notes';
import { along, copyIds, dragMove, dragResize, dragVelocity, pasteNotes, settle } from './gesture';

const note = (id: string, start: number, pitch: number, dur = 240, vel = 90): NoteEvent => ({ id, start, pitch, dur, vel });
const snap = { grid: 120, bar: 1920 };
const base = [note('a', 0, 60), note('b', 480, 64), note('c', 960, 67)];
const ids = new Set(['a', 'b']);

describe('piano roll drags', () => {
  it('moves the held group and keeps its shape', () => {
    const r = dragMove({ base, ids, grab: base[1], dTicks: 130, dPitch: 2, snap, end: 3840 });
    expect(r.notes.map((n) => [n.id, n.start, n.pitch])).toEqual([['a', 120, 62], ['b', 600, 66], ['c', 960, 67]]);
  });
  it('does not shift time when only the pitch is dragged', () => {
    const off = [note('a', 13, 60)];
    expect(dragMove({ base: off, ids, grab: off[0], dTicks: 0, dPitch: 1, snap, end: 3840 }).notes[0]).toMatchObject({ start: 13, pitch: 61 });
  });
  it('stops at the end of the drawable area', () => {
    expect(dragMove({ base, ids, grab: base[0], dTicks: 99999, dPitch: 0, snap: null, end: 1920 }).notes.find((n) => n.id === 'b')!.start).toBe(1890);
  });
  it('copies with the same ids for the whole drag', () => {
    const copyId = copyIds();
    const one = dragMove({ base, ids, grab: base[0], dTicks: 960, dPitch: 0, snap, end: 9999, copyId });
    const two = dragMove({ base, ids, grab: base[0], dTicks: 1920, dPitch: 0, snap, end: 9999, copyId });
    expect(one.notes).toHaveLength(5);
    expect([...one.ids]).toEqual([...two.ids]);
    expect(one.notes.filter((n) => n.id === 'a')[0]).toBe(base[0]);
  });
  it('replaces the note a drag lands exactly on', () => {
    const b = [note('a', 0, 60), note('b', 480, 60)];
    expect(settle(dragMove({ base: b, ids: new Set(['a']), grab: b[0], dTicks: 480, dPitch: 0, snap, end: 9999 })).map((n) => n.id)).toEqual(['a']);
  });
  it('resizes both edges by the same amount for all', () => {
    expect(dragResize({ base, ids, grab: base[0], edge: 'end', dTicks: 125, snap, end: 9999 }).notes.map((n) => n.dur)).toEqual([360, 360, 240]);
    expect(dragResize({ base, ids, grab: base[1], edge: 'start', dTicks: 118, snap, end: 9999 }).notes.map((n) => [n.start, n.dur])).toEqual([[120, 120], [600, 120], [960, 240]]);
  });
  it('sets one velocity but shifts a group', () => {
    expect(dragVelocity(base, new Set(['a']), base[0], 30).map((n) => n.vel)).toEqual([30, 90, 90]);
    const mixed = [note('a', 0, 60, 240, 50), note('b', 480, 60, 240, 80)];
    expect(dragVelocity(mixed, ids, mixed[0], 70).map((n) => n.vel)).toEqual([70, 100]);
  });
  it('leaves no gaps when erasing fast', () => {
    const p = along({ x: 0, y: 0 }, { x: 100, y: 0 }, 4);
    expect(p).toHaveLength(25);
    expect(p[24]).toEqual({ x: 100, y: 0 });
  });
  it('pastes at a tick and leaves out what does not fit', () => {
    const r = pasteNotes(base, [note('x', 0, 72), note('y', 480, 72)], 1440, 1920);
    expect(r.dropped).toBe(1);
    expect(r.notes).toHaveLength(4);
    expect(r.ids.has('x')).toBe(false);
  });
});
