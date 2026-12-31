// From a stretch of recorded sound to clips in the song. Pure, so that where a note lands can be tested.
import type { TempoMap } from '../music/tempo';
import { uid } from '../music/theory';
import { clipEnd, splitClips } from './clips';
import { DAW_LIMITS, MIN_CLIP_SECONDS, newClip, type AudioClip } from './daw';
import type { Project } from './project';

/** From `time` of the audio clock on, the song ran from `tick`. */
export interface Leg { time: number; tick: number; tempo: TempoMap }
export interface Recorded {
  trackId: string; name: string; asset: string;
  legs: readonly Leg[];
  /** Audio clock when recording stopped. */
  until: number;
  /** Audio clock at the first recorded sample. */
  from: number;
  seconds: number;
  /** How long after it was due a sound comes back: out to the ears, and in from the microphone. */
  latency: number;
  punch: { start: number; end: number } | null;
}

/** Shorter rounds are the moment between the last loop and the press on Stop. */
const SHORTEST = 0.25;

/**
 * One clip for every round. All of them look into the same file, so nothing that was sung is lost:
 * dragging an edge brings back what was before or after it.
 */
export function clipsFrom(r: Recorded): AudioClip[] {
  const rounds: { leg: Leg; end: number }[] = [];
  r.legs.forEach((leg, i) => {
    const end = Math.min(r.until, r.legs[i + 1]?.time ?? Infinity), last = rounds[rounds.length - 1];
    // A change of tempo carries on from the same place, so it does not start a new round.
    if (last && Math.abs(last.leg.tempo.after(last.leg.tick, leg.time - last.leg.time) - leg.tick) < 2) { last.end = end; return; }
    rounds.push({ leg, end });
  });
  const clips: AudioClip[] = [];
  for (const { leg, end } of rounds) {
    let a = leg.time, b = end;
    if (r.punch) {
      if (r.punch.end <= leg.tick) continue;
      a = Math.max(a, leg.time + leg.tempo.between(leg.tick, Math.max(leg.tick, r.punch.start)));
      b = Math.min(b, leg.time + leg.tempo.between(leg.tick, r.punch.end));
    }
    // Before the first sample there is nothing to hear.
    a = Math.max(a, r.from - r.latency);
    b = Math.min(b, r.from + r.seconds - r.latency);
    if (b - a < (rounds.length > 1 ? SHORTEST : MIN_CLIP_SECONDS)) continue;
    const start = leg.tempo.after(leg.tick, a - leg.time), tick = Math.round(start);
    // The song counts in whole ticks. What rounding moves the clip by is taken from the file instead.
    const slip = tick >= start ? leg.tempo.between(start, tick) : -leg.tempo.between(tick, start);
    const offset = Math.max(0, a + slip + r.latency - r.from);
    clips.push(newClip({ trackId: r.trackId, name: r.name, asset: r.asset, start: tick, offset, length: b - a - slip }));
  }
  // Rounds of one passage are takes of it. After a jump to another place they are separate recordings.
  if (clips.length < 2) return clips;
  const [first] = clips, ends = first.start + legTicks(r, first);
  if (clips.some((c) => c.start >= ends || c.start + legTicks(r, c) <= first.start)) return clips;
  const takes = uid() + uid(), longest = Math.max(...clips.map((c) => c.length));
  // The last round that was sung to the end is the one to hear.
  const chosen = clips.filter((c) => c.length > longest * 0.8).pop()!;
  return clips.map((c, i) => ({ ...c, name: `${r.name} ${i + 1}`, takes, mute: c !== chosen }));
}

const legTicks = (r: Recorded, c: AudioClip) => r.legs[0].tempo.after(c.start, c.length) - c.start;

/** Add new recordings, unless the song has no room for them. What was there on the track before stays as another take, silent under the new one. */
export function addRecording(p: Project, clips: readonly AudioClip[]): Project {
  if (!clips.length) return p;
  const { trackId } = clips[0], start = Math.min(...clips.map((c) => c.start)), end = Math.max(...clips.map((c) => clipEnd(p, c)));
  const under = (x: Project) => x.clips.filter((c) => c.trackId === trackId && c.start < end - 1 && clipEnd(x, c) > start + 1);
  let next = p;
  if (under(p).length) for (const at of [start, end]) next = splitClips(next, under(next).map((c) => c.id), at).project;
  const covered = new Set(under(next).filter((c) => c.start >= start - 2 && clipEnd(next, c) <= end + 2).map((c) => c.id));
  const takes = covered.size ? clips[0].takes ?? uid() + uid() : clips[0].takes;
  if (next.clips.length + clips.length > DAW_LIMITS.clips) return p;
  return { ...next, clips: [...next.clips.map((c) => (covered.has(c.id) ? { ...c, mute: true, takes } : c)), ...clips.map((c) => ({ ...c, takes }))] };
}

/** The recordings to play while recording: what the new one will replace is silent, what leads up to it is heard. */
export function withoutUnder(p: Project, trackId: string, from: number, to: number): AudioClip[] {
  const mine = p.clips.filter((c) => c.trackId === trackId && c.start < to && clipEnd(p, c) > from).map((c) => c.id);
  const once = splitClips(p, mine, from).project;
  const cut = Number.isFinite(to) ? splitClips(once, once.clips.filter((c) => c.trackId === trackId).map((c) => c.id), to).project : once;
  return cut.clips.filter((c) => c.trackId !== trackId || c.start < from - 1 || c.start >= to - 1);
}
