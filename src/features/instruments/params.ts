import { SAMPLER_PARAMS, synthParams } from '../../audio/instruments';
import type { ParamDef } from '../../audio/fx/types';
import type { Patch } from '../../state/daw';

/** What each control of this patch may be, with the value it has when it was never touched as `def`. Empty for pads, which have controls of their own in the drum studio. */
export function paramsOf(patch: Patch): readonly ParamDef[] {
  switch (patch.type) {
    case 'synth': return synthParams(patch);
    case 'sampler': return SAMPLER_PARAMS;
    case 'samples': return SAMPLER_PARAMS.filter((d) => ['Envelope', 'Filter', 'Output'].includes(d.group ?? ''));
    case 'zones': return SAMPLER_PARAMS.filter((d) => ['Envelope', 'Filter', 'Output'].includes(d.group ?? '') || d.id === 'tune' || d.id === 'glide');
    case 'pads': return [];
  }
}
/** Set one control. The value it starts with is not kept, so the song stays small. */
export function withParam(patch: Patch, d: ParamDef, v: number): Patch {
  if (patch.type === 'pads') return patch;
  const { [d.id]: _old, ...rest } = patch.params;
  return { ...patch, params: v === d.def ? rest : { ...rest, [d.id]: v } };
}
