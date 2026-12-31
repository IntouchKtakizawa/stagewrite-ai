// The settings of a sampler patch: names, ranges and defaults. The ids are saved in songs: never rename one.
import { fillParams, type ParamDef } from '../../audio/fx/types';
import type { SamplerPatch, SoundRef } from '../../state/daw';

const OFF_ON = ['Off', 'On'] as const;
export const SAMPLER_PARAMS: readonly ParamDef[] = [
  { id: 'root', name: 'Root note', min: 0, max: 127, def: 60, unit: '', step: 1, group: 'Pitch' },
  { id: 'tune', name: 'Tune', min: -24, max: 24, def: 0, unit: 'st', step: 0.01, group: 'Pitch' },
  { id: 'glide', name: 'Glide', min: 0, max: 2, def: 0, unit: 's', step: 0.001, group: 'Pitch' },
  { id: 'start', name: 'Start', min: 0, max: 1, def: 0, unit: '', group: 'Sample' },
  { id: 'end', name: 'End', min: 0, max: 1, def: 1, unit: '', group: 'Sample' },
  { id: 'reverse', name: 'Reverse', min: 0, max: 1, def: 0, unit: '', step: 1, options: OFF_ON, group: 'Sample' },
  { id: 'oneShot', name: 'One shot', min: 0, max: 1, def: 0, unit: '', step: 1, options: OFF_ON, group: 'Sample' },
  { id: 'loop', name: 'Loop', min: 0, max: 1, def: 0, unit: '', step: 1, options: OFF_ON, group: 'Sample' },
  { id: 'loopStart', name: 'Loop start', min: 0, max: 1, def: 0, unit: '', group: 'Sample' },
  { id: 'loopEnd', name: 'Loop end', min: 0, max: 1, def: 1, unit: '', group: 'Sample' },
  { id: 'xfade', name: 'Loop fade', min: 0, max: 2, def: 0.01, unit: 's', step: 0.001, group: 'Sample' },
  { id: 'attack', name: 'Attack', min: 0, max: 10, def: 0.002, unit: 's', step: 0.001, group: 'Envelope' },
  { id: 'decay', name: 'Decay', min: 0.005, max: 10, def: 0.3, unit: 's', scale: 'log', group: 'Envelope' },
  { id: 'sustain', name: 'Sustain', min: 0, max: 1, def: 1, unit: '', group: 'Envelope' },
  { id: 'release', name: 'Release', min: 0.002, max: 10, def: 0.08, unit: 's', scale: 'log', group: 'Envelope' },
  { id: 'highpass', name: 'High-pass', min: 20, max: 20000, def: 20, unit: 'Hz', scale: 'log', group: 'Filter' },
  { id: 'lowpass', name: 'Low-pass', min: 20, max: 20000, def: 20000, unit: 'Hz', scale: 'log', group: 'Filter' },
  { id: 'gain', name: 'Level', min: -36, max: 24, def: 0, unit: 'dB', group: 'Output' },
  { id: 'pan', name: 'Pan', min: -1, max: 1, def: 0, unit: '', group: 'Output' },
  { id: 'velocity', name: 'Velocity', min: 0, max: 1, def: 0.8, unit: '', group: 'Output' },
  { id: 'voices', name: 'Voices', min: 1, max: 32, def: 16, unit: '', step: 1, group: 'Output' },
];
export const paramDef = (id: string) => SAMPLER_PARAMS.find((d) => d.id === id)!;

/** Every setting is written out, so a patch sounds the same if a default ever changes. */
export const newSampler = (sound: SoundRef, name: string, params: Record<string, number> = {}): SamplerPatch => ({ type: 'sampler', name: name.slice(0, 60), sound, params: fillParams(SAMPLER_PARAMS, params) });
/** Change settings and keep them possible: the end after the start, and the loop inside the part that plays. */
export function withParams(patch: SamplerPatch, change: Record<string, number>, least = 0.0005): SamplerPatch {
  const p = fillParams(SAMPLER_PARAMS, { ...patch.params, ...change });
  if (p.end - p.start < least) { if ('start' in change) p.start = Math.max(0, p.end - least); p.end = Math.min(1, Math.max(p.end, p.start + least)); }
  p.loopStart = Math.min(Math.max(p.loopStart, p.start), p.end - least);
  p.loopEnd = Math.max(Math.min(p.loopEnd, p.end), p.loopStart + least);
  return { ...patch, params: { ...patch.params, ...p } };
}
export const panName = (v: number) => (Math.abs(v) < 0.005 ? 'Centre' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'left' : 'right'}`);
