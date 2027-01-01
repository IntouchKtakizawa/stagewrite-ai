import { arpeggiate } from '../../../audio/arpeggio';
import { MIN_NOTE_TICKS } from '../../../music/notes';
import { uid } from '../../../music/theory';
import { LIMITS, sectionTicks, type Project } from '../../../state/project';
import type { Arp, ArpOrder, Track } from '../../../state/schema';

export const ORDERS: { value: ArpOrder; label: string }[] = [{ value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }, { value: 'updown', label: 'Up and down' }, { value: 'played', label: 'As written' }, { value: 'random', label: 'Random' }];
export const FIRST_ARP: Arp = { order: 'up', rate: 240, octaves: 1, gate: 0.8 };

/** Set the arpeggiator of a track, or null to take it off. */
export const setArp = (p: Project, trackId: string, arp: Arp | null): Project =>
  ({ ...p, tracks: p.tracks.map((t): Track => { if (t.id !== trackId) return t; const { arp: _was, ...rest } = t; return arp ? { ...rest, arp } : rest; }) });

/** Write what the arpeggiator plays into the notes of every section, and take it off. Null when a section would hold too many notes. */
export function writeArp(p: Project, trackId: string): Project | null {
  const arp = p.tracks.find((t) => t.id === trackId)?.arp;
  if (!arp) return p;
  const sections = p.sections.map((s) => (s.notes[trackId]?.length ? { ...s, notes: { ...s.notes, [trackId]: arpeggiate(s.notes[trackId], arp, sectionTicks(s, p.timeSig)).map((n) => ({ ...n, id: uid(), dur: Math.max(MIN_NOTE_TICKS, n.dur) })) } } : s));
  return sections.some((s) => (s.notes[trackId]?.length ?? 0) > LIMITS.notesPerPart) ? null : setArp({ ...p, sections }, trackId, null);
}
