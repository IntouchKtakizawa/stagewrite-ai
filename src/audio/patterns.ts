// Drum patterns on the timeline, written out as notes.
import { PPQ, STEP_TICKS } from '../music/timing';
import type { Pattern, Project } from '../state/schema';
import type { RenderedNote } from './arrange';

/** A number from 0 to 1 that is always the same for the same place, so a chance falls the same way in playback and export. */
function chance(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const c of parts.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export const stepTicks = (p: Pick<Pattern, 'grid'>) => p.grid ?? STEP_TICKS;
/** How long one round of a pattern is. */
export const patternTicks = (p: Pick<Pattern, 'grid' | 'steps'>) => p.steps * stepTicks(p);
/** Three of these steps take the time of two, so they have no second step that could come late. */
export const isTriplet = (p: Pick<Pattern, 'grid'>) => (PPQ * 2) / stepTicks(p) % 3 === 0;
/** How late a step comes when the pattern swings by `swing`. */
export const swingOf = (p: Pick<Pattern, 'grid'>, at: number, swing: number) => (at % 2 && !isTriplet(p) ? swing * stepTicks(p) * 0.66 : 0);

export interface Hit { tick: number; dur: number; pitch: number; vel: number; tune?: number; pan?: number }
/**
 * Notes of one round of a pattern, from its own start. A step that is moved forward can come before that,
 * but not before `from`, where the block begins, if its place is after it.
 */
export function stepsOf(p: Pattern, round: number, seed: string, from = 0): Hit[] {
  const out: Hit[] = [], step = stepTicks(p);
  for (const lane of p.lanes) for (const s of lane.steps) {
    if (s.prob < 1 && chance(seed, round, lane.note, s.at) >= s.prob) continue;
    const swing = swingOf(p, s.at, p.swing * (lane.swing ?? 1)), loose = p.humanize * (chance(seed, round, lane.note, s.at, 'time') - 0.5);
    const strikes = s.roll ?? 1, place = Math.max(0, Math.round(s.at * step + swing + loose * step * 0.3)), moved = place + (s.shift ?? 0), start = moved < from && place >= from ? from : moved;
    const level = (s.vel / 127) * (1 + p.humanize * (chance(seed, round, lane.note, s.at, 'level') - 0.5) * 0.5), own = { ...(s.pitch ? { tune: s.pitch } : {}), ...(s.pan ? { pan: s.pan } : {}) };
    for (let k = 0; k < strikes; k++) {
      const rise = !s.ramp || strikes < 2 ? 1 : 0.25 + 0.75 * (s.ramp > 0 ? k : strikes - 1 - k) / (strikes - 1);
      out.push({ tick: start + Math.round((k * step) / strikes), dur: Math.round(step / strikes), pitch: lane.note, vel: Math.min(1, Math.max(0.01, level * rise)), ...own });
    }
  }
  return out;
}

export function patternNotes(p: Pick<Project, 'blocks' | 'patterns' | 'tracks'>): RenderedNote[] {
  const patterns = new Map(p.patterns.map((x) => [x.id, x])), tracks = new Map(p.tracks.map((t) => [t.id, t])), out: RenderedNote[] = [];
  for (const b of p.blocks) {
    const pattern = patterns.get(b.patternId), track = tracks.get(b.trackId);
    if (!pattern || !track || track.kind === 'audio') continue;
    const length = patternTicks(pattern), lead = b.lead ?? 0;
    for (let round = 0; round * length < b.length + lead; round++) for (const { tick, dur, ...s } of stepsOf(pattern, round, b.id, lead - round * length)) {
      const at = round * length + tick - lead;
      if (at >= 0 && at < b.length) out.push({ tick: b.start + at, dur: Math.min(dur, b.length - at), ...s, channel: track.id, instrument: track.instrument });
    }
  }
  return out;
}
