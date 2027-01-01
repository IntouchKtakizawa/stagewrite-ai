// Every effect that runs in the audio thread. The worklet imports this file, so nothing here may
// touch the page.
import type { KernelEffect } from '../types';
import { compressorFx, eq3Fx, gainFx } from './basics';
import { delayFx, pingpongFx, slapbackFx, tapedelayFx } from './delay';
import { denoiseFx } from './denoise';
import { dynamicFx } from './dynamicEq';
import { deesserFx, expanderFx, gateFx, multibandFx, transientFx } from './dynamics';
import { eq8Fx, filterFx } from './eq';
import { graphicFx } from './graphicEq';
import { limiterFx } from './limiter';
import { chorusFx, flangerFx, phaserFx, tremoloFx, vibratoFx } from './modulation';
import { reverbFx } from './reverb';
import { bitcrusherFx, distortionFx, fuzzFx, lofiFx, overdriveFx, tapeFx, tubeFx } from './saturation';
import { imagerFx, loudnessFx, monoFx, polarityFx } from './utility';
import { ampFx, octaverFx, wahFx } from './guitar';
import { tuneFx } from './pitch';
import { shifterFx } from './shifter';
import { vocoderFx } from './vocoder';
import { doublerFx, harmoniserFx } from './voice';
import { tunerFx } from '../tuner';

export const KERNELS: readonly KernelEffect[] = [
  gainFx, eq3Fx, compressorFx, limiterFx, reverbFx,
  eq8Fx, filterFx,
  gateFx, expanderFx, transientFx, deesserFx, multibandFx,
  delayFx, pingpongFx, slapbackFx, tapedelayFx,
  chorusFx, flangerFx, phaserFx, tremoloFx, vibratoFx,
  tapeFx, tubeFx, overdriveFx, distortionFx, fuzzFx, bitcrusherFx, lofiFx,
  imagerFx, monoFx, polarityFx,
  loudnessFx,
  graphicFx, dynamicFx, denoiseFx,
  tuneFx, doublerFx, harmoniserFx, shifterFx, vocoderFx, tunerFx, ampFx, wahFx, octaverFx,
];
