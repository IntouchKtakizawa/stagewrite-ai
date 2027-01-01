// Settings of the piano roll and its clipboard. Kept outside React so both survive a change of editor.
import { useSyncExternalStore } from 'react';
import { GRID_VALUES, type GridValue } from '../../music/timing';
import type { NoteEvent } from '../../music/notes';
import type { Tool } from './controller';
import { isStamp, type Stamp } from './tools/chords';
import { parseGrooves, type Groove } from './tools/groove';

export type NewLength = 'grid' | GridValue;

/** A panel of the toolbar. It belongs to one part, and is gone when another one is opened. */
export type PanelId = 'quantise' | 'strum' | 'chop' | 'arpeggiate' | 'flam' | 'humanise' | 'chords' | 'arp' | 'touch';
export interface Panel { id: PanelId; part: string }

export interface RollState {
  tool: Tool;
  /** Length given to a new note. */
  newLength: NewLength;
  scale: boolean;
  /** Notes that are drawn and dragged keep to the scale. */
  stay: boolean;
  /** What the pencil adds, and how often its lowest note is moved to the top. */
  stamp: Stamp;
  inversion: number;
  ghosts: boolean;
  /** Tracks whose notes are not shown behind those of the open one. */
  unseen: readonly string[];
  velocity: boolean;
  follow: boolean;
  /** Percent. */
  strength: number;
  swing: number;
  ends: boolean;
  /** Feels taken from parts, on this device. Quantise uses the chosen one in place of an even grid. */
  grooves: readonly Groove[];
  groove: string | null;
  /** Percent: how far velocities follow the groove. */
  touch: number;
  panel: Panel | null;
  /** Copied notes, with the first one at tick 0. */
  clip: readonly NoteEvent[];
}

const KEY = 'sw3:pianoroll';
const PERSISTED = ['newLength', 'scale', 'ghosts', 'velocity', 'follow', 'strength', 'swing', 'ends', 'stay', 'stamp', 'inversion', 'unseen', 'grooves', 'groove', 'touch'] as const;
const DEFAULTS: RollState = { tool: 'select', newLength: 'grid', scale: true, stay: false, stamp: 'note', inversion: 0, ghosts: true, unseen: [], velocity: true, follow: true, strength: 100, swing: 0, ends: false, grooves: [], groove: null, touch: 50, panel: null, clip: [] };

/** Hidden tracks that are remembered. Songs that are gone must not fill the store. */
export const UNSEEN = 200;

function restore(): RollState {
  const out = { ...DEFAULTS };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    for (const k of ['scale', 'ghosts', 'velocity', 'follow', 'ends', 'stay'] as const) if (typeof raw[k] === 'boolean') out[k] = raw[k];
    for (const k of ['strength', 'swing', 'touch'] as const) if (typeof raw[k] === 'number' && raw[k] >= 0 && raw[k] <= 100) out[k] = raw[k];
    if (GRID_VALUES.some((g) => g.value === raw.newLength)) out.newLength = raw.newLength as GridValue;
    if (isStamp(raw.stamp)) out.stamp = raw.stamp;
    if (raw.inversion === 1 || raw.inversion === 2) out.inversion = raw.inversion;
    if (Array.isArray(raw.unseen)) out.unseen = raw.unseen.filter((x) => typeof x === 'string').slice(-UNSEEN);
    out.grooves = parseGrooves(raw.grooves);
    if (out.grooves.some((g) => g.id === raw.groove)) out.groove = raw.groove as string;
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
