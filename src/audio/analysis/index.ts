// Everything that is found out about a sound by listening to it. The functions are plain and work on samples;
// `analyse` in `run.ts` does the slow ones in a worker, so the interface never stops.
import { levels, type Levels } from './levels';
import { detectOnsets, spectralFlux, type Onset } from './onsets';
import { align, type Alignment } from './align';
import { findBreaths, type Breath, type Voicing } from './breaths';
import { spectrum, type Spectrum, type SpectrumPart } from './spectrum';
import { estimateTempo, type TempoEstimate } from './tempo';
import { estimateKey, type KeyEstimate } from './key';

export * from './levels';
export { detectOnsets, refineOnset, spectralFlux, type Onset } from './onsets';
export { estimateTempo, TEMPO_RANGE, type TempoEstimate } from './tempo';
export { chroma, estimateKey, type KeyEstimate } from './key';

/** Positions are shares of the sound, 0..1, because the same sound can be decoded at another rate later. */
export interface Attack { at: number; strength: number }
export interface Analysis {
  levels: Levels;
  tempo: TempoEstimate | null;
  key: KeyEstimate | null;
}
export type Task =
  | { kind: 'describe' }
  | { kind: 'attacks'; sensitivity: number }
  | { kind: 'align'; /** One channel at the same rate, from the same moment of the song. */ guide: Float32Array }
  | ({ kind: 'breaths' } & Voicing)
  | ({ kind: 'spectrum' } & SpectrumPart);

const share = (list: readonly Onset[], length: number): Attack[] => list.map((o) => ({ at: o.at / (length || 1), strength: o.strength }));

/** Tempo, key and level in one go. The key is not looked for in sounds shorter than a second. */
export function describe(x: Float32Array, rate: number): Analysis {
  const flux = spectralFlux(x, rate);
  return { levels: levels([x]), tempo: estimateTempo(x, rate, { flux }), key: x.length >= rate ? estimateKey(x, rate) : null };
}
export const attacks = (x: Float32Array, rate: number, sensitivity: number): Attack[] => share(detectOnsets(x, rate, sensitivity), x.length);

export interface Answers { describe: Analysis; attacks: Attack[]; align: Alignment; breaths: Breath[]; spectrum: Spectrum }
export function perform<K extends Task['kind']>(x: Float32Array, rate: number, asked: Extract<Task, { kind: K }>): Answers[K] {
  const task: Task = asked;
  const answer = (): Answers[Task['kind']] => {
    switch (task.kind) {
      case 'attacks': return attacks(x, rate, task.sensitivity);
      case 'align': return align(task.guide, x, rate);
      case 'breaths': return findBreaths(x, rate, task);
      case 'spectrum': return spectrum(x, rate, task);
      default: return describe(x, rate);
    }
  };
  return answer() as Answers[K];
}
