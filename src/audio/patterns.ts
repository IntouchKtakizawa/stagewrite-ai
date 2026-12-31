// Drum patterns on the timeline, written out as notes.
import { STEP_TICKS } from '../music/timing';
import type { Pattern, Project } from '../state/schema';
import type { RenderedNote } from './arrange';

/** A number from 0 to 1 that is always the same for the same place, so a chance falls the same way in playback and export. */
function chance(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const c of parts.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Notes of one round of a pattern, from its own start. */
export function stepsOf(p: Pattern, round: number, seed: string): { tick: number; pitch: number; vel: number }[] {
  const out: { tick: number; pitch: number; vel: number }[] = [];
  for (const lane of p.lanes) for (const s of lane.steps) {
    if (s.prob < 1 && chance(seed, round, lane.note, s.at) >= s.prob) continue;
    const swing = s.at % 2 ? p.swing * STEP_TICKS * 0.66 : 0;
    const loose = p.humanize * (chance(seed, round, lane.note, s.at, 'time') - 0.5);
    out.push({ tick: Math.max(0, Math.round((s.at * STEP_TICKS) + swing + loose * STEP_TICKS * 0.3)), pitch: lane.note, vel: Math.min(1, Math.max(0.01, (s.vel / 127) * (1 + p.humanize * (chance(seed, round, lane.note, s.at, 'level') - 0.5) * 0.5))) });
  }
  return out;
}

export function patternNotes(p: Pick<Project, 'blocks' | 'patterns' | 'tracks'>): RenderedNote[] {
  const patterns = new Map(p.patterns.map((x) => [x.id, x])), tracks = new Map(p.tracks.map((t) => [t.id, t])), out: RenderedNote[] = [];
  for (const b of p.blocks) {
    const pattern = patterns.get(b.patternId), track = tracks.get(b.trackId);
    if (!pattern || !track || track.kind === 'audio') continue;
    const length = pattern.steps * STEP_TICKS;
    for (let round = 0; round * length < b.length; round++) for (const s of stepsOf(pattern, round, b.id)) {
      const at = round * length + s.tick;
      if (at < b.length) out.push({ tick: b.start + at, dur: Math.min(STEP_TICKS, b.length - at), pitch: s.pitch, vel: s.vel, channel: track.id, instrument: track.instrument });
    }
  }
  return out;
}
