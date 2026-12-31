// What happens to recordings, drum blocks, automation, markers and tempo when time itself is moved.
// Chords and notes live inside their section, but these sit at places of the song. Every edit that takes a
// stretch of the song somewhere else describes the new song as pieces of the old one, and comes through here.
import { laneRamps, laneValue } from '../audio/automation';
import { uid } from '../music/theory';
import { tempoOf, type TempoPoint } from '../music/tempo';
import { fitFades, splitClips } from './clips';
import { DAW_LIMITS, MIN_CLIP_SECONDS, type AudioClip, type AutomationLane, type AutoPoint, type Marker, type PatternBlock } from './daw';
import { sectionTicks, type Project } from './schema';
import { isWaiting } from './takes';

/** `length` ticks of a song from `at` on. Without a song it is empty time. */
export interface Piece { from: Project | null; at: number; length: number }

/** Without the noise of going through seconds and back. */
const even = (bpm: number) => Math.round(bpm * 1e6) / 1e6;
const freshId = () => uid() + uid();
/** So short that nobody hears it as a fade, long enough that a cut does not click. */
const EDGE = 0.005;

/** Pieces that already follow each other in the old song are one, so that nothing is cut without need. */
function joined(pieces: readonly Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const p of pieces) {
    const last = out[out.length - 1];
    if (!(p.length > 0)) continue;
    if (last && last.from === p.from && (!p.from || last.at + last.length === p.at)) out[out.length - 1] = { ...last, length: last.length + p.length };
    else out.push({ ...p });
  }
  return out;
}

/** Recordings that begin in a piece, with those that reach into it or out of it cut at its edges. */
function clipsIn(p: Project, from: number, to: number): AudioClip[] {
  let song = p;
  const groups = new Map<string, string>();
  const cut = (tick: number, tidy: (left: AudioClip, right: AudioClip) => [AudioClip, AudioClip]) => {
    for (const c of song.clips) {
      const { project, ids } = splitClips(song, [c.id], tick);
      if (!ids.length) {
        // One that begins so little before the cut that nothing could be left there begins at the cut instead.
        const at = c.start < tick ? tempoOf(p).between(c.start, tick) : 0;
        if (at > 0 && at < MIN_CLIP_SECONDS && c.length - at >= MIN_CLIP_SECONDS) song = { ...song, clips: song.clips.map((x) => (x === c ? fitFades({ ...c, start: Math.round(tick), offset: c.loopLength ? c.offset : c.offset + at, length: c.length - at }) : x)) };
        continue;
      }
      const right = project.clips.find((x) => x.id === ids[0])!, left = project.clips.find((x) => x.id === c.id)!;
      // Takes that were cut at the same place still belong together.
      const takes = c.takes && (groups.get(`${tick} ${c.takes}`) ?? groups.set(`${tick} ${c.takes}`, freshId()).get(`${tick} ${c.takes}`)!);
      const [a, b] = tidy(left, takes ? { ...right, takes } : right);
      song = { ...project, clips: project.clips.map((x) => (x === left ? a : x === right ? b : x)) };
    }
    // Parts of a take that begin later go with the right half of it.
    song = { ...song, clips: song.clips.map((x) => { const takes = x.takes && x.start >= tick ? groups.get(`${tick} ${x.takes}`) : null; return takes ? { ...x, takes } : x; }) };
  };
  if (from > 0) cut(from, (l, r) => [l, { ...r, fadeIn: Math.min(EDGE, r.length / 2) }]);
  if (to < Infinity) cut(to, (l, r) => [{ ...l, fadeOut: Math.max(l.fadeOut, Math.min(EDGE, l.length / 2)) }, r]);
  return song.clips.filter((c) => c.start >= from && c.start < to);
}

