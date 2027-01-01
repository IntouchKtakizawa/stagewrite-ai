// The controls of the sampler, apart from what plays them: a song is read and changed without any sound.
import type { ParamDef } from '../fx/types';

const OFF_ON = ['Off', 'On'] as const;

/** Saved in songs by these ids: never rename one. */
export const SAMPLER_PARAMS: ParamDef[] = [
  { id: 'root', name: 'Root note', min: 0, max: 127, def: 60, unit: '', step: 1, group: 'Pitch' },
  { id: 'tune', name: 'Tune', min: -24, max: 24, def: 0, unit: 'st', step: 0.01, group: 'Pitch' },
  { id: 'glide', name: 'Glide', min: 0, max: 2, def: 0, unit: 's', step: 0.001, group: 'Pitch' },
  { id: 'start', name: 'Start', min: 0, max: 1, def: 0, unit: '', group: 'Sample' },
  { id: 'end', name: 'End', min: 0, max: 1, def: 1, unit: '', group: 'Sample' },
  { id: 'reverse', name: 'Reverse', min: 0, max: 1, def: 0, unit: '', step: 1, options: OFF_ON, group: 'Sample' },
  { id: 'oneShot', name: 'One-shot', min: 0, max: 1, def: 0, unit: '', step: 1, options: OFF_ON, group: 'Sample' },
  { id: 'loop', name: 'Loop', min: 0, max: 1, def: 0, unit: '', step: 1, options: OFF_ON, group: 'Loop' },
  { id: 'loopStart', name: 'Loop start', min: 0, max: 1, def: 0, unit: '', group: 'Loop' },
  { id: 'loopEnd', name: 'Loop end', min: 0, max: 1, def: 1, unit: '', group: 'Loop' },
  { id: 'xfade', name: 'Loop crossfade', min: 0, max: 2, def: 0.01, unit: 's', step: 0.001, group: 'Loop' },
  { id: 'attack', name: 'Attack', min: 0, max: 10, def: 0.002, unit: 's', step: 0.001, group: 'Envelope' },
  { id: 'decay', name: 'Decay', min: 0.005, max: 10, def: 0.3, unit: 's', scale: 'log', group: 'Envelope' },
  { id: 'sustain', name: 'Sustain', min: 0, max: 1, def: 1, unit: '', group: 'Envelope' },
  { id: 'release', name: 'Release', min: 0.002, max: 10, def: 0.08, unit: 's', scale: 'log', group: 'Envelope' },
  { id: 'lowpass', name: 'Low-pass', min: 20, max: 20000, def: 20000, unit: 'Hz', scale: 'log', group: 'Filter' },
  { id: 'highpass', name: 'High-pass', min: 20, max: 20000, def: 20, unit: 'Hz', scale: 'log', group: 'Filter' },
  { id: 'velocity', name: 'Velocity', min: 0, max: 1, def: 0.8, unit: '', group: 'Output' },
  { id: 'voices', name: 'Voices', min: 1, max: 32, def: 16, unit: '', step: 1, group: 'Output' },
  { id: 'gain', name: 'Level', min: -36, max: 24, def: 0, unit: 'dB', group: 'Output' },
  { id: 'pan', name: 'Pan', min: -1, max: 1, def: 0, unit: '', group: 'Output' },
];
