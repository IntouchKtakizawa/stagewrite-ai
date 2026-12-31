import { CONTROL } from '../../state/schema';

const PLAYED: readonly number[] = [CONTROL.sustain, CONTROL.modulation, CONTROL.expression];

/** What a pedal or a wheel says, 0..1. Null for anything else. */
export function parseMove(data: ArrayLike<number>): { control: number; value: number } | null {
  const kind = data[0] & 0xf0;
  if (kind === 0xe0) return { control: CONTROL.bend, value: (data[1] + data[2] * 128) / 16384 };
  if (kind === 0xd0) return { control: CONTROL.pressure, value: data[1] / 127 };
  if (kind === 0xb0 && PLAYED.includes(data[1])) return { control: data[1], value: data[2] / 127 };
  return null;
}
