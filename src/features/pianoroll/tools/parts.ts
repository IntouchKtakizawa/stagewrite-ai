// What other tracks play in a section: written notes, and the hits of patterns that lie over it.
import type { Segment } from '../../../audio/arrange';
import { patternNotes } from '../../../audio/patterns';
import { sortNotes, type NoteEvent } from '../../../music/notes';
import { partNotes, type Project } from '../../../state/project';

type Patterned = Pick<Project, 'blocks' | 'patterns' | 'tracks'>;

/** Pattern hits by track, in ticks from the start of one pass of a section. */
export function patternParts(p: Patterned, pass: Segment | undefined): Map<string, NoteEvent[]> {
  const out = new Map<string, NoteEvent[]>();
  if (!pass || !p.blocks.length) return out;
  const near = p.blocks.filter((b) => b.start < pass.start + pass.length && b.start + b.length > pass.start);
  if (near.length) patternNotes({ ...p, blocks: near }).forEach((n, i) => {
    const start = n.tick - pass.start;
    if (start < 0 || start >= pass.length) return;
    const list = out.get(n.channel), note = { id: `pattern-${i}`, pitch: n.pitch, start, dur: n.dur, vel: Math.round(n.vel * 127) };
    if (list) list.push(note); else out.set(n.channel, [note]);
  });
  for (const [id, list] of out) out.set(id, sortNotes(list));
  return out;
}

/** Tracks other than `not` that play something in a section, with what they play. */
export function otherParts(p: Project, sectionIndex: number, pass: Segment | undefined, not: string): { id: string; name: string; colour: number; written: NoteEvent[]; hits: NoteEvent[] }[] {
  const patterns = patternParts(p, pass);
  return p.tracks.flatMap((t, colour) => {
    const written = partNotes(p.sections[sectionIndex], t.id), hits = patterns.get(t.id) ?? [];
    return t.id === not || t.kind === 'audio' || !(written.length + hits.length) ? [] : [{ id: t.id, name: t.name, colour, written, hits }];
  });
}
