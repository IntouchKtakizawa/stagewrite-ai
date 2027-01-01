import { describe, expect, it } from 'vitest';
import { effectOf } from '../../audio/fx/registry';
import { isEchoTime, noteOf, noteTimes } from './noteTimes';

const time = effectOf('tapedelay')!.params.find((d) => d.id === 'time')!;
describe('echo times as notes', () => {
  it('are right at any tempo', () => {
    const at = (bpm: number, label: string) => noteTimes(bpm, time).find((n) => n.label === label)?.ms;
    expect(at(120, '1/4')).toBe(500);
    expect(at(120, '1/8 dot')).toBe(375);
    expect(at(145, '1/8')).toBe(206.9);
    expect(at(90, '1/4 trip')).toBe(444.4);
  });
  it('leave out what the control cannot reach', () => {
    for (const bpm of [30, 120, 300]) for (const n of noteTimes(bpm, time)) { expect(n.ms).toBeGreaterThanOrEqual(time.min); expect(n.ms).toBeLessThanOrEqual(time.max); }
  });
  it('are told apart, and another tempo no longer fits', () => {
    for (const bpm of [60, 120, 174]) for (const n of noteTimes(bpm, time)) expect(noteOf(n.ms, bpm, time)).toBe(n.label);
    expect(noteOf(500, 145, time)).toBe('');
  });
  it('belong to echoes only', () => {
    expect(['delay', 'pingpong', 'tapedelay', 'chorus', 'flanger'].map((id) => effectOf(id)!.params.filter((d) => isEchoTime(id, d)).map((d) => d.id))).toEqual([['left', 'right'], ['time'], ['time'], [], []]);
  });
});
