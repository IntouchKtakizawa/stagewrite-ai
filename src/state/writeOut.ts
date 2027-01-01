import { hitKeyOf } from '../audio/midi';
import { renderArrangement, type Arrangement } from '../audio/arrange';
import { KITS, kitPatch } from '../audio/instruments/kits';
import { patchOf } from '../audio/library/assign';
import type { NoteEvent } from '../music/notes';
import { uid } from '../music/theory';
import { barTicks, STEP_TICKS } from '../music/timing';
import { DAW_LIMITS, type BandChannel, type ChannelStrip, type Pattern, type PatternBlock } from './daw';
import { channelPan, setChannelPan } from './mixer';
import { addPattern, freeName } from './patterns';
import { OLD_SOUND, withStyle } from './performance';
import { bandName, channelOrder, hasBand, LIMITS, newTrack, withoutBand } from './project';
import { sectionSig, type Project, type Track } from './schema';

/**
 * The beat of the band as patterns that go round on a track: one for each different bar, so that the crash at
 * the start of a section and the fill at its end stay. `main` is the bar that is played most. Null when a song
 * cannot hold that many.
 */
function writeBeat(p: Project, trackId: string, played: Arrangement): { project: Project; main: string } | null {
  const known = new Map<string, { pattern: Pattern; bars: number }>(), blocks: PatternBlock[] = [];
  for (const seg of played.segments) {
    const bar = barTicks(sectionSig(p, p.sections[seg.sectionIndex])), hits = played.notes.filter((n) => n.channel === 'drums' && n.tick >= seg.start && n.tick < seg.start + seg.length);
    let joins = false;
    for (let at = 0; at < seg.length; at += bar) {
      const length = Math.min(bar, seg.length - at), lanes = new Map<number, { at: number; vel: number; prob: number }[]>(), inBar = hits.filter((n) => n.tick >= seg.start + at && n.tick < seg.start + at + length);
      for (const n of inBar) { const note = hitKeyOf(n.drum!); lanes.set(note, [...(lanes.get(note) ?? []), { at: Math.round((n.tick - seg.start - at) / STEP_TICKS), vel: Math.min(127, Math.max(1, Math.round(n.vel * 127))), prob: 1 }]); }
      if (!lanes.size) { joins = false; continue; }
      const beat = [...lanes].map(([note, steps]) => ({ note, steps })).sort((a, b) => a.note - b.note), steps = Math.ceil(length / STEP_TICKS), key = JSON.stringify([steps, beat]);
      let one = known.get(key);
      if (!one) known.set(key, one = { pattern: { id: uid() + uid(), name: inBar.some((n) => n.drum === 'crash') ? 'Beat with crash' : at && at + bar >= seg.length ? 'Fill' : 'Beat', steps, swing: p.playback.swing, humanize: 0, lanes: beat }, bars: 0 });
      one.bars++;
      const last = blocks[blocks.length - 1];
      if (joins && last.patternId === one.pattern.id) last.length += length;
      else blocks.push({ id: uid() + uid(), trackId, patternId: one.pattern.id, start: seg.start + at, length });
      joins = true;
    }
  }
  const all = [...known.values()].sort((a, b) => b.bars - a.bars).map((x) => x.pattern);
  if (!all.length || p.patterns.length + all.length > DAW_LIMITS.patterns || p.blocks.length + blocks.length > DAW_LIMITS.blocks) return null;
  const project = all.reduce((q, x) => addPattern(q, { ...x, name: freeName(q, x.name) }), p);
  return { main: all[0].id, project: { ...project, blocks: [...project.blocks, ...blocks] } };
}

/**
 * Write what the band plays on one channel into a track of its own, and take that part of the band away.
 * The track keeps the channel's place, level, effects, automation and look. A section that repeats keeps
 * what its first pass plays. Drums become patterns, and `pattern` is the main one. Null when there is no such part or no room for a track.
 */
export function writeOut(p: Project, part: BandChannel): { project: Project; id: string; pattern?: string } | null {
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
  // It goes on being played as it was. Recordings are the sound of a track, and a kit of pads has its own.
  const perf = p.performance, { set, ...style } = perf?.channels[part] ?? {}, heard = part !== 'drums' && set && set !== OLD_SOUND ? patchOf(set) : null;
  const performance = perf && withStyle(withStyle(perf, part, { preset: undefined, params: undefined, set: undefined }), id, { ...style, ...(set === OLD_SOUND && part !== 'drums' ? { set } : {}) });
  const strips: Record<string, ChannelStrip> = Object.fromEntries(Object.entries(p.strips).map(([k, s]) => [now(k), s.inserts.some((x) => x.side === part) ? { ...s, inserts: s.inserts.map((x) => (x.side === part ? { ...x, side: id } : x)) } : s]));
  const beat = part === 'drums' ? writeBeat(p, id, played) : null, from = beat?.project ?? p;
  const done: Project = {
    ...from, ...(performance ? { performance } : {}), strips, freezes, tracks: [...p.tracks, heard ? { ...track, patch: heard } : track], ...withoutBand(p, part), order: channelOrder(p).map(now),
    looks: Object.fromEntries(Object.entries(p.looks).map(([k, v]) => [now(k), v])),
    automation: p.automation.map((l) => (l.channel === part ? { ...l, channel: id } : l)),
    playback: { ...setChannelPan(p, part, 0).playback, mute: { ...pb.mute, [part]: false }, solo: { ...pb.solo, [part]: false } },
    sections: beat ? p.sections : p.sections.map((s) => (notes.has(s.id) ? { ...s, notes: { ...s.notes, [id]: notes.get(s.id)! } } : s)),
  };
  return { id, project: done, ...(beat ? { pattern: beat.main } : {}) };
}
