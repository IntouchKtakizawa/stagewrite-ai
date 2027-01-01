// Regions are what lies on the timeline as a piece: recordings and drum blocks. They are chosen, moved, copied
// and taken out together here. Each function takes a song and returns a changed one, or the same one when it cannot.
import { uid } from '../music/theory';
import { tempoOf } from '../music/tempo';
import { patternTicks } from '../audio/patterns';
import { addClips, chooseTake, clipEnd, fitFades, withTakes } from './clips';
import { DAW_LIMITS, type AudioClip, type AutomationLane, type Pattern, type PatternBlock } from './daw';
import { withStyle, type PlayStyle } from './performance';
import { channelOrder } from './project';
import { cutTime } from './ripple';
import { LIMITS, playsPads, type Project, type Track } from './schema';
import { canComp, choosePart, heardAt, isWaiting } from './takes';

type Ids = ReadonlySet<string>;
const freshId = () => uid() + uid();

export interface Region { id: string; trackId: string; start: number; end: number; kind: 'clip' | 'block'; takes: string | null }
/** The recordings that can be seen. Takes that are not heard are kept behind what is. */
function seenClips(p: Pick<Project, 'clips'>): AudioClip[] {
  const heard = new Set(p.clips.filter((c) => c.takes && !isWaiting(c)).map((c) => c.takes));
  return p.clips.filter((c) => !(isWaiting(c) && heard.has(c.takes)));
}
/** Where a part of a take hands over to the next one. It sounds on a little longer, while the two fade over each other. */
const handover = (p: Project, c: AudioClip, seen: readonly AudioClip[], end = clipEnd(p, c)) => (c.takes ? seen.reduce((x, n) => (n.takes === c.takes && n.start > c.start ? Math.min(x, n.start) : x), end) : end);
/** Every region that can be seen. */
export function regionsOf(p: Project): Region[] {
  const seen = seenClips(p);
  return [
    ...seen.map((c): Region => ({ id: c.id, trackId: c.trackId, start: c.start, end: handover(p, c, seen), kind: 'clip', takes: c.takes })),
    ...p.blocks.map((b): Region => ({ id: b.id, trackId: b.trackId, start: b.start, end: b.start + b.length, kind: 'block', takes: null })),
  ];
}
/** Whether a kind of region can lie on a track. */
export const canHold = (t: Pick<Track, 'kind' | 'patch'> | undefined, kind: Region['kind']): boolean => !!t && (kind === 'clip' ? t.kind === 'audio' : playsPads(t));
/** The passages of which everything that can be seen is chosen. */
export function wholePassages(p: Project, ids: Ids): Set<string> {
  const seen = seenClips(p);
  return new Set(seen.flatMap((c) => (c.takes && ids.has(c.id) && seen.every((x) => x.takes !== c.takes || ids.has(x.id)) ? [c.takes] : [])));
}
/** Where the first of some regions begins, with the takes that move along with them. */
export function firstOf(p: Project, ids: Ids): number {
  const all = new Set(withTakes(p, ids));
  return Math.min(...p.clips.filter((c) => all.has(c.id)).map((c) => c.start), ...p.blocks.filter((b) => ids.has(b.id)).map((b) => b.start));
}

/** From the first beginning to the last end of some regions, in whole ticks. */
export function spanOf(p: Project, ids: Ids): { start: number; end: number } | null {
  const mine = regionsOf(p).filter((r) => ids.has(r.id));
  return mine.length ? { start: Math.min(...mine.map((r) => r.start)), end: Math.round(Math.max(...mine.map((r) => r.end))) } : null;
}

