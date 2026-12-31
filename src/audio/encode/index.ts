// Turning finished sound into a file, and measuring it. Everything here runs in a worker: see run.ts.
import { measureLoudness } from '../fx/loudness';
import { encodeWav, peakOf, type BitDepth } from '../wav';
import { encodeFlac } from './flac';
import { encodeLossy, type Kbps, type LossyType } from './lossy';
import type { Tags } from './tags';

export type SoundType = 'wav' | 'flac' | LossyType;
export interface FileOptions {
  type: SoundType;
  rate: number;
  /** For WAV and FLAC. FLAC holds whole numbers only, so 32 becomes 24 there. */
  bits: BitDepth;
  /** For M4A and Opus. */
  kbps: Kbps;
  gain?: number;
  tags?: Tags;
}
/** What is known about a finished sound. */
export interface Level {
  /** Highest sample, where 1 is full scale, and how many lie above that. NaN when the sound is not valid. */
  peak: number;
  over: number;
  /** Highest point of the wave between the samples too, in decibels. */
  truePeak: number;
  /** Loudness of the whole, in LUFS. */
  integrated: number;
}

export type Job = { kind: 'level'; rate: number } | { kind: 'file'; file: FileOptions };
export interface Answers { level: Level; file: Blob }

export async function perform<K extends Job['kind']>(channels: readonly Float32Array[], task: Extract<Job, { kind: K }>, onStep?: (done: number) => void): Promise<Answers[K]> {
  const job: Job = task;
  if (job.kind === 'level') {
    const found = peakOf(channels), m = Number.isFinite(found.peak) ? measureLoudness(channels, job.rate) : { truePeak: NaN, integrated: NaN };
    return { ...found, truePeak: m.truePeak, integrated: m.integrated } as Answers[K];
  }
  const { type, rate, bits, kbps, gain, tags } = job.file;
  const made = type === 'wav' ? encodeWav(channels, rate, bits, onStep, gain, tags)
    : type === 'flac' ? encodeFlac(channels, { rate, bits: bits === 16 ? 16 : 24, gain, tags, onStep })
      : encodeLossy(channels, { type, rate, kbps, gain, tags, onStep });
  return await made as Answers[K];
}
