import { expect, it } from 'vitest';
import { newInsert } from '../audio/fx/registry';
import { keysOf, mixLevels } from '../audio/mix';
import { wouldFeedBack } from './daw';
import { addInserts, copyStrip, keyRefusal, moveInsert, pasteStrip, removeBus, restoreBus, setInsertKey, setOutput } from './mixer';
import { newProject, newTrack, parseProject, removeTrack, restoreTrack, updateTrack, type Project } from './project';

const base = (): Project => {
  const p = newProject(), q = { ...p, tracks: ['a', 'b', 'c'].map((id) => ({ ...newTrack('piano', id), id })), buses: [{ id: 'bus', name: 'Drum bus', colour: 0, volume: 1, pan: 0, mute: false, solo: false }] };
  return addInserts(addInserts(q, 'b', [{ ...newInsert('compressor'), id: 'cb' }, { ...newInsert('reverb'), id: 'rb' }]), 'a', [{ ...newInsert('gate'), id: 'ga' }]);
};
const side = (p: Project, channel: string, id: string) => p.strips[channel].inserts.find((i) => i.id === id)?.side;

it('takes another channel, refuses circles, and gives its own sound back', () => {
  const p = setInsertKey(base(), 'cb', 'a');
  expect(side(p, 'b', 'cb')).toBe('a');
  expect(keyRefusal(p, 'ga', 'b')).toBeTruthy(); expect(setInsertKey(p, 'ga', 'b')).toBe(p);
  expect(keyRefusal(p, 'ga', 'c')).toBeNull();
  // Its own output leads to the bus, so the bus cannot move it.
  expect(keyRefusal(setOutput(p, 'b', 'bus'), 'cb', 'bus')).toBeTruthy();
  expect(side(setInsertKey(p, 'cb', null), 'b', 'cb')).toBeUndefined();
});
it('is read from a file without circles and without channels that are not there', () => {
  const p = setInsertKey(base(), 'cb', 'a'), raw = JSON.parse(JSON.stringify(p));
  expect(side(parseProject(raw)!, 'b', 'cb')).toBe('a');
  raw.strips.a.inserts[0].side = 'b';
  const read = parseProject(raw)!; expect([side(read, 'a', 'ga'), side(read, 'b', 'cb')].filter(Boolean)).toHaveLength(1);
  raw.strips.a.inserts[0].side = 'gone'; expect(side(parseProject(raw)!, 'a', 'ga')).toBeUndefined();
});
it('keeps its key on another channel only where that makes no circle', () => {
  const p = setInsertKey(setOutput(base(), 'a', 'bus'), 'cb', 'bus');
  // Channel a feeds the bus, so the bus cannot move an effect of a.
  const moved = moveInsert(p, 'cb', 'a', 0);
  expect(moved.strips.a.inserts.map((i) => i.id)).toEqual(['cb', 'ga']); expect(side(moved, 'a', 'cb')).toBeUndefined();
  expect(side(moveInsert(p, 'cb', 'c', 0), 'c', 'cb')).toBe('bus');
  const keys = (q: Project, id: string) => q.strips[id].inserts.map((i) => i.side);
  expect(keys(pasteStrip(p, 'c', copyStrip(p, 'b')), 'c')).toEqual(['bus', undefined]);
  expect(keys(pasteStrip(p, 'bus', copyStrip(p, 'b')), 'bus')).toEqual([undefined, undefined]);
  const q = setInsertKey(base(), 'cb', 'a'), pasted = pasteStrip(setInsertKey(q, 'ga', 'c'), 'c', copyStrip(q, 'b'));
  expect(keys(pasted, 'c')).toEqual([undefined, undefined]); expect(wouldFeedBack(pasted.strips, 'a', 'c')).toBe(true);
});
it('comes back when deleted channels do, in any order', () => {
  const p = setInsertKey(base(), 'cb', 'a'), one = removeTrack(p, 'a'), two = removeTrack(one, 'c');
  expect(side(restoreTrack(restoreTrack(two, one, 'c'), p, 'a'), 'b', 'cb')).toBe('a');
  const b = setInsertKey(addInserts(base(), 'bus', [{ ...newInsert('compressor'), id: 'cs' }]), 'cs', 'a');
  expect(side(restoreBus(removeBus(b, 'bus'), b, 'bus'), 'bus', 'cs')).toBe('a');
});
it('keeps a silent channel at work only while it moves something that is heard', () => {
  const p = updateTrack(setInsertKey(base(), 'cb', 'a'), 'a', { mute: true });
  expect(mixLevels(p).a).toMatchObject({ key: true, only: [] });
  expect(mixLevels(updateTrack(p, 'b', { mute: true })).a.key).toBeUndefined();
  expect([...keysOf(setInsertKey(setOutput(base(), 'c', 'bus'), 'cb', 'bus'), ['b'])].sort()).toEqual(['bus', 'c']);
});