/** Ticks of one round of the pattern of a block. */
const roundOf = (patterns: readonly Pattern[], id: string) => { const x = patterns.find((y) => y.id === id); return x ? patternTicks(x) : 0; };
/** Blocks of one track never lie over each other: what is there gives way, and goes on after the new one where it was. */
function under(p: Pick<Project, 'patterns'>, there: readonly PatternBlock[], placed: readonly PatternBlock[]): PatternBlock[] {
  let out = [...there];
  for (const n of placed) {
    const end = n.start + n.length;
    out = out.flatMap((b) => {
      const last = b.start + b.length;
      if (b.trackId !== n.trackId || b.start >= end || last <= n.start) return [b];
      const { lead = 0, ...rest } = b, round = roundOf(p.patterns, b.patternId), into = round ? (lead + end - b.start) % round : 0;
      const head = b.start < n.start ? [{ ...b, length: n.start - b.start }] : [];
      return last > end ? [...head, { ...rest, id: head.length ? freshId() : b.id, start: end, length: last - end, ...(into ? { lead: into } : {}) }] : head;
    });
  }
  return [...out, ...placed];
}
const tooMany = (p: Project) => p.clips.length > DAW_LIMITS.clips || p.blocks.length > DAW_LIMITS.blocks || p.patterns.length > DAW_LIMITS.patterns || p.tracks.length > LIMITS.tracks || p.automation.some((l) => l.points.length > DAW_LIMITS.points);

/** Move regions together by a number of ticks, and to other tracks where `to` names one. They stop at the start of the song. All the takes of a passage come along. */
export function moveRegions(p: Project, only: Ids, by: number, to: ReadonlyMap<string, string> = new Map()): Project {
  const ids = new Set([...only, ...withTakes(p, only)]), clips = p.clips.filter((c) => ids.has(c.id)), blocks = p.blocks.filter((b) => ids.has(b.id));
  if (!clips.length && !blocks.length) return p;
  const d = Math.max(Math.round(by), -firstOf(p, ids));
  if (!d && ![...clips, ...blocks].some((x) => to.has(x.trackId) && to.get(x.trackId) !== x.trackId)) return p;
  const go = <T extends { start: number; trackId: string }>(x: T): T => ({ ...x, start: x.start + d, trackId: to.get(x.trackId) ?? x.trackId });
  const next = { ...p, clips: clips.length ? p.clips.map((c) => (ids.has(c.id) ? go(c) : c)) : p.clips, blocks: blocks.length ? under(p, p.blocks.filter((b) => !ids.has(b.id)), blocks.map(go)) : p.blocks };
  return tooMany(next) ? p : next;
}

/** A copy of what is heard of a passage is a recording of its own. */
const alone = (c: AudioClip): AudioClip => { const { take: _t, piece: _p, ...rest } = c; return { ...rest, takes: null }; };
/** Copies of regions, `by` ticks later or right after the last of them. The copy of a part of a passage comes after all of the passage, so that it does not sound over the other parts. */
export function duplicateRegions(p: Project, ids: Ids, by?: number, to: ReadonlyMap<string, string> = new Map()): { project: Project; ids: string[] } {
  const span = spanOf(p, ids);
  if (!span) return { project: p, ids: [] };
  const seen = regionsOf(p), passages = new Set(seen.flatMap((r) => (r.takes && ids.has(r.id) ? [r.takes] : []))), end = Math.max(span.end, ...seen.filter((r) => r.takes && passages.has(r.takes)).map((r) => r.end));
  const d = Math.max(-span.start, Math.round(by ?? end - span.start));
  const go = <T extends { start: number; trackId: string }>(x: T): T => ({ ...x, id: freshId(), start: x.start + d, trackId: to.get(x.trackId) ?? x.trackId });
  const clips = p.clips.filter((c) => ids.has(c.id)).map((c) => alone(go(c))), blocks = p.blocks.filter((b) => ids.has(b.id)).map(go);
  const next = { ...p, clips: [...p.clips, ...clips], blocks: blocks.length ? under(p, p.blocks, blocks) : p.blocks };
  return tooMany(next) ? { project: p, ids: [] } : { project: next, ids: [...clips, ...blocks].map((x) => x.id) };
}

