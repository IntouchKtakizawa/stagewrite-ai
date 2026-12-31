// Reading the lyrics text: section headings such as "[Verse 1]", and how many syllables a line has.
import { LIMITS, updateSection, type Project } from '../../state/project';

const HEADING = /^\s*\[([^\]]+)\]\s*$/;
export const headingOf = (line: string): string | null => HEADING.exec(line)?.[1].trim() ?? null;
const bare = (name: string) => name.replace(/[[\]]/g, '');
export const heading = (name: string) => `[${bare(name)}]`;
/** For comparing the name of a section with a heading, which cannot hold brackets. */
export const plain = (s: string) => bare(s).trim().toLowerCase().replace(/\s+/g, ' ');

// Words the spelling rules get wrong and that songs use a lot.
const KNOWN: Record<string, number> = {
  the: 1, every: 2, everything: 3, everyone: 3, everybody: 4, people: 2, little: 2, heaven: 2, fire: 1, hour: 1, our: 1, baby: 2, being: 2, seeing: 2, going: 2, doing: 2, i: 1, idea: 3, real: 1, area: 3,
  poem: 2, quiet: 2, lion: 2, science: 2, diamond: 2, violin: 3, create: 2, ocean: 2, something: 2, sometimes: 2, someone: 2, somewhere: 2, somebody: 3, forever: 3, evening: 2, different: 2, beautiful: 3, we: 1, business: 2, chocolate: 2, radio: 3, piano: 3, trying: 2, crying: 2, flying: 2, dying: 2, lying: 2,
};
/** An estimate from English spelling. */
export function syllablesIn(word: string): number {
  // An accent on a last e means it is sung, as in café.
  const sung = /[éèêë]s?$/i.test(word.normalize('NFC'));
  const w = word.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (KNOWN[w]) return KNOWN[w];
  const stem = (sung ? w.replace(/es?$/, 'a') : w)
    .replace(/([^laeiouy])e(ly|less|ful|ness|ment)$/, '$1$2')
    .replace(/(?:[^laeiouy]es|[^aeiouydt]ed|[^laeiouy]e)$/, (m) => m.slice(0, 1))
    .replace(/([^aeiouy])les$/, '$1el').replace(/^y/, '');
  const groups = stem.match(/[aeiouy]+/g)?.length ?? 0;
  // "es" is spoken after a hiss: roses, wishes, changes.
  const spoken = /(?:[sxzcg]|sh|ch)es$/.test(w) ? 1 : 0;
  return Math.max(1, groups + spoken);
}

/** Syllables in a line, or null where there is nothing to count or the script is not one these rules know. */
export function syllables(line: string): number | null {
  if (headingOf(line) !== null) return null;
  const letters = line.match(/\p{L}/gu);
  if (!letters || letters.some((c) => !/\p{Script=Latin}/u.test(c))) return null;
  return line.split(/[\s\-–—/]+/).reduce((n, w) => n + syllablesIn(w), 0) || null;
}

export interface Block { heading: string | null; lines: string[] }
/**
 * What each line is the heading of, or null. A name in brackets always is one. The bare name of a section is one
 * too, with or without a colon, when it begins a new part of the text.
 */
export function headings(lines: readonly string[], sections: readonly { name: string }[] = []): (string | null)[] {
  const names = new Set(sections.map((s) => plain(s.name)).filter(Boolean));
  return lines.map((line, i) => {
    const h = headingOf(line);
    if (h !== null || lines[i - 1]?.trim()) return h;
    const name = line.trim().replace(/\s*:$/, '');
    return names.has(plain(name)) ? name : null;
  });
}
/** The text cut at its headings. Text before the first heading has none. */
export function blocks(text: string, sections?: readonly { name: string }[]): Block[] {
  const out: Block[] = [{ heading: null, lines: [] }], lines = text.split('\n'), heads = headings(lines, sections);
  for (const [i, line] of lines.entries()) { const h = heads[i]; if (h !== null) out.push({ heading: h, lines: [] }); else out[out.length - 1].lines.push(line); }
  return out.map((b) => ({ ...b, lines: b.lines.slice(0, b.lines.findLastIndex((l) => l.trim()) + 1) })).filter((b) => b.heading !== null || b.lines.length);
}

/** The section a heading names. Two sections may share a name, so the nth heading of a name takes the nth section, and the last one after that. */
export function matchSections<T extends { name: string }>(list: readonly Block[], sections: readonly T[]): (T | null)[] {
  const used = new Map<string, number>();
  return list.map((b) => {
    if (b.heading === null) return null;
    const name = plain(b.heading), same = sections.filter((s) => plain(s.name) === name), n = used.get(name) ?? 0;
    used.set(name, n + 1);
    return same[Math.min(n, same.length - 1)] ?? null;
  });
}

/** A part of the song as it is read: its words, and the section whose chords belong to them. */
export interface Part<T> extends Block { section: T | null; /** False for a section that the text does not mention. */ written: boolean }
/** All words in the order they were written, and the sections without words in between, where they are in the song. */
export function partsOf<T extends { name: string }>(text: string, sections: readonly T[]): Part<T>[] {
  const list = blocks(text, sections), own = matchSections(list, sections);
  // With one section there is no doubt whose words they are.
  if (sections.length === 1 && list.length && !own.some(Boolean)) own[0] = sections[0];
  const said = new Set(own), out: Part<T>[] = [];
  let next = 0;
  const upTo = (end: number) => { for (; next < end; next++) if (!said.has(sections[next])) out.push({ heading: sections[next].name, section: sections[next], lines: [], written: false }); };
  for (const [i, b] of list.entries()) {
    const section = own[i];
    if (section) upTo(sections.indexOf(section));
    out.push({ ...b, section, written: true });
  }
  upTo(sections.length);
  return out;
}

/** Give a section another name, and its heading in the lyrics too, so that its words stay with its chords. */
export function renameSection(p: Project, index: number, wanted: string): Project {
  const name = wanted.slice(0, LIMITS.sectionName), was = p.sections[index];
  if (!was || was.name === name) return p;
  const next = updateSection(p, index, (s) => ({ ...s, name }));
  if (!plain(name)) return next;
  const lines = p.notes.split('\n'), heads = headings(lines, p.sections), at = heads.flatMap((h, i) => (h === null ? [] : [i]));
  const own = matchSections(at.map((i) => ({ heading: heads[i], lines: [] })), p.sections);
  const notes = lines.map((line, i) => (own[at.indexOf(i)] !== was ? line : headingOf(line) === null ? `${bare(name)}${/:\s*$/.test(line) ? ':' : ''}` : heading(name))).join('\n');
  return notes.length > LIMITS.notes ? next : { ...next, notes };
}

/** Put a heading on a line of its own at the caret. */
export function insertHeading(text: string, caret: number, name: string): { text: string; caret: number } {
  const before = text.slice(0, caret), after = text.slice(caret);
  const lead = !before.trim() ? '' : /\n\s*\n$/.test(before) ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const put = `${before.trim() ? before : ''}${lead}${heading(name)}\n`;
  return { text: put + (after && !after.startsWith('\n') ? after : after.slice(1)), caret: put.length };
}

/** Where two versions of a text stop differing in the newer one, so the caret can go there after an undo. */
export function changeEnd(was: string, now: string): number {
  let same = 0;
  while (same < was.length && same < now.length && was[was.length - 1 - same] === now[now.length - 1 - same]) same++;
  return now.length - same;
}
