import { expect, it } from 'vitest';
import { joinParts } from './join';

it('adds sounds where they lie, and plays one channel on both sides', () => {
  const one = Float32Array.of(0.5, 0.5, 0.5), left = Float32Array.of(0.25, 0.25), right = Float32Array.of(-1, -1);
  const [l, r] = joinParts([{ at: 0, channels: [one] }, { at: 0.2, channels: [left, right] }], 10);
  expect([...l]).toEqual([0.5, 0.5, 0.75, 0.25]); expect([...r]).toEqual([0.5, 0.5, -0.5, -1]);
  expect(joinParts([{ at: 0, channels: [one] }], 10)).toHaveLength(1);
});
