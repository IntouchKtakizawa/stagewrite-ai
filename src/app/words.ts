// Words as people type them: with or without a hyphen, in British or American spelling, and one letter off.

/** The same for every way to write a word: "Normalise" and "normalize", "Auto-tune" and "autotune", "Colour" and "color". */
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/(\p{L})[-'’](?=\p{L})/gu, '$1').replace(/iz/g, 'is').replace(/olou/g, 'olo');
export const typed = (text: string): string[] => fold(text).split(/[^\p{L}\p{N}#+/]+/u).filter(Boolean);
/** The words of a text. One with a hyphen is there whole and in its parts. */
export const wordsOf = (text: string): string[] => [...new Set([...typed(text), ...typed(text.replace(/-/g, ' '))])];

/** Whether two words differ in one letter: one more, one less, another one, or two that changed places. */
export function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** How a typed word is in a text: at the start of a word, somewhere inside one, one letter off, or not at all. */
export type Fit = 'start' | 'inside' | 'near' | null;
export function fitOf(w: string, words: readonly string[]): Fit {
  if (words.some((x) => x.startsWith(w))) return 'start';
  if (words.some((x) => x.includes(w))) return 'inside';
  return w.length > 3 && words.some((x) => near(w, x)) ? 'near' : null;
}
/** What matches best and nothing worse: a match inside a word only counts when no word begins that way, and a slip only when nothing matches. */
export function best<T extends { fits: readonly Fit[] }>(all: readonly T[], slips = true): T[] {
  const without = (...bad: Fit[]) => all.filter((x) => x.fits.every((f) => f && !bad.includes(f)));
  for (const list of [without('inside', 'near'), without('near'), ...(slips ? [without()] : [])]) if (list.length) return list;
  return [];
}
