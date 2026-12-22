// The ideas on the table. They live outside React and outside the song: the panel can close and open
// again without losing them, and nothing here is ever saved into a project.
import { useSyncExternalStore } from 'react';
import type { InstrumentId } from '../../audio/presets';
import type { Project } from '../../state/project';
import { basis, isIdea, writeIdea, type ComposeOptions, type ComposeRequest, type Placing, type Where, type WriteKind, type Written } from './ideas';

export interface Settings {
  kind: WriteKind;
  where: Where;
  /** Instrument of the track to be made, or null to write on the selected track. */
  newInstrument: InstrumentId | null;
  /** Where a harmony goes: beside the melody, or on another track. */
  harmonyTo: string;
  placing: Placing;
  muteBand: boolean;
  /** Bars of chords to write, or null for as many as the section has. */
  bars: number | null;
  options: ComposeOptions;
  /** How rich the chords are, or null to follow the song's own setting. */
  colour: ComposeOptions['complexity'] | null;
  /** Number of the next idea. */
  next: number;
}
export interface Candidate { id: string; seed: number; request: ComposeRequest; written: Written; basis: string; favourite: boolean }
export interface Table { settings: Settings; candidates: Candidate[] }

const START: Settings = {
  kind: 'chords', where: 'section', newInstrument: null, harmonyTo: 'same', placing: 'replace', muteBand: true, bars: null, colour: null, next: 1,
  options: { cadence: 'closed', harmonicRhythm: 'medium', complexity: 'standard', fit: null, contour: 'arch', density: 'medium', spread: 'comfortable', ending: 'closed', side: 'below', bass: 'held', comp: 'held', vary: 'rhythm' },
};
/** Ideas in one batch. */
export const BATCH = 4;
const MOST = 40;

const tables = new Map<string, Table>();
const listeners = new Set<() => void>();
export const getTable = (projectId: string): Table => {
  let t = tables.get(projectId);
  if (!t) tables.set(projectId, t = { settings: START, candidates: [] });
  return t;
};
const put = (projectId: string, patch: Partial<Table>) => { tables.set(projectId, { ...getTable(projectId), ...patch }); listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useTable = (projectId: string): Table => useSyncExternalStore(subscribe, () => getTable(projectId));

export const setSettings = (projectId: string, patch: Partial<Settings>) => put(projectId, { settings: { ...getTable(projectId).settings, ...patch } });
export const setOptions = (projectId: string, patch: Partial<ComposeOptions>) => { const { settings } = getTable(projectId); setSettings(projectId, { options: { ...settings.options, ...patch } }); };

/** The richness chords are written with, wherever they are asked for. */
export const colourOf = (p: Project) => getTable(p.id).settings.colour ?? p.complexity;

/** Ideas shown together: the same kind of writing for the same section. */
export const belongs = (c: Candidate, kind: WriteKind, sectionId: string) => c.request.kind === kind && c.request.sectionId === sectionId;

const make = (p: Project, request: ComposeRequest, seed: number, favourite = false): Candidate =>
  ({ id: `${request.kind}-${request.sectionId}-${seed}`, seed, request, written: writeIdea(p, request, seed), basis: basis(p, request), favourite });
const content = (w: Written) => (isIdea(w) ? JSON.stringify('chords' in w ? w.chords.map(({ id: _id, ...c }) => c) : w.notes) : w.reason);

/** Write ideas that differ from each other and from `beside`, counting up from `from`. */
function fresh(p: Project, request: ComposeRequest, from: number, count: number, beside: readonly Candidate[]) {
  const seen = new Set(beside.map((c) => content(c.written))), numbers = new Set(beside.map((c) => c.seed));
  const out: Candidate[] = [];
  let seed = from;
  // Some requests only have a few answers, so stop looking after a while.
  for (; out.length < count && seed < from + count * 6; seed++) {
    if (numbers.has(seed)) continue;
    const c = make(p, request, seed), id = content(c.written);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(c);
    if (!isIdea(c.written)) { seed++; break; }
  }
  return { out, next: seed };
}

/** Write a new batch in place of the last one. Favourites stay. */
export function generate(p: Project, request: ComposeRequest): Candidate[] {
  const { candidates, settings } = getTable(p.id);
  const mine = candidates.filter((c) => belongs(c, request.kind, request.sectionId));
  const kept = mine.filter((c) => c.favourite && isIdea(c.written));
  const { out, next } = fresh(p, request, settings.next, BATCH, kept);
  const others = candidates.filter((c) => !mine.includes(c));
  put(p.id, { candidates: [...others, ...kept, ...out].slice(-MOST), settings: { ...settings, next } });
  return out;
}

/** Swap one idea for another written from the same request and the song as it is now. */
export function replaceOne(p: Project, id: string) {
  const { candidates, settings } = getTable(p.id), was = candidates.find((c) => c.id === id);
  if (!was) return;
  const beside = candidates.filter((c) => belongs(c, was.request.kind, was.request.sectionId));
  const { out, next } = fresh(p, was.request, settings.next, 1, beside);
  if (out.length) put(p.id, { candidates: candidates.map((c) => (c === was ? out[0] : c)), settings: { ...settings, next } });
}

/** Write the same number again for the song as it is now. */
export function rewrite(p: Project, id: string) {
  put(p.id, { candidates: getTable(p.id).candidates.map((c) => (c.id === id ? make(p, c.request, c.seed, c.favourite) : c)) });
}
export const toggleFavourite = (projectId: string, id: string) => put(projectId, { candidates: getTable(projectId).candidates.map((c) => (c.id === id ? { ...c, favourite: !c.favourite } : c)) });
export const discard = (projectId: string, id: string) => put(projectId, { candidates: getTable(projectId).candidates.filter((c) => c.id !== id) });