function blocksIn(p: Project, from: number, to: number): PatternBlock[] {
  return p.blocks.flatMap((b) => {
    const start = Math.max(from, b.start), end = Math.min(to, b.start + b.length);
    if (end <= start) return [];
    // A block that is cut in front goes on where its pattern was.
    const { lead = 0, ...rest } = b, steps = p.patterns.find((x) => x.id === b.patternId), round = steps ? steps.steps * (steps.grid ?? 120) : 0;
    const into = round ? (lead + start - b.start) % round : 0;
    return start === b.start && end === b.start + b.length ? [b] : [{ ...rest, start, length: end - start, ...(into ? { lead: into } : {}) }];
  });
}

/** The line over a piece, with a point at each end where the old line only passed by. */
export function lineIn(l: Pick<AutomationLane, 'points'>, from: number, to: number): AutoPoint[] {
  const { points } = l, inside = points.filter((x) => x.tick >= from && x.tick < to), at = (tick: number, curve: AutoPoint['curve'] = 'linear'): AutoPoint => ({ id: freshId(), tick, value: laneValue(l, tick), curve });
  const before = points.filter((x) => x.tick < from).at(-1), out = [...inside];
  if (inside[0]?.tick !== from) {
    const next = inside[0] ?? points.find((x) => x.tick >= to), bent = before && next && before.curve !== 'linear' && before.curve !== 'hold';
    // Half a bend is not the same bend, so it is followed closely instead.
    const corners = bent ? laneRamps(l, from, Math.min(next.tick, to)).filter((r) => r.tick < Math.min(next.tick, to)).map((r) => ({ ...at(r.tick), value: r.value })) : [];
    out.unshift(at(from, before?.curve === 'hold' || !before ? 'hold' : 'linear'), ...corners);
  }
  if (to < Infinity) {
    const last = out[out.length - 1], next = points.find((x) => x.tick >= to);
    if (next && last.curve !== 'hold' && last.tick < to - 1) {
      if (last.curve !== 'linear') { const corners = laneRamps(l, last.tick, to - 1).filter((r) => r.tick < to - 1).map((r) => ({ ...at(r.tick), value: r.value })); out[out.length - 1] = { ...last, curve: 'linear' }; out.push(...corners); }
      out.push(at(to - 1, 'hold'));
    } else if (last.curve !== 'hold') out[out.length - 1] = { ...last, curve: 'hold' };
  }
  return out;
}
/** Points that change nothing: the line is flat before and after them. */
const plain = (points: AutoPoint[]) => points.filter((x, i) => !(points[i - 1] && points[i + 1] && points[i - 1].value === x.value && points[i + 1].value === x.value));

/**
 * `p` with its recordings, blocks, lines, markers and tempo taken from the pieces, one after the other.
 * Its sections must already be as they will be. Things that stay whole keep their identity.
 */
