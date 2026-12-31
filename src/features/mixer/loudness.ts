// The one place where the app gets its loudness readings from. audio/fx/loudness.ts is used as soon as
// it is part of the app; until then bs1770.ts beside this file does the same.
import { measure } from './bs1770';

export interface Loudness {
  /** Of the whole song without its pauses, in LUFS. -Infinity for silence. */
  integrated: number;
  /** Loudest three seconds and loudest 400 ms, in LUFS. */
  shortTermMax: number;
  momentaryMax: number;
  /** Distance between the quiet and the loud passages, in LU. */
  range: number;
  /** Highest sample, and highest point of the waveform between the samples, in dB below full scale. */
  samplePeak: number;
  truePeak: number;
}
type Measure = (channels: readonly Float32Array[], sampleRate: number) => Loudness;

const files = import.meta.glob<{ measureLoudness?: Measure }>('../../audio/fx/loudness.ts', { eager: true });
export const measureLoudness: Measure = Object.values(files).find((f) => f.measureLoudness)?.measureLoudness ?? measure;

/** Turn the louder of two down to the other, so that a comparison is about the sound and not the level. Never turns anything up. */
export const matchTrim = (own: number, other: number) => (Number.isFinite(own) && Number.isFinite(other) ? Math.min(1, 10 ** ((other - own) / 20)) : 1);
