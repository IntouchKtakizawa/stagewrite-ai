// Regions are what lies on the timeline as a piece: recordings and drum blocks. They are chosen, moved, copied
// and taken out together here. Each function takes a song and returns a changed one, or the same one when it cannot.
import { uid } from '../music/theory';
import { STEP_TICKS } from '../music/timing';
import { tempoOf } from '../music/tempo';
import { clipEnd, fitFades } from './clips';
import { DAW_LIMITS, type AudioClip, type AutomationLane, type Pattern, type PatternBlock } from './daw';
import { channelOrder } from './project';
import { cutTime } from './ripple';
import { LIMITS, type Project, type Track, type TrackKind } from './schema';

type Ids = ReadonlySet<string>;
const freshId = () => uid() + uid();

export interface Region { id: string; trackId: string; start: number; end: number; kind: 'clip' | 'block' }
/** Every region that can be seen. Takes that were not chosen are kept behind the one that was. */
export function regionsOf(p: Project): Region[] {
  const chosen = new Set(p.clips.filter((c) => c.takes && !c.mute).map((c) => c.takes));
  return [
    ...p.clips.filter((c) => !(c.takes && c.mute && chosen.has(c.takes))).map((c): Region => ({ id: c.id, trackId: c.trackId, start: c.start, end: clipEnd(p, c), kind: 'clip' })),
    ...p.blocks.map((b): Region => ({ id: b.id, trackId: b.trackId, start: b.start, end: b.start + b.length, kind: 'block' })),
  ];
}
/** Which kind of track a region can lie on. */
export const homeOf = (kind: Region['kind']): TrackKind => (kind === 'clip' ? 'audio' : 'drum');

/** From the first beginning to the last end of some regions, in whole ticks. */
export function spanOf(p: Project, ids: Ids): { start: number; end: number } | null {
  const mine = regionsOf(p).filter((r) => ids.has(r.id));
  return mine.length ? { start: Math.min(...mine.map((r) => r.start)), end: Math.round(Math.max(...mine.map((r) => r.end))) } : null;
}

/** Ticks of one round of the pattern of a block. */
const roundOf = (patterns: readonly Pattern[], id: string) => { const x = patterns.find((y) => y.id === id); return x ? x.steps * (x.grid ?? STEP_TICKS) : 0; };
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

/** Move regions together by a number of ticks, and to other tracks where `to` names one. They stop at the start of the song. */
export function moveRegions(p: Project, ids: Ids, by: number, to: ReadonlyMap<string, string> = new Map()): Project {
  const clips = p.clips.filter((c) => ids.has(c.id)), blocks = p.blocks.filter((b) => ids.has(b.id));
  if (!clips.length && !blocks.length) return p;
  const d = Math.max(Math.round(by), -Math.min(...[...clips, ...blocks].map((x) => x.start)));
  if (!d && ![...clips, ...blocks].some((x) => to.has(x.trackId) && to.get(x.trackId) !== x.trackId)) return p;
  const go = <T extends { start: number; trackId: string }>(x: T): T => ({ ...x, start: x.start + d, trackId: to.get(x.trackId) ?? x.trackId });
  const next = { ...p, clips: clips.length ? p.clips.map((c) => (ids.has(c.id) ? go(c) : c)) : p.clips, blocks: blocks.length ? under(p, p.blocks.filter((b) => !ids.has(b.id)), blocks.map(go)) : p.blocks };
  return tooMany(next) ? p : next;
}

/** Copies of regions, `by` ticks later or right after the last of them. */
export function duplicateRegions(p: Project, ids: Ids, by?: number, to: ReadonlyMap<string, string> = new Map()): { project: Project; ids: string[] } {
  const span = spanOf(p, ids);
  if (!span) return { project: p, ids: [] };
  const d = Math.max(-span.start, Math.round(by ?? span.end - span.start));
  const go = <T extends { start: number; trackId: string }>(x: T): T => ({ ...x, id: freshId(), start: x.start + d, trackId: to.get(x.trackId) ?? x.trackId });
  const clips = p.clips.filter((c) => ids.has(c.id)).map((c) => ({ ...go(c), takes: null })), blocks = p.blocks.filter((b) => ids.has(b.id)).map(go);
  const next = { ...p, clips: [...p.clips, ...clips], blocks: blocks.length ? under(p, p.blocks, blocks) : p.blocks };
  return tooMany(next) ? { project: p, ids: [] } : { project: next, ids: [...clips, ...blocks].map((x) => x.id) };
}

