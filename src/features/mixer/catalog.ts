// The effects as somebody looks for them: by category, by what they are called or do, and favourites first.
import { useSyncExternalStore } from 'react';
import { PLUGIN } from '../../audio/plugins/catalogue';
import { ALL_EFFECTS } from '../../audio/fx/registry';
import type { EffectBase, FxCategory } from '../../audio/fx/types';
import { best, fitOf, typed, wordsOf } from '../../app/words';

export const CATEGORIES: readonly FxCategory[] = ['EQ and filters', 'Dynamics', 'Reverb and delay', 'Modulation', 'Saturation', 'Pitch and voice', 'Guitar and bass', 'Utility', 'Metering'];

/** Words people use for an effect that is called something else here. */
const ALSO: Partial<Record<FxCategory, string>> = {
  'EQ and filters': 'equaliser equalizer tone bass treble', Dynamics: 'loudness level squash punch', 'Reverb and delay': 'echo space room hall', Modulation: 'chorus flanger phaser tremolo wobble',
  Saturation: 'distortion drive warm overdrive', 'Pitch and voice': 'vocal tune autotune singing', 'Guitar and bass': 'amp pedal', Utility: 'volume gain width stereo mono', Metering: 'meter analyser analyzer lufs',
};

/** The same for single effects: what somebody wants to happen. */
const ASK: Partial<Record<string, string>> = {
  gain: 'louder quieter boost pan balance', eq3: 'bass boost treble bright brighter dull muddy muffled', eq8: 'bright muddy muffled boomy rumble', filter: 'muffled underwater telephone lowpass highpass',
  limiter: 'louder loud maximiser clipping', compressor: 'even steady louder sidechain side-chain ducking pumping', multiband: 'louder', gate: 'noise silence', deesser: 'sibilance harsh hiss', denoise: 'hiss hum background', transient: 'punchy drums',
  tune: 'auto-tune robot in tune', harmoniser: 'harmony choir', vocoder: 'robot talking synth talkbox', shifter: 'chipmunk deep octave transpose gender', tapedelay: 'dub space throw', doubler: 'thick double', reverb: 'church bathroom', bitcrusher: '8-bit retro', lofi: 'vinyl old record', imager: 'wider',
};

/** Settings that make a channel step back under the kick. Of a whole kit only the low end is listened to, which is the kick. */
export const duck = (kit: boolean): Record<string, number> => ({ threshold: -30, ratio: 4, attack: 2, release: 160, ...(kit ? { highcut: 90 } : {}) });

export interface Shelf { title: string; effects: EffectBase[] }
export const MOST_USED: Shelf = { title: 'Most used', effects: ['eq3', 'compressor', 'reverb', 'delay', 'limiter'].flatMap((id) => ALL_EFFECTS.filter((e) => e.id === id)) };
/** Hosted plugins belong to Advanced. */
export const effectsAt = (shelves: Shelf[], advanced: boolean): Shelf[] => (advanced ? shelves : shelves.flatMap((s) => { const effects = s.effects.filter((e) => !e.id.startsWith(PLUGIN)); return effects.length ? [{ ...s, effects }] : []; }));
/** Every word must be found somewhere. Without words, everything, with the favourites on top. */
export function findEffects(words: string, favourites: ReadonlySet<string>, list: readonly EffectBase[] = ALL_EFFECTS, slips = true): Shelf[] {
  const want = typed(words), ask = (e: EffectBase) => wordsOf(ASK[e.id] ?? '');
  const hits = list.map((e) => { const text = [...wordsOf(`${e.name} ${e.category} ${e.about} ${ALSO[e.category] ?? ''}`), ...ask(e)]; return { e, fits: want.map((w) => fitOf(w, text)) }; });
  // The name counts most, its beginning before the rest, then what is said about the effect, then its shelf.
  const starts = (e: EffectBase) => {
    const name = wordsOf(e.name), w = want[0], has = (text: readonly string[]) => fitOf(w, text) === 'start';
    return !w || name[0].startsWith(w) ? 0 : ask(e).includes(w) ? 0.5 : fitOf(w, name) ? 1 : has(ask(e)) ? 2 : has(wordsOf(e.about)) ? 3 : 4;
  };
  const found = best(hits, slips).map((h) => h.e), shelves = CATEGORIES.map((title) => ({ title: title as string, effects: found.filter((e) => e.category === title).sort((a, b) => starts(a) - starts(b)) })).filter((s) => s.effects.length);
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
