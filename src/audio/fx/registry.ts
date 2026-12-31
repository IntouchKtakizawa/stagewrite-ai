import type { Insert } from '../../state/daw';
import { uid } from '../../music/theory';
import { KERNELS } from './kernels';
import { NATIVE } from './native';
import { PLUGINS } from '../plugins/catalogue';
import { fillParams, type EffectBase } from './types';

/** Every built-in effect, in the order they are offered. */
export const EFFECTS: readonly EffectBase[] = [...KERNELS, ...NATIVE];
/** Those and the hosted plugins. */
export const ALL_EFFECTS: readonly EffectBase[] = [...EFFECTS, ...PLUGINS];
const byId = new Map(ALL_EFFECTS.map((e) => [e.id, e]));
export const effectOf = (type: string): EffectBase | undefined => byId.get(type);

export const newInsert = (type: string, params: Record<string, number> = {}): Insert => ({ id: uid() + uid(), type, on: true, params: fillParams(byId.get(type)?.params ?? [], params) });

/** Seconds a chain of effects may go on after its input ends. */
export const chainTail = (inserts: readonly Insert[]) => inserts.reduce((n, i) => { const e = byId.get(i.type); return n + (i.on && e?.tail ? e.tail(fillParams(e.params, i.params)) : 0); }, 0);
