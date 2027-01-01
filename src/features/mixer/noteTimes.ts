// Echo times as lengths of notes. A delay keeps milliseconds, so a length is worked out at the tempo of the song
// when it is chosen. After a change of tempo the choice shows that the time no longer fits a note.
import type { ParamDef } from '../../audio/fx/types';

const NAMES: readonly [label: string, beats: number][] = [
  ['1/1', 4], ['1/2 dot', 3], ['1/2', 2], ['1/4 dot', 1.5], ['1/2 trip', 4 / 3], ['1/4', 1], ['1/8 dot', 0.75], ['1/4 trip', 2 / 3],
  ['1/8', 0.5], ['1/16 dot', 0.375], ['1/8 trip', 1 / 3], ['1/16', 0.25], ['1/16 trip', 1 / 6], ['1/32', 0.125],
];
const ECHOES = new Set(['delay', 'pingpong', 'tapedelay']);

/** Whether a control of an effect is the time of an echo. */
export const isEchoTime = (effect: string, d: Pick<ParamDef, 'id' | 'unit'>) => ECHOES.has(effect) && d.unit === 'ms' && ['time', 'left', 'right'].includes(d.id);
/** The lengths that fit the range of the control at this tempo, longest first. A beat is a quarter note. */
export const noteTimes = (bpm: number, d: Pick<ParamDef, 'min' | 'max'>) => NAMES.map(([label, beats]) => ({ label, ms: Math.round((60000 / bpm) * beats * 10) / 10 })).filter(({ ms }) => ms >= d.min && ms <= d.max);
/** The length a time stands for, to within a millisecond, which nobody hears. */
export const noteOf = (ms: number, bpm: number, d: Pick<ParamDef, 'min' | 'max'>) => noteTimes(bpm, d).find((n) => Math.abs(n.ms - ms) <= 1)?.label ?? '';
