import { describe, expect, it } from 'vitest';
import { addParts, commonName, loudFromName, octaveOff, partsFrom, rootFromName, spreadKeys, type Take } from './parts';

describe('names of files', () => {
  it('say which note was played', () => {
    const cases: [string, number | null][] = [
      ['Piano_C#3.wav', 49], ['Piano C4.wav', 60], ['viola Bb2 mf.aif', 46], ['PadA4.wav', 69], ['A0v1.flac', 21], ['fs5.wav', 78], ['key 60.wav', 60], ['Choir-C-1.wav', 0], ['Horn_G-3.wav', 55], ['E-Piano D4 v2.wav', 62], ['Bass E1 A2.wav', 45],
      ['Piano 01.wav', null], ['FX1.wav', null], ['Kick 808.wav', null], ['Track2.wav', null], ['voice.wav', null], ['C44.wav', null],
    ];
    expect(cases.map(([n]) => [n, rootFromName(n)])).toEqual(cases);
  });
  it('say how hard it was played', () => {
    expect(['C4 v3.wav', 'C4v12.wav', 'C4_vel100.wav', 'Horn pp C4.wav', 'Horn C4 ff.wav', 'F4.wav', 'Piano C4.wav'].map(loudFromName)).toEqual([3, 12, 100, 31, 111, null, null]);
  });
  it('share a name', () => {
    expect(commonName(['Old_Piano_C3.wav', 'Old_Piano_C4.wav', 'Old_Piano_D#4.wav'])).toBe('Old Piano');
    expect(commonName(['a.wav', 'b.wav'])).toBe('My instrument');
  });
  it('may be an octave off, if all agree', () => {
    expect(octaveOff([{ named: 48, heard: 60.1 }, { named: 60, heard: 71.9 }])).toBe(1);
    expect(octaveOff([{ named: 48, heard: 60 }, { named: 60, heard: 60 }])).toBe(0);
    expect(octaveOff([{ named: 60, heard: 60 }])).toBe(0);
    expect(octaveOff([])).toBe(0);
  });
});

describe('parts', () => {
  const take = (name: string, root: number, loud: number | null = null): Take => ({ sound: `asset:${name}`, name, root, loud });
  it('cover every key once', () => {
    const z = partsFrom([take('c', 72), take('a', 48), take('b', 60)]);
    expect(z.map((x) => [x.root, x.low, x.high])).toEqual([[48, 0, 54], [60, 55, 66], [72, 67, 127]]);
    for (let k = 0; k < 128; k++) expect(z.filter((x) => k >= x.low && k <= x.high)).toHaveLength(1);
  });
  it('of the same key are laid over each other by loudness, never at once', () => {
    const z = partsFrom([take('hard', 60, 3), take('soft', 60, 1), take('middle', 60, 2)]);
    expect(z.map((x) => x.sound)).toEqual(['asset:soft', 'asset:middle', 'asset:hard']);
    for (let v = 0; v < 128; v++) expect(z.filter((x) => v >= x.soft && v <= x.loud)).toHaveLength(1);
    expect(z.every((x) => x.low === 0 && x.high === 127)).toBe(true);
  });
  it('that are added leave keys that were set by hand alone', () => {
    const made = partsFrom([take('a', 48), take('b', 72)]), more = partsFrom([take('c', 60)]);
    expect(addParts(made, more).map((x) => [x.root, x.low, x.high])).toEqual([[48, 0, 54], [72, 67, 127], [60, 55, 66]]);
    const own = [{ ...made[0], high: 90 }, made[1]];
    expect(addParts(own, more)).toEqual([...own, { ...more[0], low: 60, high: 60 }]);
    expect(addParts([], more)).toEqual(more);
  });
  it('keep everything but their keys when they are spread again', () => {
    const z = { ...partsFrom([take('a', 40)])[0], tune: 0.5, soft: 10, params: { decay: 1 } };
    expect(spreadKeys([{ ...z, low: 3, high: 4 }])).toEqual([{ ...z, low: 0, high: 127 }]);
  });
});
