// Settings the user saved on this device: values of one effect, and the effects of a whole channel.
import { useSyncExternalStore } from 'react';

import { num, unit } from '../../state/parse';
import type { MacroRecipe } from '../../state/macros';

export interface FxPreset { name: string; params: Record<string, number> }
export interface ChannelPreset { id: string; name: string; inserts: { type: string; on: boolean; params: Record<string, number>; mix?: number }[]; macros?: MacroRecipe[] }
interface Saved { effects: Record<string, FxPreset[]>; channels: ChannelPreset[] }

const KEY = 'fxpreset:sw4', NAME = 40, MOST = 200;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const numbers = (v: unknown) => Object.fromEntries(Object.entries(isObject(v) ? v : {}).filter((e): e is [string, number] => Number.isFinite(e[1])));
const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObject).slice(0, MOST) : []);
const nameOf = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, NAME) : 'Preset');

export function parsePresets(raw: string | null): Saved {
  let v: unknown = null;
  try { v = JSON.parse(raw ?? 'null'); } catch { /* starts empty */ }
  const o = isObject(v) ? v : {};
  return {
    effects: Object.fromEntries(Object.entries(isObject(o.effects) ? o.effects : {}).map(([type, l]) => [type, list(l).map((x) => ({ name: nameOf(x.name), params: numbers(x.params) }))])),
    channels: list(o.channels).map((x, i) => ({ id: typeof x.id === 'string' ? x.id : `p${i}`, name: nameOf(x.name), inserts: list(x.inserts).filter((n) => typeof n.type === 'string').slice(0, 16).map((n) => ({ type: n.type as string, on: n.on !== false, params: numbers(n.params), ...(num(n.mix) !== undefined && { mix: unit(n.mix, 1) }) })), ...(Array.isArray(x.macros) && { macros: list(x.macros).slice(0, 8).map((m) => ({ name: nameOf(m.name), value: unit(m.value, 0), maps: list(m.maps).filter((t) => typeof t.param === 'string' && num(t.at) !== undefined).slice(0, 16).map((t) => ({ at: t.at as number, param: t.param as string, from: unit(t.from, 0), to: unit(t.to, 1) })) })) }) })),
  };
}

let saved: Saved | null = null;
const listeners = new Set<() => void>();
const current = () => { if (!saved) { let raw: string | null = null; try { raw = localStorage.getItem(KEY); } catch { /* starts empty */ } saved = parsePresets(raw); } return saved; };
/** False when the browser would not keep it. */
function write(next: Saved): boolean {
  saved = next;
  listeners.forEach((l) => l());
  try { localStorage.setItem(KEY, JSON.stringify(next)); return true; } catch { return false; }
}
export const usePresets = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, current);

/** Saving under a name that is taken replaces it. */
export const saveFxPreset = (type: string, name: string, params: Record<string, number>) => { const p = current(), entry = { name: nameOf(name), params }; return write({ ...p, effects: { ...p.effects, [type]: [...(p.effects[type] ?? []).filter((x) => x.name !== entry.name), entry] } }); };
export const dropFxPreset = (type: string, name: string) => { const p = current(); return write({ ...p, effects: { ...p.effects, [type]: (p.effects[type] ?? []).filter((x) => x.name !== name) } }); };
export const saveChannelPreset = (preset: ChannelPreset) => { const p = current(), entry = { ...preset, name: nameOf(preset.name) }; return write({ ...p, channels: [...p.channels.filter((x) => x.name !== entry.name), entry] }); };
export const dropChannelPreset = (id: string) => { const p = current(); return write({ ...p, channels: p.channels.filter((x) => x.id !== id) }); };
