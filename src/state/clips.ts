// Editing recordings on the timeline. Each function takes a song and returns a changed one; the files
// themselves are never touched, so everything here can be undone.
import { tempoOf } from '../music/tempo';
import { uid } from '../music/theory';
import type { AssetInfo } from './assets';
import { DAW_LIMITS, MIN_CLIP_SECONDS, newClip, type AudioClip } from './daw';
import { newTrack } from './project';
import { LIMITS, type Project, type Track } from './schema';

type Ids = ReadonlySet<string> | readonly string[];
const has = (ids: Ids, id: string) => (Array.isArray(ids) ? ids.includes(id) : (ids as ReadonlySet<string>).has(id));
const mapClips = (p: Project, ids: Ids, fn: (c: AudioClip) => AudioClip): Project => {
  const clips = p.clips.map((c) => (has(ids, c.id) ? fn(c) : c));
  return clips.some((c, i) => c !== p.clips[i]) ? { ...p, clips } : p;
};
const freshId = () => uid() + uid();

export const clipEnd = (p: Pick<Project, 'bpm' | 'tempo'>, c: Pick<AudioClip, 'start' | 'length'>) => tempoOf(p).after(c.start, c.length);
/** Fades can never be longer than what is left of a clip. */
export const fitFades = (c: AudioClip): AudioClip => {
  const fadeIn = Math.min(c.fadeIn, c.length), fadeOut = Math.min(c.fadeOut, c.length - fadeIn);
  return fadeIn === c.fadeIn && fadeOut === c.fadeOut ? c : { ...c, fadeIn, fadeOut };
};

export const updateClips = (p: Project, ids: Ids, patch: Partial<Omit<AudioClip, 'id'>>): Project => mapClips(p, ids, (c) => fitFades({ ...c, ...patch }));
export const addClips = (p: Project, clips: readonly AudioClip[]): Project => (p.clips.length + clips.length > DAW_LIMITS.clips ? p : { ...p, clips: [...p.clips, ...clips] });
/** When what is heard of a passage goes, its latest other take is heard instead of silence. */
export const removeClips = (p: Project, ids: Ids): Project => {
  const clips = p.clips.filter((c) => !has(ids, c.id)), gone = new Set(p.clips.flatMap((c) => (c.takes && !c.mute && has(ids, c.id) ? [c.takes] : [])));
  if (clips.length === p.clips.length) return p;
  return [...gone].reduce((x, takes) => { const left = x.clips.filter((c) => c.takes === takes); return left.some((c) => c.piece || !c.mute) || !left.length ? x : chooseTake(x, left[left.length - 1].id); }, { ...p, clips });
};
/** These clips, with the takes that wait behind them and the parts beside them. */
export const withTakes = (p: Pick<Project, 'clips'>, ids: Ids): string[] => {
  const groups = new Set(p.clips.flatMap((c) => (c.takes && has(ids, c.id) ? [c.takes] : [])));
  return p.clips.filter((c) => has(ids, c.id) || (c.takes && groups.has(c.takes))).map((c) => c.id);
};

/** Move by a number of ticks, together, and not past the start of the song. The other takes of a passage come along. */
export function moveClips(p: Project, only: Ids, by: number, trackId?: string): Project {
  const ids = withTakes(p, only);
  const mine = p.clips.filter((c) => has(ids, c.id));
  const d = Math.max(Math.round(by), -Math.min(...mine.map((c) => c.start)));
  return mapClips(p, ids, (c) => (d || (trackId && trackId !== c.trackId) ? { ...c, start: c.start + d, trackId: trackId ?? c.trackId } : c));
}

export function duplicateClips(p: Project, ids: Ids, by?: number): { project: Project; ids: string[] } {
  const mine = p.clips.filter((c) => has(ids, c.id));
  if (!mine.length) return { project: p, ids: [] };
  const from = Math.min(...mine.map((c) => c.start)), step = by ?? Math.round(Math.max(...mine.map((c) => clipEnd(p, c))) - from);
  const copies = mine.map((c) => ({ ...c, id: freshId(), start: c.start + step, takes: null }));
  const project = addClips(p, copies);
  return { project, ids: project === p ? [] : copies.map((c) => c.id) };
}

