// The effects as somebody looks for them: by category, by what they are called or do, and favourites first.
import { useSyncExternalStore } from 'react';
import { PLUGIN } from '../../audio/plugins/catalogue';
import { ALL_EFFECTS } from '../../audio/fx/registry';
import type { EffectBase, FxCategory } from '../../audio/fx/types';

export const CATEGORIES: readonly FxCategory[] = ['EQ and filters', 'Dynamics', 'Reverb and delay', 'Modulation', 'Saturation', 'Pitch and voice', 'Guitar and bass', 'Utility', 'Metering'];

/** Words people use for an effect that is called something else here. */
const ALSO: Partial<Record<FxCategory, string>> = {
  'EQ and filters': 'equaliser equalizer tone bass treble', Dynamics: 'loudness level squash punch', 'Reverb and delay': 'echo space room hall', Modulation: 'chorus flanger phaser tremolo wobble',
  Saturation: 'distortion drive warm overdrive', 'Pitch and voice': 'vocal tune autotune singing', 'Guitar and bass': 'amp pedal', Utility: 'volume gain width stereo mono', Metering: 'meter analyser analyzer lufs',
};

/** The same for single effects. */
const CALLED: Readonly<Record<string, string>> = { compressor: 'sidechain side-chain ducking pumping' };

/** Settings that make a channel step back under the kick. Of a whole kit only the low end is listened to, which is the kick. */
export const duck = (kit: boolean): Record<string, number> => ({ threshold: -30, ratio: 4, attack: 2, release: 160, ...(kit ? { highcut: 90 } : {}) });

export interface Shelf { title: string; effects: EffectBase[] }
/** Hosted plugins belong to Advanced. */
export const effectsAt = (shelves: Shelf[], advanced: boolean): Shelf[] => (advanced ? shelves : shelves.flatMap((s) => { const effects = s.effects.filter((e) => !e.id.startsWith(PLUGIN)); return effects.length ? [{ ...s, effects }] : []; }));
/** Every word must be found somewhere. Without words, everything, with the favourites on top. */
export function findEffects(words: string, favourites: ReadonlySet<string>, list: readonly EffectBase[] = ALL_EFFECTS): Shelf[] {
  const want = words.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (e: EffectBase) => { const text = `${e.name} ${e.category} ${e.about} ${ALSO[e.category] ?? ''} ${CALLED[e.id] ?? ''}`.toLowerCase(); return want.every((w) => text.includes(w)); };
  // The name counts most, its beginning before the rest, then what is said about the effect, then its shelf.
  const starts = (e: EffectBase) => { const name = e.name.toLowerCase(), w = want[0]; return !w || name.startsWith(w) ? 0 : name.includes(w) ? 1 : e.about.toLowerCase().includes(w) ? 2 : 3; };
  const found = list.filter(hit), shelves = CATEGORIES.map((title) => ({ title: title as string, effects: found.filter((e) => e.category === title).sort((a, b) => starts(a) - starts(b)) })).filter((s) => s.effects.length);
  if (want.length) return shelves.sort((a, b) => Math.min(...a.effects.map(starts)) - Math.min(...b.effects.map(starts)));
  const loved = found.filter((e) => favourites.has(e.id));
  return loved.length ? [{ title: 'Favourites', effects: loved }, ...shelves] : shelves;
}

const KEY = 'sw4:fx-favourites';
const read = (): ReadonlySet<string> => { try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []); } catch { return new Set(); } };
let favourites: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();
const current = () => (favourites ??= read());
export function toggleFavourite(id: string) {
  const next = new Set(current());
  if (!next.delete(id)) next.add(id);
  favourites = next;
  try { localStorage.setItem(KEY, JSON.stringify([...next])); } catch { /* kept until the page closes */ }
  listeners.forEach((l) => l());
}
export const useFavourites = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, current);
