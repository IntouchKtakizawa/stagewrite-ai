// What was done to songs in the project browser, to take back with Undo there. The undo of a song itself
// is another list: it belongs to the editor, and what it changes would not be seen from here.
import { useSyncExternalStore } from 'react';

export interface SongStep { /** Such as: delete "Night bus". */ what: string; ids: readonly string[]; /** True when it has been taken back. */ back: () => Promise<boolean> }
const MOST = 30;
let steps: readonly SongStep[] = [];
const listeners = new Set<() => void>();
const set = (next: readonly SongStep[]) => { steps = next; listeners.forEach((l) => l()); };

export const noteStep = (step: SongStep) => set([...steps, step].slice(-MOST));
/** Take a step back, once, whether from its message or with Undo. Null when it cannot be any more: that has been done already, or the songs are gone. */
export async function takeBack(step: SongStep): Promise<boolean | null> {
  if (!steps.includes(step)) return null;
  set(steps.filter((s) => s !== step));
  return step.back();
}
export const lastStep = (): SongStep | null => steps.at(-1) ?? null;
/** These songs are gone for good, and with them what could be taken back. */
export const forgetSteps = (ids: readonly string[]) => set(steps.filter((s) => !s.ids.length || s.ids.some((id) => !ids.includes(id))));
export const useLastStep = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, lastStep);
