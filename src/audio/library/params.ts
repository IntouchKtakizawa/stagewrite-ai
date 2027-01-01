// The knobs every recorded instrument has.
import type { ParamDef } from '../fx/types';

/** Ids are saved in songs: never rename one. `gain`, `lowpass` and `highpass` move notes that sound already, like those of the sampler. */
export const LIBRARY_PARAMS: readonly ParamDef[] = [
  { id: 'dynamics', name: 'Dynamics', min: 0, max: 200, def: 100, unit: '%', group: 'Touch' },
  { id: 'noise', name: 'Playing noises', min: 0, max: 200, def: 100, unit: '%', group: 'Touch' },
  { id: 'attack', name: 'Attack', min: 0, max: 2, def: 0, unit: 's', group: 'Envelope' },
  { id: 'release', name: 'Release', min: 25, max: 400, def: 100, unit: '%', scale: 'log', group: 'Envelope' },
  { id: 'lowpass', name: 'Low-pass', min: 100, max: 20000, def: 20000, unit: 'Hz', scale: 'log', group: 'Filter' },
  { id: 'highpass', name: 'High-pass', min: 20, max: 5000, def: 20, unit: 'Hz', scale: 'log', group: 'Filter' },
  { id: 'gain', name: 'Level', min: -24, max: 12, def: 0, unit: 'dB', group: 'Output' },
  { id: 'pan', name: 'Pan', min: -1, max: 1, def: 0, unit: '', group: 'Output' },
];
