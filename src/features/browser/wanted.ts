// What the command search asks the list of effects and sounds to look for when it leads there.
import { typed, wordsOf } from '../../app/words';
import { findEffects } from '../mixer/catalog';
import { chainsFor } from '../mixer/chains';

let wanted = '';
const listeners = new Set<(words: string) => void>();
/** Look for the words, unless they only named the command that was chosen or nothing answers to them. */
export function wantEffects(words: string, label: string) {
  const name = wordsOf(label), some = !typed(words).every((w) => name.some((x) => x.startsWith(w))) && (findEffects(words, new Set()).length > 0 || chainsFor(words, null).length > 0);
  wanted = some ? words.trim() : '';
  listeners.forEach((l) => l(wanted));
  if (listeners.size) wanted = '';
}
export const wantedEffects = () => wanted;
/** Follow it while the list is open. What it was opened with is used up. */
export function onWanted(fn: (words: string) => void): () => void { wanted = ''; listeners.add(fn); return () => { listeners.delete(fn); }; }
