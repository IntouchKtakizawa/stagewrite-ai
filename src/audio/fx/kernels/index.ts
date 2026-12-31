// Every effect that runs in the audio thread. The worklet imports this file, so nothing here may
// touch the page.
import type { KernelEffect } from '../types';
import { compressorFx, eq3Fx, gainFx } from './basics';
import { ampFx, octaverFx, wahFx } from './guitar';
import { limiterFx } from './limiter';
import { tuneFx } from './pitch';
import { reverbFx } from './reverb';
import { doublerFx, harmoniserFx } from './voice';
import { tunerFx } from '../tuner';

export const KERNELS: readonly KernelEffect[] = [gainFx, eq3Fx, compressorFx, limiterFx, reverbFx, tuneFx, doublerFx, harmoniserFx, tunerFx, ampFx, wahFx, octaverFx];
