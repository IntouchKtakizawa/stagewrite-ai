import { afterEach, describe, expect, it } from 'vitest';
import { TempoMap } from '../../music/tempo';
import type { PerformedNote } from '../performance/types';
import { addInfo, LIBRARY } from './catalogue';
import { giveZones, needsOf } from './load';
import { pick, speedOf } from './select';
import type { LibraryInfo, LibraryZone } from './types';

const key = (root: number, more: Partial<LibraryZone> = {}): LibraryZone => ({ file: `k${root}${more.vlo ?? ''}${more.rr ?? ''}${more.art ?? ''}`, root, lo: root, hi: root, ...more });
const names = (zones: LibraryZone[], pitch: number, count: number, more = {}) => Array.from({ length: count }, (_, rr) => pick(zones, { pitch, vel: 0.6, rr, ...more }).map((p) => p.zone.file).join('+'));

describe('a set with one take for each key', () => {
  const zones = [58, 59, 60, 61, 70].map((r) => key(r));
  it('borrows that of the key beside it for every other note, always the same way', () => {
    expect(names(zones, 60, 5, { borrow: true })).toEqual(['k60', 'k59', 'k60', 'k59', 'k60']);
    expect(names(zones, 60, 3)).toEqual(['k60', 'k60', 'k60']);
  });
  it('does not reach for one that is far away', () => { expect(names(zones, 70, 3, { borrow: true })).toEqual(['k70', 'k70', 'k70']); });
  it('stays in the same layer and the same way of playing', () => {
    const many = [key(60, { vhi: 60 }), key(60, { vlo: 61 }), key(61, { vhi: 60 }), key(62, { vlo: 61 }), key(61, { vlo: 61, art: 'staccato' })];
    expect(names(many, 60, 2, { vel: 0.9, borrow: true })).toEqual(['k6061', 'k6261']);
  });
  it('has no need to where there are takes, and noises are left alone', () => {
    expect(names([key(60, { rr: 0 }), key(60, { rr: 1 }), key(61)], 60, 4, { borrow: true })).toEqual(['k600', 'k601', 'k600', 'k601']);
    expect(names([key(60), key(60, { art: 'release' }), key(61, { art: 'release' })], 60, 2, { art: 'release', borrow: true })).toEqual(['k60release', 'k60release']);
  });
});

describe('what a song needs', () => {
  const undo: (() => void)[] = [];
  afterEach(() => undo.splice(0).forEach((f) => f()));
  const note = (pitch: number, tick: number, more: Partial<PerformedNote> = {}): PerformedNote => ({ tick, dur: 960, pitch, vel: 0.6, channel: 't', instrument: 'piano', play: { shift: 0, rr: 0 }, ...more });
  const needs = (sound: Partial<LibraryInfo['sound']>, notes: PerformedNote[], moves?: Parameters<typeof needsOf>[4]) => {
    undo.push(addInfo({ ...LIBRARY[0], id: 'test', sound: { level: 0, release: 0.2, sense: 20, voices: 32, ...sound } }), giveZones('test', [59, 60, 61].map((r) => key(r, r === 61 ? { hi: 72 } : {}))));
    return needsOf(notes, { t: { type: 'samples', set: 'test', params: {} } as never }, new TempoMap(120), 3, moves);
  };
  it('is each recording once, with every speed it is played at', () => {
    const n = needs({}, [note(61, 0), note(63, 960), note(63, 1920, { dur: 1920 })]);
    expect(n.map((x) => x.file)).toEqual(['k61']);
    expect([...n[0].pitches.keys()]).toEqual([1, 2 ** (2 / 12)]);
    // Two seconds and the release, with some to spare.
    expect(n[0].pitches.get(2 ** (2 / 12))!.seconds).toBeCloseTo(2.3 * 1.05 + 0.2, 6);
  });
  it('is only what is heard of a set that borrows', () => {
    expect(needs({ borrow: true }, [note(60, 0)]).map((x) => x.file)).toEqual(['k60']);
    expect(needs({ borrow: true }, [note(60, 0), note(60, 960, { play: { shift: 0, rr: 1 } })]).map((x) => x.file)).toEqual(['k60', 'k59']);
  });
  it('is longer for a note that is bent up, by itself or by a wheel', () => {
    const [plain] = needs({}, [note(60, 0)]), [bent] = needs({}, [note(60, 0, { play: { shift: 0, rr: 0, bend: [[0, 0], [0.5, 12]] } })]);
    const [wheel] = needs({}, [note(60, 0)], { controls: { t: [{ control: 128, points: [] }] as never }, bends: { t: 12 } });
    expect(bent.seconds - 0.2).toBeCloseTo((plain.seconds - 0.2) * 2, 6);
    expect(wheel.seconds).toBeCloseTo(bent.seconds, 6);
  });
  it('has one number for one pitch', () => {
    expect(speedOf(key(60), 60)).toBe(1);
    expect(speedOf(key(60, { tune: 0.1 + 0.2 }), 62)).toBe(speedOf(key(60, { tune: 0.3 }), 62));
  });
});
