// Macro knobs: one knob of a channel that moves several controls of its effects, each within a range of
// its own. Turning one writes the controls themselves, so what is heard, frozen and exported is always
// what the effects say, and a song sounds the same with its macros taken off.
import { effectOf } from '../audio/fx/registry';
import { fillParams, fromUnit, toUnit, type ParamDef } from '../audio/fx/types';
import { uid } from '../music/theory';
import { DAW_LIMITS, type Insert, type Macro, type MacroMap } from './daw';
import { hasStrip, replaceInserts, stripOf } from './mixer';
import type { Project } from './project';

const withMacros = (p: Project, channel: string, macros: readonly Macro[]): Project => {
  const { macros: _was, ...strip } = stripOf(p, channel);
  return { ...p, strips: { ...p.strips, [channel]: { ...strip, ...(macros.length ? { macros: [...macros] } : {}) } } };
};
const edit = (p: Project, channel: string, id: string, fn: (m: Macro) => Macro | null): Project =>
  withMacros(p, channel, (stripOf(p, channel).macros ?? []).flatMap((m) => { const next = m.id === id ? fn(m) : m; return next ? [next] : []; }));

/** The control a map moves, if its effect is still on the channel. */
export function mappedParam(p: Project, channel: string, m: MacroMap): { insert: Insert; def: ParamDef } | null {
  const insert = stripOf(p, channel).inserts.find((i) => i.id === m.insert), def = insert && effectOf(insert.type)?.params.find((d) => d.id === m.param);
  return insert && def ? { insert, def } : null;
}
/** The macros of a channel that move something. */
export const macrosOf = (p: Project, channel: string): Macro[] => (stripOf(p, channel).macros ?? []).filter((m) => m.maps.some((x) => mappedParam(p, channel, x)));

/** Turn a macro, 0..1, and everything on it. */
export function turnMacro(p: Project, channel: string, id: string, value: number): Project {
  const m = stripOf(p, channel).macros?.find((x) => x.id === id);
  if (!m) return p;
  const at = Math.min(1, Math.max(0, value)), moved = new Map<string, Record<string, number>>();
  for (const x of m.maps) { const t = mappedParam(p, channel, x); if (t) moved.set(x.insert, { ...moved.get(x.insert), [x.param]: fromUnit(t.def, x.from + (x.to - x.from) * at) }); }
  const next = edit(p, channel, id, (was) => ({ ...was, value: at })), strip = stripOf(next, channel);
  return { ...next, strips: { ...next.strips, [channel]: { ...strip, inserts: strip.inserts.map((i) => (moved.has(i.id) ? { ...i, params: { ...i.params, ...moved.get(i.id) } } : i)) } } };
}

export const renameMacro = (p: Project, channel: string, id: string, name: string) => edit(p, channel, id, (m) => ({ ...m, name: name.trim().slice(0, 40) || m.name }));
/** The controls stay where the macro left them. */
export const removeMacro = (p: Project, channel: string, id: string) => edit(p, channel, id, () => null);
const isMap = (x: MacroMap, insert: string, param: string) => x.insert === insert && x.param === param;
export const unmap = (p: Project, channel: string, id: string, insert: string, param: string) => edit(p, channel, id, (m) => { const maps = m.maps.filter((x) => !isMap(x, insert, param)); return maps.length ? { ...m, maps } : null; });
/** Another range for one control, heard at once. */
export const setRange = (p: Project, channel: string, id: string, insert: string, param: string, range: { from?: number; to?: number }) => {
  const next = edit(p, channel, id, (m) => ({ ...m, maps: m.maps.map((x) => (isMap(x, insert, param) ? { ...x, ...range } : x)) }));
  return turnMacro(next, channel, id, stripOf(next, channel).macros?.find((m) => m.id === id)?.value ?? 0);
};

/** Why a control cannot be put on this macro, or null when it can. A control follows one macro only. */
export function mapRefusal(p: Project, channel: string, id: string | null, insert: string, param: string): string | null {
  const all = stripOf(p, channel).macros ?? [];
  if (all.some((m) => m.maps.some((x) => isMap(x, insert, param)))) return 'A macro moves this already';
  if (id === null) return all.length >= DAW_LIMITS.macros ? `A channel holds up to ${DAW_LIMITS.macros} macros` : null;
  return (all.find((m) => m.id === id)?.maps.length ?? 0) >= DAW_LIMITS.macroMaps ? `A macro moves up to ${DAW_LIMITS.macroMaps} controls` : null;
}
/** Put a control on a macro, or with `id` null on a new one that starts where the control is. */
export function mapParam(p: Project, channel: string, id: string | null, insert: string, param: string): Project {
  const t = mappedParam(p, channel, { insert, param, from: 0, to: 1 });
  if (!t || !hasStrip(p, channel) || mapRefusal(p, channel, id, insert, param)) return p;
  const now = toUnit(t.def, fillParams([t.def], t.insert.params)[param]);
  if (id === null) return withMacros(p, channel, [...(stripOf(p, channel).macros ?? []), { id: uid() + uid(), name: t.def.name, value: now, maps: [{ insert, param, from: 0, to: 1 }] }]);
  // The widest range that has the control where it is while the macro is where it is, so adding it is not heard. A
  // control at the end of its way has no such range, and gets all of it once the macro is turned.
  return edit(p, channel, id, (m) => { const wide = Math.min(m.value < 1 ? (1 - now) / (1 - m.value) : 1, m.value > 0 ? now / m.value : 1, 1), fits = wide > 0.02; return { ...m, maps: [...m.maps, { insert, param, from: fits ? now - m.value * wide : 0, to: fits ? now + (1 - m.value) * wide : 1 }] }; });
}

// ---------- with chains and presets ----------

/** A macro that is not in a song yet: `at` is the place of the effect in its row. */
export interface MacroRecipe { name: string; value: number; maps: { at: number; param: string; from: number; to: number }[] }
export const macroRecipes = (p: Project, channel: string): MacroRecipe[] => macrosOf(p, channel).map((m) => ({ name: m.name, value: m.value, maps: m.maps.flatMap(({ insert, ...x }) => { const at = stripOf(p, channel).inserts.findIndex((i) => i.id === insert); return at < 0 ? [] : [{ at, ...x }]; }) }));
/** Replace the effects of a channel together with its macros. */
export function replaceChain(p: Project, channel: string, inserts: readonly Insert[], recipes: readonly MacroRecipe[] = []): Project {
  const next = replaceInserts(p, channel, inserts);
  if (next === p) return p;
  return withMacros(next, channel, recipes.slice(0, DAW_LIMITS.macros).map((m) => ({ id: uid() + uid(), name: m.name, value: m.value, maps: m.maps.filter((x) => inserts[x.at]).slice(0, DAW_LIMITS.macroMaps).map(({ at, ...x }) => ({ insert: inserts[at].id, ...x })) })).filter((m) => m.maps.length));
}