export function removeRegions(p: Project, ids: Ids): Project {
  const clips = p.clips.filter((c) => !ids.has(c.id)), blocks = p.blocks.filter((b) => !ids.has(b.id));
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
  let next = removeRegions(p, ids);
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
export interface Board { from: number; length: number; clips: AudioClip[]; blocks: PatternBlock[]; patterns: Pattern[]; /** The tracks they lay on, from the top, and their places in the song. */ tracks: { track: Track; row: number }[] }

export function copyRegions(p: Project, ids: Ids): Board | null {
  const span = spanOf(p, ids);
  if (!span) return null;
  const clips = p.clips.filter((c) => ids.has(c.id)), blocks = p.blocks.filter((b) => ids.has(b.id)), used = new Set([...clips, ...blocks].map((x) => x.trackId)), order = channelOrder(p);
  return {
    from: span.start, length: span.end - span.start, clips, blocks, patterns: p.patterns.filter((x) => blocks.some((b) => b.patternId === x.id)),
    tracks: p.tracks.filter((t) => used.has(t.id)).map((track) => ({ track, row: order.indexOf(track.id) })).sort((a, b) => a.row - b.row),
  };
}

/**
 * Put copied regions at a tick, as far apart as they were. They go to `trackId` and the tracks below it when that is
 * another track and they hold the same kind of thing, or else to the tracks they came from. Where those are gone, new ones are made.
 */
export function pasteRegions(p: Project, board: Board, tick: number, trackId: string | null = null): { project: Project; ids: string[] } {
  const order = channelOrder(p), kinds = new Map(p.tracks.map((t) => [t.id, t.kind])), by = Math.max(0, Math.round(tick)) - board.from, base = trackId === null || board.tracks.some((t) => t.track.id === trackId) ? -1 : order.indexOf(trackId);
  const rows = board.tracks.map(({ track, row }) => { const id = base < 0 ? undefined : order[base + row - board.tracks[0].row]; return id !== undefined && kinds.get(id) === track.kind ? id : null; });
  const tracks = [...p.tracks], to = new Map(board.tracks.map(({ track }, i): [string, string] => {
    const there = rows.every((r) => r !== null) ? rows[i]! : kinds.get(track.id) === track.kind ? track.id : null;
    if (there) return [track.id, there];
    const made = { ...track, id: uid(), mute: false, solo: false };
    tracks.push(made);
    return [track.id, made.id];
  }));
  const go = <T extends { start: number; trackId: string }>(x: T): T => ({ ...x, id: freshId(), start: x.start + by, trackId: to.get(x.trackId)! });
  const clips = board.clips.map((c) => ({ ...go(c), takes: null })), blocks = board.blocks.map(go);
  const patterns = [...p.patterns, ...board.patterns.filter((x) => !p.patterns.some((y) => y.id === x.id))];
  const next = { ...p, tracks: tracks.length === p.tracks.length ? p.tracks : tracks, patterns: patterns.length === p.patterns.length ? p.patterns : patterns, clips: [...p.clips, ...clips], blocks: blocks.length ? under({ patterns }, p.blocks, blocks) : p.blocks };
  return tooMany(next) ? { project: p, ids: [] } : { project: next, ids: [...clips, ...blocks].map((x) => x.id) };
}

// ---------- crossfades where recordings overlap ----------

/** Shorter than this, two recordings only touch: places are kept in whole ticks. */
const TOUCH = 0.003;
/** Recordings of a track of which one ends while the next has begun, and for how many seconds. Muted ones and takes of each other do not count. */
function overlaps(p: Project): Map<string, { a: string; b: string; seconds: number }> {
  const tempo = tempoOf(p), out = new Map<string, { a: string; b: string; seconds: number }>(), tracks = new Map<string, { c: AudioClip; end: number }[]>();
  for (const c of p.clips) if (!c.mute) tracks.set(c.trackId, [...(tracks.get(c.trackId) ?? []), { c, end: clipEnd(p, c) }]);
  for (const list of tracks.values()) {
    list.sort((x, y) => x.c.start - y.c.start);
    list.forEach((a, i) => {
      for (let j = i + 1; j < list.length && list[j].c.start < a.end; j++) {
        const b = list[j], seconds = tempo.between(b.c.start, a.end);
        if (b.c.start > a.c.start && b.end > a.end && seconds > TOUCH && !(a.c.takes && a.c.takes === b.c.takes)) out.set(`${a.c.id} ${b.c.id}`, { a: a.c.id, b: b.c.id, seconds });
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