/** Take regions out. A passage that is chosen from end to end goes with all of its takes, so that none of them is heard in its place. */
export function clearRegions(p: Project, ids: Ids): Project {
  const whole = wholePassages(p, ids), clips = p.clips.filter((c) => !ids.has(c.id) && !(c.takes && whole.has(c.takes))), blocks = p.blocks.filter((b) => !ids.has(b.id));
  return clips.length === p.clips.length && blocks.length === p.blocks.length ? p : { ...p, clips, blocks };
}

// ---------- closing the gap ----------

/** The stretches of time that regions cover, those that touch as one, in order. */
export function covered(p: Project, ids: Ids, trackId?: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  for (const r of regionsOf(p).filter((x) => ids.has(x.id) && (!trackId || x.trackId === trackId)).sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1], end = Math.round(r.end);
    if (last && r.start <= last.end) last.end = Math.max(last.end, end); else out.push({ start: r.start, end });
  }
  return out;
}

/** The part of some stretches that no other region of the track covers. */
function uncovered(p: Project, ids: Ids, trackId: string): { start: number; end: number }[] {
  let out = covered(p, ids, trackId);
  for (const r of regionsOf(p)) {
    if (r.trackId !== trackId || ids.has(r.id)) continue;
    const from = r.start, to = Math.ceil(r.end);
    out = out.flatMap((s) => (to <= s.start || from >= s.end ? [s] : [{ start: s.start, end: from }, { start: to, end: s.end }].filter((x) => x.end > x.start)));
  }
  return out;
}

/** Delete regions, and let what comes after them on the same track move up, with the automation of that track. Others that lie over them stay whole. */
export function closeGap(p: Project, ids: Ids): Project {
  let next = clearRegions(p, ids);
  for (const trackId of new Set(regionsOf(p).filter((r) => ids.has(r.id)).map((r) => r.trackId))) {
    // The track is taken out of the song on its own, so that nothing else moves.
    let own: Project = { ...next, clips: next.clips.filter((c) => c.trackId === trackId), blocks: next.blocks.filter((b) => b.trackId === trackId), automation: next.automation.filter((l) => l.channel === trackId), markers: [] };
    for (const { start, end } of uncovered(p, ids, trackId).reverse()) { const cut = cutTime(own, start, end); if (cut === own) return p; own = cut; }
    const lanes = new Map(own.automation.map((l) => [l.id, l]));
    next = { ...next, clips: [...next.clips.filter((c) => c.trackId !== trackId), ...own.clips], blocks: [...next.blocks.filter((b) => b.trackId !== trackId), ...own.blocks], automation: next.automation.map((l): AutomationLane => lanes.get(l.id) ?? l) };
  }
  return next;
}

// ---------- copying and pasting ----------

/** Regions that were copied, with what they need to be put into another song. */
export interface Board { from: number; length: number; clips: AudioClip[]; blocks: PatternBlock[]; patterns: Pattern[]; /** The tracks they lay on, from the top, and their places in the song. */ tracks: { track: Track; row: number; /** How it is played. */ style?: PlayStyle }[] }

/** A copy is what is heard. With `whole`, for regions that are taken away, a passage keeps its takes. */
export function copyRegions(p: Project, ids: Ids, whole = false): Board | null {
  const span = spanOf(p, ids);
  if (!span) return null;
  const passages = whole ? wholePassages(p, ids) : new Set<string>();
  const clips = p.clips.flatMap((c) => (c.takes && passages.has(c.takes) ? [c] : ids.has(c.id) ? [alone(c)] : [])), blocks = p.blocks.filter((b) => ids.has(b.id)), used = new Set([...clips, ...blocks].map((x) => x.trackId)), order = channelOrder(p);
  return {
    from: span.start, length: span.end - span.start, clips, blocks, patterns: p.patterns.filter((x) => blocks.some((b) => b.patternId === x.id)),
    tracks: p.tracks.filter((t) => used.has(t.id)).map((track) => ({ track, row: order.indexOf(track.id), style: p.performance?.channels[track.id] })).sort((a, b) => a.row - b.row),
  };
}

/**
 * Put copied regions at a tick, as far apart as they were. They go to `trackId` and the tracks below it when that is
 * another track and they can hold the same, or else to the tracks they came from. Where those are gone, new ones are made.
 */