export function assemble(p: Project, all: readonly Piece[]): Project {
  const pieces = joined(all), used = new Set<string>();
  const own = <T extends { id: string }>(x: T): T => { if (used.has(x.id)) return { ...x, id: freshId() }; used.add(x.id); return x; };
  const clips: AudioClip[] = [], blocks: PatternBlock[] = [], markers: Marker[] = [], tempo: TempoPoint[] = [], lines = new Map<string, AutoPoint[]>();
  let to = 0, { bpm } = p, now = 0;
  pieces.forEach(({ from, at, length }, n) => {
    const by = to - at, end = at + length, last = n === pieces.length - 1;
    if (from) {
      const map = tempoOf(from), groups = new Map<string, string>(), channels = new Set([...p.band, 'master', ...p.tracks.map((t) => t.id), ...p.buses.map((b) => b.id)]);
      for (const c of clipsIn(from, at, end)) {
        if (!channels.has(c.trackId)) continue;
        // A copy of takes is a group of its own.
        const x = own(c), copied = x !== c && c.takes ? groups.get(c.takes) ?? groups.set(c.takes, freshId()).get(c.takes)! : c.takes;
        clips.push(by || copied !== c.takes ? { ...x, start: c.start + by, takes: copied } : x);
      }
      for (const b of blocksIn(from, at, end)) if (channels.has(b.trackId) && p.patterns.some((x) => x.id === b.patternId)) { const x = own(b); blocks.push(by ? { ...x, start: b.start + by } : x); }
      for (const m of from.markers) if (m.tick >= at && m.tick < end) { const x = own(m); markers.push(by ? { ...x, tick: m.tick + by } : x); }
      for (const l of p.automation) {
        const line = from.automation.find((x) => x.channel === l.channel && x.target === l.target);
        if (!line?.points.length) continue;
        const list = lines.get(l.id) ?? [], whole = n === 0 && last;
        list.push(...(whole ? line.points : lineIn(line, at, last ? Infinity : end)).map((x) => ({ ...own(x), tick: x.tick + by })));
        lines.set(l.id, list);
      }
      const first = even(map.bpmAt(at));
      if (!to) { bpm = first; now = first; } else if (first !== now) { tempo.push({ id: freshId(), tick: to, bpm: first }); }
      for (const t of from.tempo) if (t.tick > at && t.tick < end) { const x = own(t); tempo.push(by ? { ...x, tick: t.tick + by } : x); }
      now = even(map.bpmAt(Math.max(at, end === Infinity ? Number.MAX_SAFE_INTEGER : end - 1)));
      // A tempo that was on its way somewhere goes as far as it had come.
      const ahead = from.tempo.find((t) => t.tick >= end);
      if (ahead?.glide && ahead.tick !== end) tempo.push({ id: freshId(), tick: to + length - 1, bpm: now, glide: true });
    } else if (!to) now = bpm;
    to += length;
  });
  const once = <T extends { tick: number }>(list: T[]) => { const at = new Map(list.map((x) => [x.tick, x])); return [...at.values()].sort((a, b) => a.tick - b.tick); };
  const next: Project = {
    ...p, bpm, clips, blocks, markers: once(markers), tempo: once(tempo),
    automation: p.automation.map((l) => { const points = lines.get(l.id); return points ? { ...l, points: plain(once(points)) } : l; }),
  };
  const over = next.clips.length > DAW_LIMITS.clips || next.blocks.length > DAW_LIMITS.blocks || next.markers.length > DAW_LIMITS.markers || next.tempo.length > DAW_LIMITS.tempo || next.automation.some((l) => l.points.length > DAW_LIMITS.points);
  // Rather nothing than a song that loses its end when it is opened again.
  return over ? p : next;
}

/** Whether a song has anything that sits at a place of its own. */
const placed = (p: Project) => p.clips.length > 0 || p.blocks.length > 0 || p.markers.length > 0 || p.tempo.length > 0 || p.automation.some((l) => l.points.length > 0);

/**
 * `next` is `p` with its sections in another order, some gone, some twice. Everything that lies in a section goes with it.
 * `source` names where a section that `p` does not have comes from, which may be another state of the song.
 */
export function withSections(p: Project, next: Project, source?: { id: string; of: string; song?: Project }): Project {
  if (!placed(p) && !(source?.song && placed(source.song))) return next;
  const spans = (song: Project) => { let at = 0; const m = new Map(song.sections.map((s) => { const x = { at, length: sectionTicks(s, song.timeSig) * s.repeat }; at += x.length; return [s.id, x] as const; })); return { m, end: at }; };
  const old = spans(p), other = source?.song ? spans(source.song) : old;
  const pieces: Piece[] = next.sections.map((s) => {
    const length = sectionTicks(s, next.timeSig) * s.repeat, from = source?.id === s.id ? source.song ?? p : p, was = (source?.id === s.id ? other.m.get(source.of) : old.m.get(s.id));
    return was && was.length === length ? { from, at: was.at, length } : { from: null, at: 0, length };
  });
  // What was played after the last section stays after it.
  return assemble(next, [...pieces, { from: p, at: old.end, length: Infinity }]);
}

