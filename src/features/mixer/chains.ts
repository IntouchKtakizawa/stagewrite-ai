// Ready-made effects for a whole channel. The list is in audio/fx/chains.ts; until that file is part
// of the app there are none, and the browser does not mention them.
import { effectOf } from '../../audio/fx/registry';
import type { Recipe } from './inserts';

export interface Chain { id: string; name: string; for: string; about: string; inserts: Recipe[] }

const files = import.meta.glob<{ CHAINS?: Chain[] }>('../../audio/fx/chains.ts', { eager: true });
/** Only those whose effects are all here: half a chain is another sound. */
export const CHAINS: readonly Chain[] = Object.values(files).flatMap((f) => f.CHAINS ?? []).filter((c) => c.inserts.length && c.inserts.every((i) => effectOf(i.type)));
