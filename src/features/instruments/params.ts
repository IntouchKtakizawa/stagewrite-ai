import { paramsOf } from '../../audio/instruments';
import type { ParamDef } from '../../audio/fx/types';
import type { Patch } from '../../state/daw';

export { paramsOf };
/** Set one control. The value it starts with is not kept, so the song stays small. */
export function withParam(patch: Patch, d: ParamDef, v: number): Patch {
  if (patch.type === 'pads') return patch;
  const { [d.id]: _old, ...rest } = patch.params;
  return { ...patch, params: v === d.def ? rest : { ...rest, [d.id]: v } };
}
