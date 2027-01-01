// Putting the best parts of several takes together. The takes of a passage stay whole and muted, and what
// is heard are parts of them: ordinary clips that belong to the same group. So playing, exporting and
// freezing need to know nothing of takes, and no part of a take is ever lost.
import { tempoOf, type TempoMap } from '../music/tempo';
import { uid } from '../music/theory';
import type { AssetInfo } from './assets';
import { chooseTake, clipEnd, splitClips, trimEnd, trimStart } from './clips';
import { DAW_LIMITS, newClip, type AudioClip } from './daw';
import type { Project } from './schema';

/** Seconds that two takes fade over each other where one follows the other. Shorter than any clip can be, so a cut never leaves a joint behind as a clip. */
export const JOINT = 0.008;
/** Shortest part that can be chosen, in seconds. */
export const SHORTEST_PART = 0.03;

/** `end` is where it hands over. The clip goes on a little longer when it fades into the next one. */
export interface Part { start: number; end: number; /** The clip it is cut from. */ from: AudioClip; /** Its own id, once it is in the song. */ id: string | null; take: number }
export interface Comp { takes: string; lanes: AudioClip[]; parts: Part[]; /** Length of the fades that are there already, by place. */ joints: Map<number, number> }

export const isPiece = (c: AudioClip) => !!c.takes && !!c.piece;
/** The whole takes of a passage. */
export const lanesOf = (p: Pick<Project, 'clips'>, takes: string | null) => (takes ? p.clips.filter((c) => c.takes === takes && !c.piece) : []);
export const takeNumber = (lanes: readonly AudioClip[], lane: AudioClip) => lane.take ?? lanes.findIndex((c) => c.id === lane.id) + 1;
export const isComped = (p: Pick<Project, 'clips'>, takes: string | null) => !!takes && p.clips.some((c) => c.takes === takes && c.piece);
/** A take that waits behind the one that is heard. */
export const isWaiting = (c: AudioClip) => !!c.takes && c.mute && !c.piece;
/** A loop is no stretch of time that runs along with the others. */
export const canComp = (p: Pick<Project, 'clips'>, takes: string | null) => { const all = p.clips.filter((c) => takes && c.takes === takes); return all.length > 1 && all.every((c) => !c.loopLength); };

const offsetAt = (tempo: TempoMap, c: AudioClip, tick: number) => c.offset + tempo.between(c.start, tick);
const alike = (a: AudioClip, b: AudioClip) => a.asset === b.asset && a.gain === b.gain && a.pitch === b.pitch && a.stretch === b.stretch && a.reverse === b.reverse && a.mono === b.mono && a.mute === b.mute
  && JSON.stringify([a.warp, a.tune, a.character, a.formants, a.dips]) === JSON.stringify([b.warp, b.tune, b.character, b.formants, b.dips]);
/** Two parts that are one sound going on. */
const goesOn = (tempo: TempoMap, a: Part, b: Part) => a.take === b.take && alike(a.from, b.from) && Math.abs(offsetAt(tempo, a.from, b.start) - offsetAt(tempo, b.from, b.start)) < 0.001;
const touch = (a: Part | undefined, b: Part | undefined) => !!a && !!b && b.start - a.end <= 1;

/** Put a part over what is there. */
export function over(tempo: TempoMap, parts: readonly Part[], n: Part): Part[] {
  const long = (a: number, b: number) => tempo.between(a, b) >= SHORTEST_PART;
  return [...parts.flatMap((q) => {
    if (q.end <= n.start || q.start >= n.end) return [q];
    const left = q.start < n.start && long(q.start, n.start), right = q.end > n.end && long(n.end, q.end);
    return [...(left ? [{ ...q, end: n.start }] : []), ...(right ? [{ ...q, start: Math.round(n.end), id: left ? null : q.id }] : [])];
  }), n].sort((a, b) => a.start - b.start);
}

