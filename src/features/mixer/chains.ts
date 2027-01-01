// Ready-made effects for a whole channel. The list is in audio/fx/chains.ts; until that file is part
// of the app there are none, and the browser does not mention them.
import { best, fitOf, typed, wordsOf } from '../../app/words';
import { getPreset, type PresetCategory } from '../../audio/instruments/presets';
import { INSTRUMENT_INFO, type InstrumentCategory } from '../../audio/presets';
import { effectOf } from '../../audio/fx/registry';
import type { Project } from '../../state/project';
import type { Recipe } from './inserts';

export interface Chain { id: string; name: string; for: string; about: string; inserts: Recipe[] }

const files = import.meta.glob<{ CHAINS?: Chain[] }>('../../audio/fx/chains.ts', { eager: true });
/** Only those whose effects are all here: half a chain is another sound. */
export const CHAINS: readonly Chain[] = Object.values(files).flatMap((f) => f.CHAINS ?? []).filter((c) => c.inserts.length && c.inserts.every((i) => effectOf(i.type)));

/** Other words for what a chain is for. */
const ALSO: Partial<Record<string, string>> = { voice: 'vocal singing speech microphone', guitar: 'strings', bass: 'low', keys: 'piano organ electric rhodes', synth: 'synthesiser pad lead arpeggio pluck', strings: 'violin cello orchestra ensemble', drums: 'beat kit percussion' };
/** Anything that is not listed is some kind of keyboard. */
const SHELVES: Partial<Record<InstrumentCategory | PresetCategory, string>> = { Guitars: 'guitar', Bass: 'bass', Strings: 'strings', Orchestral: 'strings', Synths: 'synth', 'Modern Synths': 'synth', 'Drums and Percussion': 'drums' };
/** What a channel plays, as far as the song tells. A recording can be anything, so it says nothing. */
export function kindOf(p: Project, id: string): string | null {
  const t = p.tracks.find((x) => x.id === id);
  if (id === 'drums' || t?.kind === 'drum') return 'drums';
  if (id === 'bass') return 'bass';
  if (t?.kind === 'instrument' && t.patch?.type === 'pads') return 'drums';
  // A synth sound chosen for the channel is what is heard, not the instrument the channel was made with.
  if (t?.kind === 'instrument' && t.patch?.type === 'synth') return SHELVES[getPreset(t.patch.preset).category] ?? 'keys';
  const plays = id === 'chords' ? p.playback.instrument : t?.kind === 'instrument' ? t.instrument : null;
  if (!plays) return null;
  return SHELVES[INSTRUMENT_INFO[plays].category] ?? 'keys';
}
/** The chains that answer to all the words, those for this kind of channel first. */
export function chainsFor(words: string, kind: string | null, slips = true): Chain[] {
  const want = typed(words);
  const hits = CHAINS.map((c) => { const text = wordsOf(`${c.name} ${c.for} ${c.about} ${ALSO[c.for] ?? ''} ${c.inserts.map((i) => effectOf(i.type)?.name).join(' ')} chain channel`); return { c, fits: want.map((w) => fitOf(w, text)) }; });
  return best(hits, slips).map((h) => h.c).sort((a, b) => Number(b.for === kind) - Number(a.for === kind));
}
