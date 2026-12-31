import { hitKeyOf } from '../audio/midi';
import { renderArrangement } from '../audio/arrange';
import { KITS, kitPatch } from '../audio/instruments/kits';
import type { NoteEvent } from '../music/notes';
import { uid } from '../music/theory';
import type { BandChannel, ChannelStrip } from './daw';
import { channelPan, setChannelPan } from './mixer';
import { bandName, channelOrder, hasBand, LIMITS, newTrack } from './project';
import type { Project, Track } from './schema';

/**
 * Write what the band plays on one channel into a track of its own, and take that part of the band away.
 * The track keeps the channel's place, level, effects, automation and look. A section that repeats keeps
 * what its first pass plays. Null when there is no such part or no room for a track.
 */
export function writeOut(p: Project, part: BandChannel): { project: Project; id: string } | null {
  if (!hasBand(p, part) || p.tracks.length >= LIMITS.tracks) return null;
  const pb = p.playback, id = uid(), name = bandName(p, part);
  // Swing belongs to the playing: written into the notes, it would be heard twice.
  const played = renderArrangement({ ...p, tracks: [], blocks: [], clips: [], playback: { ...pb, swing: 0 } });
  const notes = new Map<string, NoteEvent[]>();
  for (const seg of played.segments) {
    if (seg.pass > 0) continue;
    const list = played.notes.filter((n) => n.channel === part && n.tick >= seg.start && n.tick < seg.start + seg.length)
      .map((n): NoteEvent => ({ id: uid(), pitch: n.drum ? hitKeyOf(n.drum) : n.pitch, start: Math.round(n.tick - seg.start), dur: Math.max(1, Math.round(Math.min(n.dur, seg.start + seg.length - n.tick))), vel: Math.min(127, Math.max(1, Math.round(n.vel * 127))) }));
    if (list.length) notes.set(seg.sectionId, list);
  }
  const plain = newTrack(part === 'bass' ? 'bass' : part === 'chords' ? pb.instrument : 'piano', name);
  const track: Track = {
    ...plain, id, volume: pb.mix[part], pan: channelPan(p, part) ?? 0, mute: pb.mute[part], solo: pb.solo[part],
    ...(part === 'drums' ? { kind: 'drum' as const, patch: kitPatch(KITS[0]) } : {}),
  };
  const now = (x: string) => (x === part ? id : x), { [part]: _frozen, ...freezes } = p.freezes;
  const strips: Record<string, ChannelStrip> = Object.fromEntries(Object.entries(p.strips).map(([k, s]) => [now(k), s.inserts.some((x) => x.side === part) ? { ...s, inserts: s.inserts.map((x) => (x.side === part ? { ...x, side: id } : x)) } : s]));
  return {
    id,
    project: {
      ...p, strips, freezes, tracks: [...p.tracks, track], band: p.band.filter((c) => c !== part), order: channelOrder(p).map(now),
      looks: Object.fromEntries(Object.entries(p.looks).map(([k, v]) => [now(k), v])),
      automation: p.automation.map((l) => (l.channel === part ? { ...l, channel: id } : l)),
      playback: { ...setChannelPan(p, part, 0).playback, mute: { ...pb.mute, [part]: false }, solo: { ...pb.solo, [part]: false } },
      sections: p.sections.map((s) => (notes.has(s.id) ? { ...s, notes: { ...s.notes, [id]: notes.get(s.id)! } } : s)),
    },
  };
}