export function readComp(p: Project, takes: string): Comp {
  const tempo = tempoOf(p), all = p.clips.filter((c) => c.takes === takes), lanes = lanesOf(p, takes).map((c, _i, l) => ({ ...c, take: takeNumber(l, c) }));
  const pieces = all.filter((c) => c.piece), heard = (pieces.length ? pieces : lanes.filter((c) => !c.mute)).slice().sort((a, b) => a.start - b.start), joints = new Map<number, number>();
  let parts: Part[] = [];
  for (const c of heard) {
    const last = parts.find((q) => q.start < c.start && q.end > c.start), end = clipEnd(p, c), lap = last ? tempo.between(c.start, last.end) : 0;
    if (last && last.end < end && c.fadeIn > 0 && last.from.fadeOut > 0) joints.set(c.start, lap);
    parts = over(tempo, parts, { start: c.start, end, from: c, id: c.piece ? c.id : null, take: c.take ?? 1 });
  }
  return { takes, lanes, parts, joints };
}

/** The song with this comp in place of what the group was. Clips that did not change stay the same objects, so they play on. */
export function writeComp(p: Project, comp: Comp, members: ReadonlySet<string> = new Set(p.clips.filter((c) => c.takes === comp.takes).map((c) => c.id))): Project {
  const tempo = tempoOf(p), { takes, lanes, joints } = comp, parts = [...comp.parts].sort((a, b) => a.start - b.start);
  const [one] = parts, whole = parts.length === 1 ? lanes.find((c) => c.take === one.take) : undefined;
  // One take from end to end is a take that was chosen, and needs no parts.
  const plain = !parts.length || (whole && Math.abs(one.start - whole.start) <= 1 && Math.abs(one.end - clipEnd(p, whole)) <= 1 && alike({ ...one.from, mute: false }, { ...whole, mute: false }) && !(one.id && one.from.mute));
  const old = new Map(p.clips.map((c) => [c.id, c]));
  const takesNow = lanes.map((c): AudioClip => {
    const { take, piece: _p, ...rest } = c, mute = !(plain && whole?.id === c.id), was = old.get(c.id);
    if (was && was.takes === takes && was.mute === mute && was.take === (plain ? undefined : take)) return was;
    return { ...rest, takes, mute, ...(plain ? {} : { take }) };
  });
  const long = (q: Part) => tempo.between(q.start, q.end);
  /** Seconds of fade between two parts, or none where they do not meet or are one sound. */
  const fade = (a: Part | undefined, b: Part | undefined) => (a && b && touch(a, b) && !goesOn(tempo, a, b) ? Math.min(joints.get(b.start) ?? JOINT, long(a) / 2, long(b) / 2) : 0);
  const pieces = plain ? [] : parts.map((q, i): AudioClip => {
    const before = parts[i - 1], after = parts[i + 1], { from } = q, first = fade(before, q), last = fade(q, after);
    const next: AudioClip = {
      ...from, id: q.id ?? uid() + uid(), takes, take: q.take, piece: true, mute: q.id ? from.mute : false, start: q.start, offset: Math.max(0, offsetAt(tempo, from, q.start)),
      length: tempo.between(q.start, touch(q, after) ? after.start : q.end) + last,
      fadeIn: first || (!touch(before, q) && q.start === from.start ? from.fadeIn : 0), fadeOut: last || (!touch(q, after) && Math.abs(q.end - clipEnd(p, from)) <= 1 ? from.fadeOut : 0),
    };
    const was = q.id ? old.get(q.id) : undefined, close = (k: 'offset' | 'length' | 'fadeIn' | 'fadeOut') => Math.abs(next[k] - was![k]) < 1e-6;
    return was && was === from && was.start === next.start && was.take === next.take && was.takes === takes && close('offset') && close('length') && close('fadeIn') && close('fadeOut') ? was : next;
  });
  const clips = [...p.clips.filter((c) => !members.has(c.id)), ...takesNow, ...pieces];
  if (clips.length > DAW_LIMITS.clips) return p;
  return clips.length === p.clips.length && clips.every((c, i) => c === p.clips[i]) ? p : { ...p, clips };
}

const edit = (p: Project, takes: string | null, fn: (c: Comp, tempo: TempoMap) => Part[] | null): Project => {
  if (!takes || !canComp(p, takes)) return p;
  const comp = readComp(p, takes), parts = fn(comp, tempoOf(p));
  return parts ? writeComp(p, { ...comp, parts }) : p;
};

