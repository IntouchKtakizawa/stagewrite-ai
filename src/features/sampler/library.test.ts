import { describe, expect, it } from 'vitest';
import { newPad } from '../../state/slices';
import { fitSound } from './inTime';
import { keyOfSound, parseMeta, saidOf, tempoOfSound } from './library';
import { swapSound } from './match';
import { newSampler, paramsFrom } from './params';

const info = { id: 'a', name: 'loop.wav', seconds: 4.8, source: 'import' as const }, song = { bpm: 120, key: { tonic: 0, mode: 'major' as const } };
const heard = (bpm: number, confidence: number, key?: { tonic: number; mode: 'major' | 'minor'; confidence: number }) => ({ tempo: { bpm, confidence, alternatives: [], firstBeat: 0 }, key: key ?? null, levels: {} });

describe('what is known of a sound', () => {
  it('goes by the user first, then by the file, then by what was heard', () => {
    const stored = { said: { bpm: 100, root: 45 }, read: true, heard: heard(98, 0.9) };
    expect(tempoOfSound(parseMeta({ ...stored, bpm: 90 }, info))).toEqual({ bpm: 90, estimated: false });
    expect(tempoOfSound(parseMeta(stored, info))).toEqual({ bpm: 100, estimated: false });
    const ignored = parseMeta({ ...stored, ignored: true }, info);
    expect(saidOf(ignored)).toEqual({});
    expect(tempoOfSound(ignored)).toEqual({ bpm: 98, estimated: true });
  });
  it('drops what makes no sense, and reads what was stored before', () => {
    expect(parseMeta({ said: { bpm: 9999, root: -4, loop: { start: 0.9, end: 0.1 }, cues: [2, 'x'] } }, info).said).toEqual({});
    expect(parseMeta({ bpm: 120 }, info)).toMatchObject({ said: null, read: false, ignored: false, bpm: 120 });
    expect(keyOfSound(parseMeta({}, info))).toBeNull();
  });
  it('sets the sampler up from the file', () => {
    expect(paramsFrom({ root: 45, loop: { start: 0.25, end: 0.75 } })).toMatchObject({ root: 45, loop: 1, loopStart: 0.25, loopEnd: 0.75 });
    expect(paramsFrom({})).toEqual({});
  });
});

describe('when a sound follows the song', () => {
  it('does when its tempo is known, or heard with certainty in a loop', () => {
    expect(fitSound(info, parseMeta({ bpm: 100 }, info), song)).toMatchObject({ beats: 8, from: 100 });
    expect(fitSound(info, parseMeta({ heard: heard(100, 0.8) }, info), song)).toMatchObject({ beats: 8 });
  });
  it('does not when that is a guess: no whole beats, not sure, a recording, or no tempo at all', () => {
    expect(fitSound({ ...info, seconds: 5.1 }, parseMeta({ heard: heard(100, 0.8) }, info), song)).toBeNull();
    expect(fitSound(info, parseMeta({ heard: heard(100, 0.3) }, info), song)).toBeNull();
    expect(fitSound({ ...info, source: 'recording' }, parseMeta({ heard: heard(100, 0.8) }, info), song)).toBeNull();
    expect(fitSound(info, parseMeta({}, info), song)).toBeNull();
  });
  it('never moves drums, nor by a key that is not certain', () => {
    const D = { tonic: 2, mode: 'major' as const };
    expect(fitSound(info, parseMeta({ bpm: 100, key: D, category: 'Loops' }, info), song)!.pitch).toBe(-2);
    expect(fitSound(info, parseMeta({ bpm: 100, key: D, category: 'Beats' }, info), song)!.pitch).toBe(0);
    expect(fitSound(info, parseMeta({ bpm: 100, category: 'Loops', heard: heard(100, 0.9, { ...D, confidence: 0.2 }) }, info), song)!.pitch).toBe(0);
  });
});

it('puts another file in the place of one and leaves the rest', () => {
  const pads = { type: 'pads' as const, name: 'x', pads: [{ ...newPad(36, 'asset:a', '1'), start: 0.5 }, newPad(37, 'asset:b', '2')] };
  const next = swapSound(pads, 'a', 'c');
  expect(next.type === 'pads' && next.pads.map((p) => [p.sound, p.start])).toEqual([['asset:c', 0.5], ['asset:b', 0]]);
  expect(swapSound(pads, 'z', 'c')).toBe(pads);
  expect(swapSound(newSampler('asset:a', 'x', {}), 'a', 'c')).toMatchObject({ sound: 'asset:c' });
});
