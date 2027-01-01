// Turning finished sound into a file, and measuring it. Everything here runs in a worker: see run.ts.
import { measureLoudness } from '../fx/loudness';
import { encodeWav, peakOf, type BitDepth } from '../wav';
import { encodeFlac } from './flac';
import type { Kbps, SoundType } from './formats';
import { encodeLossy } from './lossy';
import { encodeMp3, type Mp3Kbps } from './mp3';
import type { Tags } from './tags';

export type { SoundType } from './formats';
export interface FileOptions {
  type: SoundType;
  rate: number;
  /** For WAV and FLAC. FLAC holds whole numbers only, so 32 becomes 24 there. */
  bits: BitDepth;
  /** For the kinds that have rates to choose from. */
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

type Encoder = (channels: readonly Float32Array[], o: FileOptions, onStep?: (done: number) => void) => Blob | Promise<Blob>;
/** What makes each kind of file. The rest about them is in formats.ts. */
const ENCODERS: Readonly<Record<SoundType, Encoder>> = {
  wav: (x, { rate, bits, gain, tags }, onStep) => encodeWav(x, rate, bits, onStep, gain, tags),
  flac: (x, { rate, bits, gain, tags }, onStep) => encodeFlac(x, { rate, bits: bits === 16 ? 16 : 24, gain, tags, onStep }),
  mp3: (x, { rate, kbps, gain, tags }, onStep) => encodeMp3(x, { rate, kbps: kbps as Mp3Kbps, gain, tags, onStep }),
  m4a: (x, { rate, kbps, gain, tags }, onStep) => encodeLossy(x, { type: 'm4a', rate, kbps, gain, tags, onStep }),
  opus: (x, { rate, kbps, gain, tags }, onStep) => encodeLossy(x, { type: 'opus', rate, kbps, gain, tags, onStep }),
};

export type Job = { kind: 'level'; rate: number } | { kind: 'file'; file: FileOptions };
export interface Answers { level: Level; file: Blob }

export async function perform<K extends Job['kind']>(channels: readonly Float32Array[], task: Extract<Job, { kind: K }>, onStep?: (done: number) => void): Promise<Answers[K]> {
  const job: Job = task;
  if (job.kind === 'level') {
    const found = peakOf(channels), m = Number.isFinite(found.peak) ? measureLoudness(channels, job.rate) : { truePeak: NaN, integrated: NaN };
    return { ...found, truePeak: m.truePeak, integrated: m.integrated } as Answers[K];
  }
  return await ENCODERS[job.file.type](channels, job.file, onStep) as Answers[K];
}
