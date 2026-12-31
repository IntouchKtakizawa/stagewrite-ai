// The command search: what is found for some words, and in which order.
import type { Command } from './commands';
import { shows, type Level } from './levels';
import { best, fitOf, typed, wordsOf } from './words';

const KEEP = new Set(['help.palette']);
/** They take much away at once, so a bare "delete" does not begin with them. */
const DRASTIC = new Set(['song.delete', 'song.trackdelete']);
/** Every command that answers to all the words. Names come before other words, what the level shows before what it hides, and what cannot be used now comes last. */
export function findCommands(all: readonly Command[], text: string, level: Level = 'advanced'): Command[] {
  const want = typed(text);
  const hits = all.flatMap((c) => {
    if (KEEP.has(c.id)) return [];
    const name = wordsOf(c.label), rest = wordsOf(`${c.menu} ${c.words ?? ''}`);
    let far = (c.enabled === false ? 1000 : 0) + (shows(level, c.level ?? 'simple') ? 0 : 2) + (DRASTIC.has(c.id) && want.length < 2 ? 0.5 : 0);
    // A guide about something comes after the thing itself.
    if (c.label.startsWith('How to: ')) far += 1;
    const fits = want.map((w) => {
      const inName = fitOf(w, name), inRest = inName === 'start' ? null : fitOf(w, rest);
      if (inName === 'start') { far += name[0].startsWith(w) ? 0 : 1; return inName; }
      if (inRest === 'start') { far += 4; return inRest; }
      far += inName ? 2 : 6;
      return inName ?? inRest;
    });
    return [{ c, far, fits }];
  });
  return best(hits).sort((a, b) => a.far - b.far).map((h) => h.c);
}
