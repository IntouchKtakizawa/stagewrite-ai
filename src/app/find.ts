// The command search: what is found for some words, and in which order.
import type { Command } from './commands';

const KEEP = new Set(['help.palette']);
/** Every command that answers to all the words. Names come before other words, and what cannot be used now comes last. */
export function findCommands(all: readonly Command[], text: string): Command[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = all.flatMap((c) => {
    if (KEEP.has(c.id)) return [];
    const name = c.label.toLowerCase(), rest = `${c.menu} ${c.words ?? ''}`.toLowerCase();
    let far = 0;
    for (const w of words) {
      if (name.startsWith(w)) continue;
      if (name.split(/[^\p{L}\p{N}]+/u).some((x) => x.startsWith(w))) far += 1;
      else if (name.includes(w)) far += 2;
      else if (rest.includes(w)) far += 4;
      else return [];
    }
    return [{ c, far: far + (c.enabled === false ? 1000 : 0) }];
  });
  return hits.sort((a, b) => a.far - b.far).map((h) => h.c);
}
