// Settings of the piano roll and its clipboard. Kept outside React so both survive a change of editor.
import { useSyncExternalStore } from 'react';
import { GRID_VALUES, type GridValue } from '../../music/timing';
import type { NoteEvent } from '../../music/notes';
import type { Tool } from './controller';

export type NewLength = 'grid' | GridValue;

export interface RollState {
  tool: Tool;
  /** Length given to a new note. */
  newLength: NewLength;
  scale: boolean;
  ghosts: boolean;
  velocity: boolean;
  follow: boolean;
  /** Percent. */
  strength: number;
  swing: number;
  ends: boolean;
  /** Copied notes, with the first one at tick 0. */
  clip: readonly NoteEvent[];
}

const KEY = 'sw3:pianoroll';
const PERSISTED = ['newLength', 'scale', 'ghosts', 'velocity', 'follow', 'strength', 'swing', 'ends'] as const;
const DEFAULTS: RollState = { tool: 'select', newLength: 'grid', scale: true, ghosts: true, velocity: true, follow: true, strength: 100, swing: 0, ends: false, clip: [] };

function restore(): RollState {
  const out = { ...DEFAULTS };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    for (const k of ['scale', 'ghosts', 'velocity', 'follow', 'ends'] as const) if (typeof raw[k] === 'boolean') out[k] = raw[k];
    for (const k of ['strength', 'swing'] as const) if (typeof raw[k] === 'number' && raw[k] >= 0 && raw[k] <= 100) out[k] = raw[k];
    if (GRID_VALUES.some((g) => g.value === raw.newLength)) out.newLength = raw.newLength as GridValue;
  } catch { /* the defaults are fine */ }
  return out;
}

let state = restore();
const listeners = new Set<() => void>();
export const getRoll = () => state;
export function setRoll(patch: Partial<RollState>) {
  state = { ...state, ...patch };
  if (PERSISTED.some((k) => k in patch)) try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(PERSISTED.map((k) => [k, state[k]])))); } catch { /* not essential */ }
  listeners.forEach((l) => l());
}
export const useRoll = (): RollState => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getRoll);
