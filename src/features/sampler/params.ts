// Making and changing sampler patches. Their settings are listed where they are played, in audio/instruments/sampler.ts.
import { fillParams } from '../../audio/fx/types';
import { SAMPLER_PARAMS } from '../../audio/instruments/sampler';
import type { WavInfo } from '../../audio/loops/wavInfo';
import type { SamplerPatch, SoundRef } from '../../state/daw';

export { SAMPLER_PARAMS };
export const paramDef = (id: string) => SAMPLER_PARAMS.find((d) => d.id === id)!;

/** Every setting is written out, so a patch sounds the same if a default ever changes. */
export const newSampler = (sound: SoundRef, name: string, params: Record<string, number> = {}): SamplerPatch => ({ type: 'sampler', name: name.slice(0, 60), sound, params: fillParams(SAMPLER_PARAMS, params) });
/** Settings that a file asks for: the key it was played on, and the part that repeats. */
export function paramsFrom({ root, loop }: WavInfo): Record<string, number> {
  const key = Math.floor(root ?? 0);
  return { ...(root === undefined ? {} : { root: key, tune: -Math.round((root - key) * 100) / 100 }), ...(loop ? { loop: 1, loopStart: loop.start, loopEnd: loop.end } : {}) };
}
/** What was taken over from the file, in words, or an empty text. */
export const saysParams = ({ root, loop }: WavInfo) => (root !== undefined || loop ? `, with the ${[root !== undefined && 'root note', loop && 'loop'].filter(Boolean).join(' and the ')} from the file` : '');
/** Change settings and keep them possible: the end after the start, and the loop inside the part that plays. */
export function withParams(patch: SamplerPatch, change: Record<string, number>, least = 0.0005): SamplerPatch {
  const p = fillParams(SAMPLER_PARAMS, { ...patch.params, ...change });
  if (p.end - p.start < least) { if ('start' in change) p.start = Math.max(0, p.end - least); p.end = Math.min(1, Math.max(p.end, p.start + least)); }
  p.loopStart = Math.min(Math.max(p.loopStart, p.start), p.end - least);
  p.loopEnd = Math.max(Math.min(p.loopEnd, p.end), p.loopStart + least);
  return { ...patch, params: { ...patch.params, ...p } };
}
export const panName = (v: number) => (Math.abs(v) < 0.005 ? 'Centre' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'left' : 'right'}`);
