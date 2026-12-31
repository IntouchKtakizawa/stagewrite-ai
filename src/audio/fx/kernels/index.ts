// Every effect that runs in the audio thread. The worklet imports this file, so nothing here may
// touch the page.
import type { KernelEffect } from '../types';
import { compressorFx, eq3Fx, gainFx } from './basics';
import { limiterFx } from './limiter';
import { reverbFx } from './reverb';

export const KERNELS: readonly KernelEffect[] = [gainFx, eq3Fx, compressorFx, limiterFx, reverbFx];