/** Hear this take from one place to another. Where it has no sound, what was there stays. It takes the place of the part `instead`, and is then not joined to what is around it. */
export function choosePart(p: Project, takeId: string, from: number, to: number, instead: string | null = null): Project {
  const takes = p.clips.find((c) => c.id === takeId && !c.piece)?.takes ?? null;
  return edit(p, takes, ({ lanes, parts }, tempo) => {
    const lane = lanes.find((c) => c.id === takeId)!, stop = clipEnd(p, lane);
    // Next to a joint that is there already, that joint is meant.
    const near = (tick: number) => parts.flatMap((q) => [q.start, q.end]).find((x) => Math.abs(tempo.between(x, tick)) < SHORTEST_PART) ?? tick;
    const start = Math.max(lane.start, Math.round(near(Math.min(from, to)))), end = Math.min(stop, near(Math.max(from, to)));
    if (tempo.between(start, end) < SHORTEST_PART) return null;
    let n: Part = { start, end, from: { ...lane, mute: false }, id: parts.some((q) => q.id === instead && instead && q.start >= start && q.end <= end) ? instead : null, take: lane.take! };
    if (parts.some((q) => q.start <= n.start && q.end >= n.end && !q.from.mute && goesOn(tempo, q, n))) return null;
    const list = over(tempo, parts, n).filter((q) => q !== n);
    if (!instead) {
      const before = list.findIndex((q) => Math.abs(q.end - n.start) <= 1 && goesOn(tempo, q, n));
      if (before >= 0) n = { ...list.splice(before, 1)[0], end: n.end };
      const after = list.findIndex((q) => Math.abs(q.start - n.end) <= 1 && goesOn(tempo, n, q));
      if (after >= 0) { const [q] = list.splice(after, 1); n = n.id ? { ...n, end: q.end } : { ...q, start: n.start }; }
    }
    return [...list, n];
  });
}

/** Hear another take in the place of this clip: the whole passage, or the part of it that the clip is. */
export function swapTake(p: Project, id: string, takeId: string): Project {
  const c = p.clips.find((x) => x.id === id);
  if (!c || !isPiece(c)) return chooseTake(p, takeId);
  const part = readComp(p, c.takes!).parts.find((q) => q.id === id);
  return part ? choosePart(p, takeId, part.start, part.end, id) : p;
}
/** The clip that is heard of a passage at a place, or else the nearest. */
export function heardAt(p: Project, takes: string | null, tick: number): AudioClip | null {
  const all = p.clips.filter((c) => takes && c.takes === takes && (isComped(p, takes) ? c.piece : !c.mute));
  const away = (c: AudioClip) => (tick < c.start ? c.start - tick : Math.max(0, tick - clipEnd(p, c) + 1));
  return all.sort((a, b) => away(a) - away(b) || b.start - a.start)[0] ?? null;
}

/** Cut at a tick. Both sides of a passage with takes can go on choosing among all of them. */
export function splitTakes(p: Project, ids: Iterable<string>, tick: number): { project: Project; ids: string[] } {
  const at = Math.round(tick), mine = p.clips.filter((c) => new Set(ids).has(c.id)), right: string[] = [];
  let project = p;
  const grouped = mine.filter((c) => !isWaiting(c) && canComp(p, c.takes));
  for (const takes of new Set(grouped.map((c) => c.takes!))) {
    const next = edit(project, takes, ({ parts }, tempo) => {
      const q = parts.find((x) => tempo.between(x.start, at) >= SHORTEST_PART && tempo.between(at, x.end) >= SHORTEST_PART && (!x.id || mine.some((c) => c.id === x.id)));
      return q ? parts.flatMap((x) => (x === q ? [{ ...x, end: at }, { ...x, start: at, id: null }] : [x])) : null;
    });
    if (next === project) continue;
    project = next;
    right.push(...project.clips.filter((c) => c.takes === takes && c.piece && c.start === at).map((c) => c.id));
  }
  const rest = splitClips(project, mine.filter((c) => !grouped.includes(c)).map((c) => c.id), tick);
  return { project: rest.project, ids: [...right, ...rest.ids] };
}

