// What is typed into the search of the browser: words, a tempo or a range of tempos, and a key.
import { fitTo, related, type Key } from '../../audio/loops/fit';
import { isShot, type StarterSound } from '../../audio/loops/starter';
import { nearTempo } from '../../state/slices';
import { keyOfSound, tempoOfSound, type Category, type Sound } from '../sampler/library';

/** Something a sound has to be. A word may be meant as part of a name or as a tempo or key, so either will do. */
export interface Term { word: string; bpm?: [from: number, to: number]; key?: { tonic: number; mode: 'major' | 'minor' } }

const NOTES: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
export function parseSearch(text: string): Term[] {
  const s = text.trim().toLowerCase().replace(/♯/g, '#').replace(/♭/g, 'b').replace(/(\d)\s*(?:-|–|to)\s*(\d)/g, '$1-$2').replace(/(\d)\s*bpm\b/g, '$1').replace(/\b([a-g][#b]?)\s*(maj(?:or)?|min(?:or)?|m)(?=\s|$)/g, (_, n: string, m: string) => `${n}:${m === 'm' || m.startsWith('min') ? 'minor' : 'major'}`);
  return s.split(/\s+/).filter(Boolean).map((word): Term => {
    const range = /^(\d{2,3}(?:\.\d+)?)(?:-(\d{2,3}(?:\.\d+)?))?$/.exec(word), key = /^([a-g])([#b]?)(?::(major|minor))?$/.exec(word);
    if (range) { const a = Number(range[1]), b = Number(range[2] ?? a); return { word, bpm: range[2] ? [Math.min(a, b), Math.max(a, b)] : [a - 1.5, a + 1.5] }; }
    // A note on its own is a major key only when it has a sign. "a" alone may be the beginning of a word.
    if (key && (key[3] || key[2])) return { word: word.replace(':', ' '), key: { tonic: (NOTES[key[1]] + (key[2] === '#' ? 1 : key[2] ? 11 : 0)) % 12, mode: (key[3] as 'major' | 'minor') ?? 'major' } };
    return { word };
  });
}
interface Facts { text: string; bpm: number | null; key: Key | null }
export const matches = (terms: readonly Term[], f: Facts) => terms.every((t) => f.text.toLowerCase().includes(t.word) || (!!t.bpm && f.bpm !== null && f.bpm >= t.bpm[0] && f.bpm <= t.bpm[1]) || (!!t.key && !!f.key && f.key.tonic === t.key.tonic && f.key.mode === t.key.mode));

export const factsOf = ({ info, meta }: Sound): Facts => ({ text: `${info.name} ${meta.category} ${meta.folder} ${meta.tags.join(' ')}`, bpm: tempoOfSound(meta)?.bpm ?? null, key: keyOfSound(meta) });
/** Loops with notes are in the key of the song, whatever it is. */
export const starterFacts = (l: StarterSound, song: Key): Facts => ({ text: `${l.name} ${l.kind} ${l.style} ${l.tags.join(' ')} ${starterCategory(l)}`, bpm: isShot(l) ? null : l.bpm, key: 'notes' in l ? song : null });
export const starterCategory = (l: StarterSound): Category => (l.kind === 'Drums' ? 'Beats' : l.kind === 'One-shots' ? 'One-Shots' : 'Loops');

/** Near enough in tempo, counted at half or double as well, and in a key that goes with that of the song. */
export function fitsSong(sound: Sound, song: { bpm: number; key: Key }): boolean {
  const { info, meta } = sound, tempo = tempoOfSound(meta), key = keyOfSound(meta), drums = meta.category === 'Beats' || meta.category === 'Drums';
  if (!tempo || !fitTo({ seconds: info.seconds, bpm: tempo.bpm, key: null }, song)) return false;
  return Math.abs(nearTempo(tempo.bpm, song.bpm) / song.bpm - 1) <= 0.08 && (drums || !key || related(key, song.key));
}
/** They are played at any tempo, but a style is at home near its own. */
export const starterFits = (l: StarterSound, bpm: number) => !isShot(l) && Math.abs(nearTempo(l.bpm, bpm) / bpm - 1) <= 0.15;
