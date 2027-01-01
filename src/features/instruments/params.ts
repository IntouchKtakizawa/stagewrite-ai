import { SAMPLER_PARAMS, synthParams } from '../../audio/instruments';
import { getSet } from '../../audio/instruments/sets';
import type { ParamDef } from '../../audio/fx/types';
import type { Patch, Zone, ZonesPatch } from '../../state/daw';

const ZONE_PARAMS = SAMPLER_PARAMS.filter((d) => ['Envelope', 'Filter', 'Output'].includes(d.group ?? '') || ['tune', 'glide', 'xfade'].includes(d.id));
/** The part that plays a key, or the nearest one. */
const partAt = (patch: ZonesPatch, key: number) => [...patch.zones].sort((a, b) => away(a, key) - away(b, key))[0];
const away = (z: Zone, key: number) => Math.max(0, z.low - key, key - z.high);

/** What each control of this patch may be, with the value it has when it was never touched as `def`. Empty for pads, which have controls of their own in the drum studio. */
export function paramsOf(patch: Patch): readonly ParamDef[] {
  switch (patch.type) {
    case 'synth': return synthParams(patch);
    case 'sampler': return SAMPLER_PARAMS;
    // Recordings die away by themselves, so there is no decay to set.
    case 'samples': { const own = getSet(patch.set)?.params ?? {}; return SAMPLER_PARAMS.filter((d) => ['Envelope', 'Filter', 'Output'].includes(d.group ?? '') && d.id !== 'decay' && d.id !== 'sustain').map((d) => (own[d.id] === undefined ? d : { ...d, def: own[d.id] })); }
    // A part may have settings of its own. Until one is set for all of them, the control shows that of the middle key.
    case 'zones': { const own = partAt(patch, 60)?.params ?? {}; return ZONE_PARAMS.map((d) => (own[d.id] === undefined ? d : { ...d, def: own[d.id] })); }
    case 'pads': return [];
  }
}
/** Set one control. The value it starts with is not kept, so the song stays small. */
export function withParam(patch: Patch, d: ParamDef, v: number): Patch {
  if (patch.type === 'pads') return patch;
  const { [d.id]: _old, ...rest } = patch.params;
  return { ...patch, params: v === d.def ? rest : { ...rest, [d.id]: v } };
}