/** Drag an edge of a part. The part it meets gives way or follows, as far as its take has sound. */
function moveEdge(p: Project, id: string, side: 'start' | 'end', tick: number): Project {
  return edit(p, p.clips.find((c) => c.id === id)!.takes, (comp, tempo) => {
    const { parts, lanes, joints } = comp, i = parts.findIndex((q) => q.id === id), q = parts[i], other = parts[side === 'start' ? i - 1 : i + 1];
    if (!q) return null;
    const meets = side === 'start' ? touch(other, q) : touch(q, other), [a, b] = side === 'start' ? [meets ? other : undefined, q] : [q, meets ? other : undefined];
    const reach = (x: Part) => { const lane = lanes.find((c) => c.take === x.take); if (!lane) return x;
      // The sound of a part may have been slipped, and its ends with it.
      const by = lane.stretch === x.from.stretch ? offsetAt(tempo, lane, x.start) - offsetAt(tempo, x.from, x.start) : 0, slid = (tick: number) => (Math.abs(by) < 0.001 ? tick : tempo.after(0, Math.max(0, tempo.seconds(tick) + by)));
      return { start: Math.min(slid(lane.start), x.start), end: Math.max(slid(clipEnd(p, lane)), x.end) }; };
    const least = (from: number) => tempo.after(from, SHORTEST_PART), most = (to: number) => tempo.after(0, Math.max(0, tempo.seconds(to) - SHORTEST_PART));
    // Without a neighbour the edge is free, up to the next part or the end of the take.
    const low = Math.max(b ? reach(b).start : 0, a ? least(a.start) : other?.end ?? 0), high = Math.min(a ? reach(a).end : Infinity, b ? most(b.end) : other?.start ?? Infinity);
    if (high < low) return null;
    const to = Math.min(Math.floor(high), Math.max(Math.ceil(low), Math.round(tick))), at = b?.start, fade = at === undefined ? undefined : joints.get(at);
    if (fade !== undefined) joints.set(to, fade);
    // The end of a take need not fall on a whole tick.
    const free = side === 'end' && !b && tick >= high ? high : to;
    return parts.map((x) => (x === a ? { ...x, end: free } : x === b ? { ...x, start: to } : x));
  });
}
export const dragStart = (p: Project, id: string, tick: number): Project => (p.clips.some((c) => c.id === id && isPiece(c) && canComp(p, c.takes)) ? moveEdge(p, id, 'start', tick) : trimStart(p, id, tick));
export const dragEnd = (p: Project, id: string, tick: number, seconds?: number): Project => (p.clips.some((c) => c.id === id && isPiece(c) && canComp(p, c.takes)) ? moveEdge(p, id, 'end', tick) : trimEnd(p, id, tick, seconds));

/** Leave out every take that is not heard. What is heard becomes ordinary recordings; the files stay in My Sounds. */
export function keepHeard(p: Project, takes: string): Project {
  const comped = isComped(p, takes);
  if (!comped && !p.clips.some((c) => c.takes === takes && !c.mute)) return p;
  return { ...p, clips: p.clips.flatMap((c) => {
    if (c.takes !== takes) return [c];
    if (comped ? !c.piece : c.mute) return [];
    const { take: _t, piece: _p, ...rest } = c;
    return [{ ...rest, takes: null }];
  }) };
}
/** Leave out one take. One that is heard stays. */
export function dropTake(p: Project, takeId: string): Project {
  const lane = p.clips.find((c) => c.id === takeId);
  if (!lane?.takes || !isWaiting(lane) || p.clips.some((c) => c.takes === lane.takes && c.piece && c.take === lane.take)) return p;
  return { ...p, clips: p.clips.filter((c) => c.id !== takeId) };
}
/** A new recording of what is heard, made by features/takes/flatten.ts, as one more take. It is chosen, and all the others stay. */
export function addFlat(p: Project, takes: string, made: Pick<AssetInfo, 'id' | 'seconds'>, name: string, gain = 1): Project {
  const lanes = lanesOf(p, takes), start = Math.min(...readComp(p, takes).parts.map((q) => q.start));
  if (!lanes.length || !Number.isFinite(start) || p.clips.length >= DAW_LIMITS.clips) return p;
  const { colour, trackId } = lanes[0], c = newClip({ trackId, name, asset: made.id, start, length: made.seconds, takes, colour, gain });
  return chooseTake({ ...p, clips: [...p.clips, c] }, c.id);
}
