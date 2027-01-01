// Many channels at once, and the folders they can be kept in. A folder only says what is shown together.
// With a bus of its own, its tracks also go through one level and one set of effects. As in the rest of
// the state, every function gives back the same song when there was nothing to do.
import { uid } from '../music/theory';
import { DAW_LIMITS, type Bus, type ChannelStrip, type TrackStack } from './daw';
import { busOf, groupChannels, removeBus, restoreBus, setOutput, stripOf, updateBus } from './mixer';
import { channelOrder, channelVolume, duplicateTrack, isBand, removeChannels, restoreChannels, setChannelOrder, setChannelVolume, setLook, toggleChannel, type Project } from './project';

export const stackOf = (p: Pick<Project, 'looks' | 'stacks'>, id: string): TrackStack | undefined => { const s = p.looks[id]?.stack; return s ? p.stacks.find((x) => x.id === s) : undefined; };
export const stackBus = (p: Pick<Project, 'buses'>, s: TrackStack): Bus | undefined => (s.bus ? busOf(p, s.bus) : undefined);

/** Channels from top to bottom as they are shown: those of a folder stand together, where the first of them is. */
export function units(p: Project): { stack: TrackStack | null; ids: string[] }[] {
  const out: { stack: TrackStack | null; ids: string[] }[] = [], byStack = new Map<string, string[]>();
  for (const id of channelOrder(p)) {
    const stack = stackOf(p, id), there = stack && byStack.get(stack.id);
    if (there) { there.push(id); continue; }
    const ids = [id];
    if (stack) byStack.set(stack.id, ids);
    out.push({ stack: stack ?? null, ids });
  }
  return out;
}
export const shownOrder = (p: Project): string[] => units(p).flatMap((u) => u.ids);
export const membersOf = (p: Project, stackId: string): string[] => channelOrder(p).filter((id) => stackOf(p, id)?.id === stackId);

/** A folder is there for as long as it holds something. Its bus stays in the mixer. */
function withoutEmpty(p: Project): Project {
  const used = new Set(channelOrder(p).map((id) => p.looks[id]?.stack));
  return p.stacks.every((s) => used.has(s.id)) ? p : { ...p, stacks: p.stacks.filter((s) => used.has(s.id)) };
}

/** Put one channel in a folder, or in none. What went through the bus of the old one goes where that bus goes. */
function setStack(p: Project, id: string, stackId: string | null): Project {
  const was = stackOf(p, id), to = stackId ? p.stacks.find((s) => s.id === stackId) : undefined;
  if (was?.id === to?.id) return p;
  let next = setLook(p, id, { stack: to?.id });
  const from = was && stackBus(p, was), into = to && stackBus(p, to);
  if (from && stripOf(next, id).output === from.id) next = setOutput(next, id, stripOf(next, from.id).output);
  return into ? setOutput(next, id, into.id) : next;
}

/**
 * Put channels together at a place: before another channel, or with null at the end of the folder or the
 * song. `stackId` is the folder they go into, null for none, and left out they stay in their own.
 */
export function placeChannels(p: Project, ids: Iterable<string>, stackId: string | null | undefined, before: string | null): Project {
  const wanted = new Set(ids), order = shownOrder(p), mine = order.filter((id) => wanted.has(id));
  if (!mine.length) return p;
  const rest = order.filter((id) => !wanted.has(id));
  // The neighbour may be one of those that move.
  const next = before === null ? undefined : order.slice(order.indexOf(before)).find((id) => !wanted.has(id));
  const last = stackId ? rest.findLastIndex((id) => stackOf(p, id)?.id === stackId) : -1;
  const at = next !== undefined ? rest.indexOf(next) : before === null && stackId ? (last >= 0 ? last + 1 : order.slice(0, order.indexOf(mine[0])).filter((id) => !wanted.has(id)).length) : rest.length;
  let out = setChannelOrder(p, [...rest.slice(0, at), ...mine, ...rest.slice(at)]);
  if (stackId !== undefined) for (const id of mine) out = setStack(out, id, stackId);
  return withoutEmpty(out);
}

/**
 * Where one step up or down leads, as the channel to stand before (null is the end), or undefined when
 * there is no such step. Tracks of one folder move inside it, whole folders and the rest among each other.
 */
