// The built-in sounds of the synthesiser, and the kits.
import type { Patch, SynthPatch } from '../../../state/daw';
import { RECORDED_KITS } from '../hits';
import { KITS, kitPatch } from '../kits';
import { RECORDED, recordedPatch } from '../recorded';
import { BASSES, BOOM } from './basses';
import { GUITARS } from './guitars';
import { KEYBOARDS } from './keyboards';
import { TRIMS } from './levels';
import { ORCHESTRAL } from './orchestral';
import { PERCUSSION } from './percussion';
import { SYNTHS } from './synths';
import type { Preset, PresetCategory } from './types';

export { PRESET_CATEGORIES, type Preset, type PresetCategory } from './types';

export const PRESETS: readonly Preset[] = [...KEYBOARDS, ...GUITARS, ...BASSES, ...ORCHESTRAL, ...SYNTHS, ...PERCUSSION].map((p) => ({ ...p, trim: TRIMS[p.id] ?? -14 }));
const byId = new Map(PRESETS.map((p) => [p.id, p]));
/** Played for a preset that this version does not know, so that a song from a newer one is not silent. */
const PLAIN = byId.get('keys-poly')!;
export const getPreset = (id: string): Preset => byId.get(id) ?? PLAIN;
export const isPreset = (id: string) => byId.has(id);

/** A preset as it is put on a track. Its level is written into the song, so that a song from before stays as loud as it was. */
export const presetPatch = (p: Preset): SynthPatch => ({ type: 'synth', preset: p.id, name: p.name, params: p.id.startsWith('bass-boom') ? { gain: BOOM } : {} });

/** Something that can be chosen for a track. */
export interface Sound { id: string; name: string; category: PresetCategory; tags: readonly string[]; about?: string; patch: Patch; /** Note to try it with. */ home: number; drums: boolean }
export const SOUNDS: readonly Sound[] = [
  ...RECORDED.map((r): Sound => ({ id: r.set.id, name: r.set.name, category: r.set.category as PresetCategory, tags: r.tags, about: r.about, patch: recordedPatch(r), home: r.home, drums: false })),
  ...PRESETS.map((p): Sound => ({ id: p.id, name: p.name, category: p.category, tags: p.tags, patch: presetPatch(p), home: p.home, drums: false })),
  ...KITS.map((k): Sound => ({ id: `kit-${k.id}`, name: `${k.name} kit`, category: 'Drums and Percussion', tags: ['drum kit', ...k.tags], about: k.about, patch: kitPatch(k), home: 36, drums: true })),
  ...RECORDED_KITS.map((k): Sound => ({ id: `kit-${k.id}`, name: k.name, category: 'Drums and Percussion', tags: k.tags, about: k.about, patch: k.patch, home: 36, drums: true })),
];
