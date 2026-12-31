// From a stretch of recorded sound to clips in the song. Pure, so that where a note lands can be tested.
import { tempoOf, type TempoMap } from '../music/tempo';
import { uid } from '../music/theory';
import { clipEnd, splitClips, withTakes } from './clips';
import { DAW_LIMITS, MIN_CLIP_SECONDS, newClip, type AudioClip } from './daw';
import type { Project } from './project';
import { over, readComp, writeComp, type Comp } from './takes';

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
  return clips.map((c, i) => ({ ...c, name: `${r.name} round ${i + 1}`, takes, mute: c !== chosen }));
}

const legTicks = (r: Recorded, c: AudioClip) => r.legs[0].tempo.after(c.start, c.length) - c.start;

/** A recording that starts within this many seconds of an older one is another go at the same thing. */
const SAME_START = 0.25;
/** When the same thing is sung again, less than this many seconds left over of the older take only means that Stop was pressed a little sooner. */
const LEFT_OVER = 0.5;

/**
 * Add new recordings, unless the song has no room for them. Whatever was under them stays as another take.
 * It is heard where it was recorded, and what was there goes on around it. With `exact`, for one that was
 * punched in, that holds to the last moment; otherwise crumbs of the older take at either end are left out.
 */
export function addRecording(p: Project, clips: readonly AudioClip[], exact = false): Project {
  if (!clips.length) return p;
  const tempo = tempoOf(p), { trackId } = clips[0], start = Math.min(...clips.map((c) => c.start)), end = Math.max(...clips.map((c) => clipEnd(p, c)));
  const under = p.clips.filter((c) => c.trackId === trackId && tempo.between(c.start, end) > MIN_CLIP_SECONDS && tempo.between(start, clipEnd(p, c)) > MIN_CLIP_SECONDS);
  if (p.clips.length + clips.length > DAW_LIMITS.clips) return p;
  if (!under.length) return { ...p, clips: [...p.clips, ...clips] };
  if (withTakes(p, under.map((c) => c.id)).some((id) => p.clips.find((c) => c.id === id)!.loopLength)) return overLoops(p, clips, trackId, start, end);
  // Everything it touches becomes one passage, with every recording in it as a take.
  const takes = under.find((c) => c.takes)?.takes ?? clips[0].takes ?? uid() + uid(), comp: Comp = { takes, lanes: [], parts: [], joints: new Map() };
  for (const c of under) {
    if (c.takes && comp.lanes.some((l) => l.takes === c.takes)) continue;
    const old = c.takes ? readComp(p, c.takes) : { lanes: [c], parts: c.mute ? [] : [{ start: c.start, end: clipEnd(p, c), from: c, id: null, take: 1 }], joints: [] }, now = new Map(old.lanes.map((l, i) => [l.take ?? 1, comp.lanes.length + i + 1]));
    comp.lanes.push(...old.lanes.map((l) => ({ ...l, take: now.get(l.take ?? 1) })));
    for (const q of old.parts) comp.parts = over(tempo, comp.parts, { ...q, take: now.get(q.take) ?? q.take });
    for (const [tick, seconds] of old.joints) comp.joints.set(tick, seconds);
  }
  const fresh = clips.map((c, i) => ({ ...c, take: comp.lanes.length + i + 1 })), chosen = fresh.find((c) => !c.mute) ?? fresh[fresh.length - 1];
  const part = { start: chosen.start, end: clipEnd(p, chosen), from: { ...chosen, mute: false }, id: null, take: chosen.take }, first = Math.min(...comp.parts.map((q) => q.start));
  const passages = new Set(under.map((c) => c.takes ?? c.id));
  const last = Math.max(...comp.parts.map((q) => q.end)), again = !exact && passages.size === 1, crumb = (from: number, to: number, most: number) => again && to > from && tempo.between(from, to) < most;
  const head = crumb(first, part.start, SAME_START), tail = crumb(part.end, last, LEFT_OVER);
  const parts = over(tempo, comp.parts, part).filter((q) => !(head && q.end <= part.start) && !(tail && q.start >= Math.floor(part.end) && q.take !== part.take));
  const members = new Set(withTakes(p, under.map((c) => c.id)));
  return writeComp(p, { ...comp, lanes: [...comp.lanes, ...fresh], parts }, members);
}
/** Under a loop there is no single take to come back to, so it is cut where the new recording is. */
function overLoops(p: Project, clips: readonly AudioClip[], trackId: string, start: number, end: number): Project {
  const under = (x: Project) => x.clips.filter((c) => c.trackId === trackId && c.start < end - 1 && clipEnd(x, c) > start + 1);
  let next = p;
  for (const at of [start, end]) next = splitClips(next, under(next).map((c) => c.id), at).project;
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