function step(p: Project, ids: readonly string[], by: 1 | -1, whole: boolean): string | null | undefined {
  const wanted = new Set(ids), stack = stackOf(p, ids[0])?.id;
  if (!ids.length || (!whole && ids.some((id) => stackOf(p, id)?.id !== stack))) return undefined;
  const all = whole || !stack ? units(p).map((u) => u.ids) : membersOf(p, stack).map((id) => [id]);
  // What is hidden is passed over, or the step would seem to do nothing.
  const seen = all.filter((u) => u.some((id) => wanted.has(id) || !p.looks[id]?.hidden)), mine = (u: string[]) => u.some((id) => wanted.has(id));
  if (by < 0) { const i = seen.findIndex(mine); return i > 0 ? seen[i - 1][0] : undefined; }
  const i = seen.findLastIndex(mine);
  if (i < 0 || i >= seen.length - 1) return undefined;
  if (i + 2 < seen.length) return seen[i + 2][0];
  return null;
}
export const canStep = (p: Project, ids: readonly string[], by: 1 | -1, whole = false) => step(p, ids, by, whole) !== undefined;
export function stepChannels(p: Project, ids: readonly string[], by: 1 | -1, whole = false): Project {
  const before = step(p, ids, by, whole);
  return before === undefined ? p : placeChannels(p, ids, whole ? undefined : stackOf(p, ids[0])?.id ?? null, before);
}

// ---------- folders ----------

export function newStack(p: Pick<Project, 'stacks'>): TrackStack {
  const taken = new Set(p.stacks.map((s) => s.name));
  let name = 'Folder';
  for (let n = 2; taken.has(name); n++) name = `Folder ${n}`;
  return { id: uid() + uid(), name, colour: (p.stacks.length * 3 + 1) % 8, closed: false };
}
export const stacksFull = (p: Pick<Project, 'stacks'>) => p.stacks.length >= DAW_LIMITS.stacks;

/** Put channels in a new folder, where the first of them is. With `bus`, they go through it from then on. */
export function makeStack(p: Project, ids: Iterable<string>, stack: TrackStack, bus?: Bus): Project {
  const wanted = new Set(ids), mine = shownOrder(p).filter((id) => wanted.has(id));
  if (!mine.length || stacksFull(p) || (bus && p.buses.length >= DAW_LIMITS.buses)) return p;
  let next = mine.reduce((q, id) => setStack(q, id, null), p);
  if (bus) next = groupChannels(next, mine, bus);
  return placeChannels({ ...next, stacks: [...next.stacks, bus ? { ...stack, bus: bus.id } : stack] }, mine, stack.id, null);
}

/** Change how a folder looks. Its bus carries the same name and colour. */
export function updateStack(p: Project, id: string, patch: Partial<Pick<TrackStack, 'name' | 'colour' | 'closed'>>): Project {
  const was = p.stacks.find((s) => s.id === id);
  if (!was) return p;
  const next = { ...was, ...patch, name: patch.name?.trim().slice(0, 40) || was.name };
  if (next.name === was.name && next.colour === was.colour && next.closed === was.closed) return p;
  const out = { ...p, stacks: p.stacks.map((s) => (s === was ? next : s)) };
  return was.bus ? updateBus(out, was.bus, { name: next.name, colour: next.colour }) : out;
}

/** Tie the faders of a folder together, or let each go alone again. */
export function linkStack(p: Project, id: string, on: boolean): Project {
  return p.stacks.some((s) => s.id === id && !!s.linked !== on) ? { ...p, stacks: p.stacks.map((s) => { if (s.id !== id) return s; const { linked: _was, ...rest } = s; return on ? { ...rest, linked: true } : rest; }) } : p;
}
/** What moves when a fader is moved: `ids`, and every track whose folder ties it to one of them. */
export function linkedWith(p: Project, ids: readonly string[]): string[] {
  const all = new Set(ids);
  for (const id of ids) { const s = stackOf(p, id); if (s?.linked) for (const k of membersOf(p, s.id)) all.add(k); }
  return [...all];
}
/** -80 dB: as good as silent, and still enough to find the way back to the old balance. */
const HUSH = 1e-4;
/**
 * Set the level of one channel and move the others by as many decibels, as one fader for all of them. The
 * balance holds: they stop together once the loudest is at full level, and come back from silence as they were.
 */
export function moveTogether(p: Project, ids: readonly string[], id: string, volume: number): Project {
  const levels = ids.map((k) => channelVolume(p, k)), was = channelVolume(p, id);
  if (!(was > 0)) return setChannelVolume(p, id, volume);
  const ratio = Math.min(Math.max(HUSH, volume) / was, 1 / Math.max(...levels));
  return ids.reduce((q, k, i) => (levels[i] > 0 ? setChannelVolume(q, k, levels[i] * ratio) : q), p);
}

/** What every fader, field and knob does to a level: `ids` are the channels chosen with it, and tied ones come along. */
export function setFader(p: Project, ids: readonly string[], id: string, volume: number): Project {
  const all = linkedWith(p, ids);
  return all.length > ids.length || stackOf(p, id)?.linked ? moveTogether(p, all, id, volume) : setVolumes(p, ids, id, volume);
}