export function pasteRegions(p: Project, board: Board, tick: number, trackId: string | null = null): { project: Project; ids: string[] } {
  const order = channelOrder(p), own = new Map(p.tracks.map((t) => [t.id, t])), by = Math.max(Math.round(tick) - board.from, -Math.min(...[...board.clips, ...board.blocks].map((x) => x.start))), base = trackId === null || board.tracks.some((t) => t.track.id === trackId) ? -1 : order.indexOf(trackId);
  const holds = (id: string, was: string) => (!board.clips.some((c) => c.trackId === was) || canHold(own.get(id), 'clip')) && (!board.blocks.some((b) => b.trackId === was) || canHold(own.get(id), 'block'));
  const rows = board.tracks.map(({ track, row }) => { const id = base < 0 ? undefined : order[base + row - board.tracks[0].row]; return id !== undefined && holds(id, track.id) ? id : null; });
  let performance = p.performance;
  const tracks = [...p.tracks], to = new Map(board.tracks.map(({ track, style }, i): [string, string] => {
    const there = rows.every((r) => r !== null) ? rows[i]! : holds(track.id, track.id) ? track.id : null;
    if (there) return [track.id, there];
    const made = { ...track, id: uid(), mute: false, solo: false };
    tracks.push(made);
    if (performance && style) performance = withStyle(performance, made.id, style);
    return [track.id, made.id];
  }));
  const go = <T extends { start: number; trackId: string }>(x: T): T => ({ ...x, id: freshId(), start: x.start + by, trackId: to.get(x.trackId)! });
  const passages = new Map<string, string>(), clips = board.clips.map((c) => ({ ...go(c), takes: c.takes && (passages.get(c.takes) ?? passages.set(c.takes, freshId()).get(c.takes)!) })), blocks = board.blocks.map(go);
  const patterns = [...p.patterns, ...board.patterns.filter((x) => !p.patterns.some((y) => y.id === x.id))];
  const next = { ...p, ...(performance ? { performance } : {}), tracks: tracks.length === p.tracks.length ? p.tracks : tracks, patterns: patterns.length === p.patterns.length ? p.patterns : patterns, clips: [...p.clips, ...clips], blocks: blocks.length ? under({ patterns }, p.blocks, blocks) : p.blocks };
  return tooMany(next) ? { project: p, ids: [] } : { project: next, ids: [...seenClips({ clips }), ...blocks].map((x) => x.id) };
}

// ---------- joining ----------

/** Whether some recordings lie on one track, with no other part of their passage between them. A passage with a loop in it cannot take in another take for a part. */
export function canJoin(p: Project, parts: readonly AudioClip[]): boolean {
  if (parts.length < 2 || parts.some((c) => c.trackId !== parts[0].trackId)) return false;
  if (parts[0].takes && parts.every((c) => c.takes === parts[0].takes) && !canComp(p, parts[0].takes)) return false;
  const from = Math.min(...parts.map((c) => c.start)), to = Math.max(...parts.map((c) => c.start)), mine = new Set(parts.map((c) => c.id)), passages = new Set(parts.map((c) => c.takes));
  return !seenClips(p).some((c) => c.takes && passages.has(c.takes) && !mine.has(c.id) && c.start > from && c.start < to);
}
/** Put one recording in the place of several. Parts of one passage give one more take of it, which is heard there. */
export function joinRegions(p: Project, parts: readonly AudioClip[], made: AudioClip): { project: Project; id: string } {
  const takes = parts.every((c) => c.takes === parts[0].takes) ? parts[0].takes : null;
  if (!takes) return { project: addClips(clearRegions(p, new Set(parts.map((c) => c.id))), [made]), id: made.id };
  const numbers = p.clips.flatMap((c) => (c.takes === takes && c.take ? [c.take] : [])), next = addClips(p, [{ ...made, takes, mute: true, ...(numbers.length ? { take: Math.max(...numbers) + 1 } : {}) }]);
  if (next === p) return { project: p, id: made.id };
  const heard = choosePart(next, made.id, made.start, clipEnd(p, made)), project = heard === next ? chooseTake(next, made.id) : heard;
  return { project, id: heardAt(project, takes, made.start + 1)?.id ?? made.id };
}