/** Cut at a tick. Clips that do not sound there stay whole. */
export function splitClips(p: Project, ids: Ids, tick: number): { project: Project; ids: string[] } {
  const tempo = tempoOf(p), right: string[] = [];
  const clips = p.clips.flatMap((c) => {
    if (!has(ids, c.id)) return [c];
    const at = tempo.between(c.start, tick);
    if (at < MIN_CLIP_SECONDS || at > c.length - MIN_CLIP_SECONDS) return [c];
    const id = freshId(); right.push(id);
    // Inside a loop, the right half has to start its round where the left one stopped.
    const offset = c.offset + (c.loopLength ? at % c.loopLength : at);
    const rest = c.loopLength && at % c.loopLength > 0.001 ? unroll(p, { ...c, id, start: Math.round(tick), length: c.length - at, fadeIn: 0, takes: null }, at % c.loopLength) : [fitFades({ ...c, id, start: Math.round(tick), offset, length: c.length - at, fadeIn: 0, takes: null })];
    return [fitFades({ ...c, length: at, fadeOut: 0 }), ...rest];
  });
  return right.length ? { project: { ...p, clips }, ids: right } : { project: p, ids: [] };
}
/** A loop that starts in the middle of a round: what is left of that round, then the loop as before. */
function unroll(p: Project, c: AudioClip, into: number): AudioClip[] {
  const first = Math.min(c.length, c.loopLength - into);
  const head = fitFades({ ...c, offset: c.offset + into, length: first, loopLength: 0, fadeOut: 0 });
  if (c.length - first < MIN_CLIP_SECONDS) return [head];
  return [head, fitFades({ ...c, id: freshId(), start: Math.round(tempoOf(p).after(c.start, first)), length: c.length - first })];
}

/** Move the front edge to a tick, uncovering or hiding what is before it. The sound itself stays in place. */
export function trimStart(p: Project, id: string, tick: number): Project {
  const tempo = tempoOf(p);
  return mapClips(p, [id], (c) => {
    // Not past the beginning of the file, the beginning of the song or the end of the clip.
    let d = tempo.between(c.start, Math.max(0, tick));
    d = Math.min(c.length - MIN_CLIP_SECONDS, c.loopLength ? Math.max(0, d) : Math.max(-c.offset, d));
    if (Math.abs(d) < 1e-6) return c;
    // Clips begin on whole ticks. The sound is cut exactly there, or it would creep a little with every trim.
    const start = Math.max(0, Math.round(tempo.after(c.start, d)) || 0), whole = tempo.between(c.start, start === c.start ? Math.max(0, start + Math.sign(d)) : start);
    const fits = whole !== 0 && (c.loopLength ? whole > 0 : whole >= -c.offset) && whole <= c.length - MIN_CLIP_SECONDS;
    if (fits) d = whole;
    return fitFades({ ...c, start: fits ? Math.round(tempo.after(c.start, d)) : start, offset: c.offset + d, length: c.length - d });
  });
}
/** Move the back edge to a tick. `seconds` is how long the sound is after stretching; only a loop can go on past it. */
export function trimEnd(p: Project, id: string, tick: number, seconds = Infinity): Project {
  return mapClips(p, [id], (c) => {
    const want = tempoOf(p).between(c.start, tick);
    return fitFades({ ...c, length: Math.max(MIN_CLIP_SECONDS, c.loopLength ? want : Math.min(want, Math.max(MIN_CLIP_SECONDS, seconds - c.offset))) });
  });
}

