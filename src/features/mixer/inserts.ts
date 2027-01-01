// What the parts of the mixer share about effects: which one is open, which ones failed, and how a
// change is heard before it is written to the song.
import { useSyncExternalStore } from 'react';
import { engine } from '../../audio/engine';
import { effectOf, newInsert } from '../../audio/fx/registry';
import { liveDesk, liveMix } from '../../audio/frozen';
import { getLayout } from '../../app/layout';
import { setUi, useStudio, useUi } from '../../app/studio';
import type { Insert } from '../../state/daw';
import { findInsert, type InsertPlace } from '../../state/mixer';
import type { Project } from '../../state/project';

/** Hear a song without keeping it, while a control is still moving. */
export const preview = (p: Project) => engine.update({ mix: liveMix(p), desk: liveDesk(p) });

export const effectName = (type: string) => effectOf(type)?.name ?? type;

/** Something to add: an effect with some of its values. */
export interface Recipe { type: string; params?: Record<string, number>; mix?: number }
export const fromRecipes = (list: readonly Recipe[]): Insert[] => list.map((r) => ({ ...newInsert(r.type, r.params), ...(r.mix !== undefined && r.mix < 1 && { mix: r.mix }) }));

/** An effect as it starts on a channel. A reverb or delay on a bus that others send to returns only its own sound. */
export const freshEffect = (p: Project, channel: string, type: string): Insert[] =>
  fromRecipes([{ type, params: effectOf(type)?.category === 'Reverb and delay' && p.buses.some((b) => b.id === channel) && Object.values(p.strips).some((s) => s.sends.some((x) => x.bus === channel)) ? { mix: 100 } : undefined }]);

// ---------- the open effect ----------

export const openInsert = (channel: string, insertId: string) => setUi({ trackId: channel, insertId, ...(getLayout() === 'phone' ? { pane: 'inspector' as const } : { inspectorOpen: true }) });
export const closeInsert = () => setUi({ insertId: null, ...(getLayout() === 'phone' ? { pane: 'editor' as const } : {}) });
/** The open effect, while its channel is the chosen one and it is still in the song. */
export function useOpenInsert(): InsertPlace | null {
  const { project } = useStudio(), id = useUi((s) => s.insertId), channel = useUi((s) => s.trackId);
  const at = findInsert(project, id);
  return at && at.channel === channel ? at : null;
}

// ---------- effects that could not run ----------

let failures: Readonly<Record<string, string>> = {};
const listeners = new Set<() => void>();
const setFailures = (next: typeof failures) => { failures = next; listeners.forEach((l) => l()); };
engine.onEffectFailure((insert, message) => setFailures({ ...failures, [insert]: message }));
export const useFailure = (insert: string): string | undefined => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => failures[insert]) ?? engine.effectFailure(insert);
export const retryEffects = () => { setFailures({}); engine.retryEffects(); };

// ---------- dragging ----------

/** An effect that is in the song already, by its id. */
export const DRAG_INSERT = 'application/x-stagewrite-insert';
/** New effects, as a list of recipes. */
export const DRAG_RECIPES = 'application/x-stagewrite-effects';
export function readRecipes(raw: string): Recipe[] {
  try { const v: unknown = JSON.parse(raw); return Array.isArray(v) ? v.filter((x): x is Recipe => !!x && typeof x === 'object' && !!effectOf(String((x as Recipe).type))) : []; } catch { return []; }
}