// ---------- crossfades where recordings overlap ----------

/** Shorter than this, two recordings only touch: places are kept in whole ticks. */
const TOUCH = 0.003;
/** Whether a recording goes over into another part of its passage at its beginning, and at its end. Those fades belong to the passage. */
export function jointsOf(p: Project, c: AudioClip): { head: boolean; tail: boolean } {
  const others = c.takes ? p.clips.filter((x) => x.takes === c.takes && x.id !== c.id && !isWaiting(x)) : [], end = others.length ? clipEnd(p, c) : 0;
  return { head: others.some((x) => x.start < c.start && clipEnd(p, x) >= c.start - 1), tail: others.some((x) => x.start > c.start && x.start <= end + 1) };
}
/** Recordings of a track of which one ends while the next has begun, and for how many seconds. Muted ones and takes of each other do not count. */
function overlaps(p: Project): Map<string, { a: string; b: string; seconds: number }> {
  const tempo = tempoOf(p), out = new Map<string, { a: string; b: string; seconds: number }>(), tracks = new Map<string, { c: AudioClip; end: number }[]>();
  for (const c of p.clips) if (!c.mute) tracks.set(c.trackId, [...(tracks.get(c.trackId) ?? []), { c, end: clipEnd(p, c) }]);
  for (const list of tracks.values()) {
    list.sort((x, y) => x.c.start - y.c.start);
    list.forEach((a, i) => {
      for (let j = i + 1; j < list.length && list[j].c.start < a.end; j++) {
        const b = list[j], seconds = tempo.between(b.c.start, a.end);
        if (b.c.start > a.c.start && b.end > a.end && seconds > TOUCH && !(a.c.takes && a.c.takes === b.c.takes) && !jointsOf(p, a.c).tail && !jointsOf(p, b.c).head) out.set(`${a.c.id} ${b.c.id}`, { a: a.c.id, b: b.c.id, seconds });
      }
    });
  }
  return out;
}
/**
 * After an edit: where recordings have come to overlap, one fades out while the other fades in. A fade that an earlier
 * overlap had made goes away with it. Overlaps that the edit did not change are left as they are.
 */
export function crossOverlaps(before: Project, after: Project): Project {
  if (before.clips === after.clips) return after;
  const was = overlaps(before), now = overlaps(after), next = new Map(after.clips.map((c) => [c.id, c]));
  const old = (id: string) => before.clips.find((c) => c.id === id)!, same = (x: number, y: number) => Math.abs(x - y) < 1e-3;
  for (const [key, o] of was) {
    if (now.has(key) && same(now.get(key)!.seconds, o.seconds)) continue;
    const a = next.get(o.a), b = next.get(o.b);
    if (a && same(old(o.a).fadeOut, o.seconds) && a.fadeOut === old(o.a).fadeOut) next.set(a.id, { ...a, fadeOut: 0 });
    if (b && same(old(o.b).fadeIn, o.seconds) && b.fadeIn === old(o.b).fadeIn) next.set(b.id, { ...b, fadeIn: 0 });
  }
  const known = new Set(before.clips.map((c) => c.id));
  for (const [key, o] of now) {
    // Copies that overlap each other sound as what they were copied from.
    if (!known.has(o.a) && !known.has(o.b)) continue;
    if (was.has(key) && same(was.get(key)!.seconds, o.seconds)) continue;
    next.set(o.a, fitFades({ ...next.get(o.a)!, fadeOut: o.seconds })); next.set(o.b, fitFades({ ...next.get(o.b)!, fadeIn: o.seconds }));
  }
  const clips = after.clips.map((c) => next.get(c.id)!);
  return clips.some((c, i) => c !== after.clips[i]) ? { ...after, clips } : after;
}