/** Takes that waited behind something that is gone do not come out on their own. */
function withoutRests(before: Project, after: Project): Project {
  const heard = (p: Project) => new Set(p.clips.filter((c) => c.takes && !isWaiting(c)).map((c) => c.takes)), then = heard(before), now = heard(after);
  const silent = new Set(before.clips.filter((c) => c.takes && !then.has(c.takes)).map((c) => c.asset)), clips = after.clips.filter((c) => !c.takes || now.has(c.takes) || silent.has(c.asset));
  return clips.length === after.clips.length ? after : { ...after, clips };
}
/** Take the time between two places out of the song, with everything in it, and close the gap. Sections are not touched. */
export function cutTime(p: Project, from: number, to: number): Project {
  if (!(to > from)) return p;
  const next = assemble(p, [{ from: p, at: 0, length: from }, { from: p, at: to, length: Infinity }]);
  return next === p ? p : withoutRests(p, next);
}
/** Make room at a place. */
export const insertTime = (p: Project, at: number, length: number): Project => (length > 0 ? assemble(p, [{ from: p, at: 0, length: at }, { from: null, at: 0, length }, { from: p, at, length: Infinity }]) : p);

/**
 * `next` is `p` with the same sections, some of which have become longer or shorter or play another number of times.
 * Everything after a section moves by the difference. Inside it things keep their distance from the start of their pass,
 * as its notes do; what lay beyond its new end goes to that end. Nothing follows the last section, so there things stay
 * where they are, also beyond its end. Recordings are only moved, never cut.
 */
export function resized(p: Project, next: Project): Project {
  if (!placed(p) || p.sections.length !== next.sections.length || p.sections.some((s, i) => s.id !== next.sections[i].id)) return next;
  const old: { at: number; end: number }[] = [], now: { at: number; end: number }[] = [];
  let was = 0, is = 0;
  p.sections.forEach((s, i) => {
    const n = next.sections[i], a = sectionTicks(s, p.timeSig), b = sectionTicks(n, next.timeSig), stop = i === p.sections.length - 1 ? Infinity : is + b * n.repeat;
    for (let k = 0; k < s.repeat; k++) { old.push({ at: was + a * k, end: was + a * (k + 1) }); now.push({ at: Math.min(stop, is + b * k), end: Math.min(stop, is + b * (k + 1)) }); }
    was += a * s.repeat; is += b * n.repeat;
  });
  if (old.every((x, i) => x.at === now[i].at && x.end === now[i].end)) return next;
  const tail = old.length - 1;
  const within = (t: number, i: number) => { const k = i < 0 ? tail : i, moved = now[k].at + t - old[k].at; return k === tail ? moved : Math.min(now[k].end, moved); };
  const start = (t: number) => within(t, old.findIndex((x) => t < x.end));
  /** An end that is the end of the section stays there. */
  const end = (t: number) => { const i = old.findIndex((x) => t <= x.end); return i >= 0 && old[i].end === t ? now[i].end : within(t, i); };
  // Of two at one place the later one counts, as it did before.
  const settle = <T extends { tick: number }>(list: readonly T[]) => { const at = new Map<number, T>(); for (const x of [...list].sort((a, b) => a.tick - b.tick)) { const tick = start(x.tick); at.set(tick, tick === x.tick ? x : { ...x, tick }); } return [...at.values()].sort((a, b) => a.tick - b.tick); };
  // The takes of a passage and the parts of them stay in line with each other.
  const first = new Map<string, number>();
  for (const c of p.clips) if (c.takes) first.set(c.takes, Math.min(first.get(c.takes) ?? Infinity, c.start));
  const by = (c: AudioClip) => { const from = c.takes ? first.get(c.takes)! : c.start; return start(from) - from; };
  return {
    ...next,
    clips: p.clips.map((c) => { const d = by(c); return d ? { ...c, start: c.start + d } : c; }),
    blocks: p.blocks.flatMap((b) => { const at = start(b.start), length = end(b.start + b.length) - at; return length <= 0 ? [] : at === b.start && length === b.length ? [b] : [{ ...b, start: at, length }]; }),
    markers: settle(p.markers), tempo: settle(p.tempo),
    automation: p.automation.map((l) => (l.points.length ? { ...l, points: settle(l.points) } : l)),
  };
}