/** Change speed. What is heard stays the same part of the sound, so offset, length and fades scale along. */
export const stretchClips = (p: Project, ids: Ids, stretch: number): Project => mapClips(p, ids, (c) => {
  const k = stretch / c.stretch;
  return k === 1 ? c : { ...c, stretch, offset: c.offset * k, length: Math.max(MIN_CLIP_SECONDS, c.length * k), loopLength: c.loopLength * k, fadeIn: c.fadeIn * k, fadeOut: c.fadeOut * k };
});
/** Timing markers of a sound that is played the other way round. `long` is how long it is with them, at its own speed. */
const turned = (warp: AudioClip['warp'], long: number): AudioClip['warp'] => {
  const last = warp.at(-1);
  if (!last) return warp;
  const file = last.src + long - last.dst;
  // The beginning becomes the end, which has to be held as well.
  return [...warp.map((w) => ({ src: file - w.src, dst: long - w.dst })).filter((w) => w.src > 1e-6 && w.dst > 1e-6).reverse(), { src: file, dst: long }];
};
/** Play backwards. The same part of the file is heard; `seconds` is how long the sound is after stretching. */
export const reverseClip = (p: Project, id: string, seconds: number): Project => mapClips(p, [id], (c) => ({
  ...c, reverse: !c.reverse, warp: turned(c.warp, seconds / c.stretch), offset: Math.max(0, seconds - c.offset - (c.loopLength || c.length)), fadeIn: c.fadeOut, fadeOut: c.fadeIn }));

/** Fade clips on the same track over each other where they overlap. */
export function crossfade(p: Project, ids: Ids): Project {
  const tempo = tempoOf(p), mine = p.clips.filter((c) => has(ids, c.id)).sort((a, b) => a.start - b.start), next = new Map(mine.map((c) => [c.id, c]));
  for (let i = 1; i < mine.length; i++) {
    const a = next.get(mine[i - 1].id)!, b = next.get(mine[i].id)!, over = tempo.between(b.start, clipEnd(p, a));
    if (a.trackId !== b.trackId || over <= 0) continue;
    const seconds = Math.min(over, a.length, b.length);
    next.set(a.id, fitFades({ ...a, fadeOut: seconds })); next.set(b.id, fitFades({ ...b, fadeIn: seconds }));
  }
  return mapClips(p, ids, (c) => next.get(c.id) ?? c);
}

/** Choose one take of a passage, all of it. The others stay, muted. */
export function chooseTake(p: Project, id: string): Project {
  const chosen = p.clips.find((c) => c.id === id);
  if (!chosen?.takes) return p;
  return { ...p, clips: p.clips.filter((c) => c.takes !== chosen.takes || !c.piece).map((c) => {
    if (c.takes !== chosen.takes || (c.mute === (c.id !== id) && c.take === undefined)) return c;
    const { take: _t, ...rest } = c;
    return { ...rest, mute: c.id !== id };
  }) };
}

/** Name without its ending, for tracks and clips made from a file. */
export const plainName = (file: string) => file.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, LIMITS.trackName) || 'Audio';
export const newAudioTrack = (name: string): Track => ({ ...newTrack('piano', name), kind: 'audio', volume: 1 });

/** Put files on the timeline: on `trackId` one after the other, or on a new track each. */
export function placeAssets(p: Project, assets: readonly AssetInfo[], tick: number, trackId: string | null): { project: Project; ids: string[]; trackIds: string[] } {
  let project = p, at = Math.max(0, Math.round(tick));
  const ids: string[] = [], trackIds: string[] = [];
  for (const a of assets) {
    let to = trackId;
    if (!to) {
      if (project.tracks.length >= LIMITS.tracks) break;
      const t = newAudioTrack(plainName(a.name));
      project = { ...project, tracks: [...project.tracks, t] };
      to = t.id;
    }
    const c = newClip({ trackId: to, name: plainName(a.name), asset: a.id, start: at, length: a.seconds }), next = addClips(project, [c]);
    if (next === project) break;
    project = next; ids.push(c.id); trackIds.push(to);
    if (trackId) at = Math.ceil(clipEnd(project, c));
  }
  return { project, ids, trackIds };
}
