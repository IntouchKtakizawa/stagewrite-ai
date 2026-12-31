import { describe, expect, it } from 'vitest';
import { inputProblem, joinBlocks, laneOf, lostIn, processingOn, refusal } from './input';

const line = (...x: number[]) => Float32Array.from(x);
const values = (all: Float32Array[]) => all.map((c) => Array.from(c));

describe('what a track takes from the device', () => {
  const raw = [line(1, 1), line(0.5, 0.5)];
  it('is one of its inputs, or both', () => {
    expect(values(laneOf(raw, 'one', 1, 1))).toEqual([[1, 1]]);
    expect(values(laneOf(raw, 'two', 1, 1))).toEqual([[0.5, 0.5]]);
    expect(values(laneOf(raw, 'stereo', 2, 2))).toEqual([[2, 2], [1, 1]]);
  });
  it('is silent where the device has nothing, not a copy of something else', () => expect(values(laneOf([line(1, 1)], 'stereo', 1, 1))).toEqual([[1, 1], [0, 0]]));
  it('glides to a new gain, so that turning it while recording does not click', () => expect(values(laneOf([line(1, 1, 1, 1)], 'one', 0, 1))).toEqual([[0.25, 0.5, 0.75, 1]]));
});

describe('what the browser says about an input', () => {
  it('names the processing that stayed on, whichever way the browser says it', () => {
    expect(processingOn({ echoCancellation: false, noiseSuppression: false, autoGainControl: false })).toEqual([]);
    expect(processingOn({})).toEqual([]);
    expect(processingOn({ echoCancellation: 'remote-only', autoGainControl: true })).toEqual(['echo cancellation', 'automatic gain']);
  });
  it('tells a refusal by the site from one by the system', () => {
    const no = (m: string) => new DOMException(m, 'NotAllowedError');
    expect([refusal(no('Permission denied')), refusal(no('Permission denied by system')), refusal(new DOMException('', 'NotFoundError')), refusal(null)]).toEqual(['site', 'system', null, null]);
    expect(inputProblem(no('Permission denied by system'))).toContain('This computer');
  });
});

describe('sound that got lost', () => {
  const pcm = joinBlocks([{ frame: 0, channels: [new Float32Array(100)] }, { frame: 200, channels: [new Float32Array(100)] }, { frame: 300, channels: [new Float32Array(100)] }], 100);
  it('is found where it is missing', () => expect([pcm.gaps, pcm.lost]).toEqual([[{ at: 1, seconds: 1 }], 1]));
  it('counts only where it would be heard', () => {
    expect(lostIn(pcm.gaps, [{ offset: 2, length: 2 }])).toBe(0);
    expect(lostIn(pcm.gaps, [{ offset: 0, length: 1.5 }])).toBeCloseTo(0.5);
  });
});