/** Let the tracks of a folder go through a bus of their own. */
export function giveBus(p: Project, id: string, bus: Bus): Project {
  const s = p.stacks.find((x) => x.id === id);
  if (!s || stackBus(p, s) || p.buses.length >= DAW_LIMITS.buses) return p;
  const next = groupChannels(p, membersOf(p, id), { ...bus, name: s.name, colour: s.colour });
  return { ...next, stacks: next.stacks.map((x) => (x.id === id ? { ...x, bus: bus.id } : x)) };
}
/** Take that bus away, with its effects. What went through it goes where it went. */
export function takeBus(p: Project, id: string): Project {
  const s = p.stacks.find((x) => x.id === id), bus = s && stackBus(p, s);
  if (!bus) return p;
  const to = stripOf(p, bus.id).output;
  const next = removeBus(Object.keys(p.strips).filter((k) => stripOf(p, k).output === bus.id).reduce((q, k) => setOutput(q, k, to), p), bus.id);
  return { ...next, stacks: next.stacks.map(({ bus: _bus, ...x }) => (x.id === id || !_bus ? x : { ...x, bus: _bus })) };
}
/** Take a folder apart. The tracks stay where they are and sound as they did, so a bus stays too. */
export function dissolve(p: Project, id: string): Project {
  if (!p.stacks.some((s) => s.id === id)) return p;
  const next = membersOf(p, id).reduce((q, k) => setLook(q, k, { stack: undefined }), setChannelOrder(p, shownOrder(p)));
  return { ...next, stacks: next.stacks.filter((s) => s.id !== id) };
}

// ---------- several channels at once ----------

const uses = (s: ChannelStrip, bus: string) => s.output === bus || s.sends.some((x) => x.bus === bus);
/** The bus of a folder that goes, when nothing else goes through it. */
export const ownBusOf = (p: Project, stackId: string): string[] => {
  const s = p.stacks.find((x) => x.id === stackId), bus = s && stackBus(p, s), mine = new Set(membersOf(p, stackId));
  return bus && !Object.entries(p.strips).some(([k, x]) => !mine.has(k) && uses(x, bus.id)) ? [bus.id] : [];
};

/** Take out tracks, channels of the band and buses alike. */
export function removeMany(p: Project, ids: readonly string[]): Project {
  const buses = ids.filter((id) => busOf(p, id)), next = removeChannels(p, ids.filter((id) => !buses.includes(id)));
  return withoutEmpty(buses.reduce(removeBus, next));
}
/** Bring them back as they were in `from`, with the folders they were in, into a song that may have changed since. */
export function restoreMany(p: Project, from: Project, ids: readonly string[]): Project {
  const buses = ids.filter((id) => busOf(from, id)), back = new Set(ids.map((id) => from.looks[id]?.stack));
  const lost = from.stacks.filter((s) => back.has(s.id) && !p.stacks.some((x) => x.id === s.id));
  const next = buses.reduce((q, id) => restoreBus(q, from, id), lost.length ? { ...p, stacks: [...p.stacks, ...lost].slice(0, DAW_LIMITS.stacks) } : p);
  return restoreChannels(next, from, ids.filter((id) => !buses.includes(id)));
}
/** Copy tracks, each right after its original. The band has one of each, so those are left out. `copies` gives the ids. */
export const duplicateMany = (p: Project, copies: ReadonlyMap<string, string>): Project => [...copies].reduce((q, [id, copy]) => duplicateTrack(q, id, copy), p);

export const isOn = (p: Project, id: string, what: 'mute' | 'solo'): boolean => (isBand(id) ? p.playback[what][id] : !!(p.tracks.find((t) => t.id === id) ?? busOf(p, id))?.[what]);
export const setMany = (p: Project, ids: readonly string[], what: 'mute' | 'solo', on: boolean): Project => ids.reduce((q, id) => (isOn(q, id, what) === on ? q : toggleChannel(q, id, what)), p);
export const setHidden = (p: Project, ids: readonly string[], hidden: boolean): Project => ids.reduce((q, id) => (!!q.looks[id]?.hidden === hidden ? q : setLook(q, id, { hidden })), p);
export const hiddenIn = (p: Project): string[] => shownOrder(p).filter((id) => p.looks[id]?.hidden);

/** Set the level of one channel and move the others by as many decibels. One that is silent stays so. */
export function setVolumes(p: Project, ids: readonly string[], id: string, volume: number): Project {
  const was = channelVolume(p, id), v = Math.min(1, Math.max(0, volume)), next = setChannelVolume(p, id, v);
  return was > 0 ? ids.reduce((q, k) => (k === id ? q : setChannelVolume(q, k, channelVolume(p, k) * (v / was))), next) : next;
}
