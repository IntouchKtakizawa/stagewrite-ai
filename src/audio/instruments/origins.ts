// Where the recorded instruments come from, and whether a song that is made with them has to name anyone.
import type { Patch } from '../../state/daw';
import { takesOf } from './hits';
import { refsOf } from './sounds';

export interface Origin {
  /** As it is written in credits. */
  name: string;
  licence: string;
  source: string;
  /** What a song has to say when it uses these recordings, or null when it need not say anything. */
  songCredit: string | null;
}
const CC0 = 'CC0 1.0', free = (name: string, source: string): Origin => ({ name, licence: CC0, source, songCredit: null });

/** By the id of a set (`set:<id>`) or by a folder of public/samples (`sample:<folder>/`). */
export const ORIGINS: Readonly<Record<string, Origin>> = {
  // Its author asks for a credit where the samples are passed on, which the app does. Music played with them is free of it.
  'set:recorded-epiano': { name: 'jRhodes3d by Jeffrey Learman', licence: 'CC BY 4.0', source: 'https://github.com/sfzinstruments/jlearman.jRhodes3d', songCredit: null },
  'set:recorded-guitar': free('Electric Guitar FSBS by FreePats', 'https://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html'),
  'sample:drums-acoustic/': free('Virtuosity Drums', 'https://github.com/sfzinstruments/virtuosity_drums'),
  'sample:percussion/': free('Versilian Community Sample Library', 'https://github.com/sgossner/VCSL'),
};
/** Origin of one sound, by its name in a patch. Undefined for anything that is not one of these recordings. */
export const originOf = (ref: string): Origin | undefined => { const at = takesOf(ref)[0] ?? ref, key = Object.keys(ORIGINS).find((k) => (k.endsWith('/') ? at.startsWith(k) : at === k)); return key ? ORIGINS[key] : undefined; };
/** Origins of all recordings of this kind that an instrument plays, each once. */
export const originsOf = (patch: Patch): Origin[] => [...new Set((patch.type === 'samples' ? [`set:${patch.set}`] : refsOf(patch)).map(originOf).filter((o) => o !== undefined))];
