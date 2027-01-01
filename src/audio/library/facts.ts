// What is said about a recorded instrument. Everything here is counted in its files or kept with its source.
import type { Articulation } from '../../state/performance';
import { infoOf } from './catalogue';
import type { Family, LibraryInfo } from './types';

export const FAMILY_NAMES: Readonly<Record<Family, string>> = {
  piano: 'Piano', keys: 'Electric piano and keys', organ: 'Organ', guitar: 'Guitar', ukulele: 'Ukulele', bass: 'Bass', strings: 'Strings', harp: 'Harp', brass: 'Brass', woodwind: 'Woodwind',
  mallet: 'Mallets', bell: 'Bells', percussion: 'Percussion', drums: 'Drum kits', electronic: 'Electronic',
};
export const ARTICULATION_NAMES: Readonly<Record<Articulation, string>> = {
  sustain: 'Sustained', legato: 'Legato', staccato: 'Staccato', spiccato: 'Spiccato', pizzicato: 'Pizzicato', tremolo: 'Tremolo', marcato: 'Marcato', mute: 'Muted', dead: 'Dead note', slap: 'Slap', harmonic: 'Harmonic', ghost: 'Ghost note', rim: 'Rim', brush: 'Brush', soft: 'Soft',
};
const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : more}`;
/** Keys between two recordings, in words. A kit has one recording point for each of its pieces. */
function spacingOf(i: LibraryInfo): string {
  if (i.family === 'drums') return 'Every piece on its own';
  return i.spacing <= 1 ? 'Every key' : `Every ${many(i.spacing, 'semitone')} or closer`;
}
/** Facts in the order they are shown, as pairs of a name and what it is. */
export function factsOf(i: LibraryInfo): [name: string, value: string][] {
  return [
    ['Recordings', i.recordings.toLocaleString('en-GB')], ['Loudness layers', `${i.layers}`], ['Takes of each note', `${i.robins}`], ['Recorded', spacingOf(i)],
    ['Ways of playing', i.articulations.map((a) => ARTICULATION_NAMES[a]).join(', ')],
  ];
}
export const LICENCE_NAMES: Readonly<Record<LibraryInfo['source']['licence'], string>> = { 'CC0-1.0': 'CC0 1.0, no conditions', 'CC-BY-3.0': 'CC BY 3.0, name the author', 'CC-BY-4.0': 'CC BY 4.0, name the author', 'Public domain': 'Public domain', 'Iowa MIS': 'Free for any use, by the University of Iowa' };
/** Whether the licence asks for the author to be named where the music is published. */
export const mustCredit = (i: LibraryInfo) => i.source.licence.startsWith('CC-BY');

const nameOf = (id: string) => infoOf(id)?.name ?? id;
const listed = (names: readonly string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
/** Says which instruments did not arrive, and for which of them there is nothing at all to play (`none`). */
export function missingWords(ids: readonly string[], none: (id: string) => boolean = () => false): string {
  const silent = ids.filter(none), some = ids.filter((id) => !silent.includes(id));
  return [
    silent.length && `None of the recordings of ${listed(silent.map(nameOf))} could be loaded, so ${silent.length === 1 ? 'it is' : 'they are'} silent.`,
    some.length && `${silent.length ? 'Some recordings' : 'Recordings'} of ${listed(some.map(nameOf))} could not be loaded, so some of ${some.length === 1 ? 'its' : 'their'} notes are silent.`,
  ].filter(Boolean).join(' ');
}
