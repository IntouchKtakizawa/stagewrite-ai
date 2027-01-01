// Everything the mixer can do to a song: effects, sends, buses, routing and automation. Each function
// takes a song and gives back a new one, or the same one when there was nothing to do, so an edit that
// changes nothing never becomes an undo step.
import { effectOf } from '../audio/fx/registry';
import { fillParams, toUnit } from '../audio/fx/types';
import { uid } from '../music/theory';
import { keysOf } from '../audio/mix';
import { movable } from '../audio/instruments/automate';
import { BLEND, DAW_LIMITS, EMPTY_STRIP, newClip, SWITCH, TRIM_RANGE, wouldFeedBack, type AutomationLane, type AutoPoint, type Bus, type ChannelStrip, type Curve, type Insert, type MasterStyle, type Send } from './daw';
import { bandName, channelOrder, channelVolume, hasBand, isBand, LIMITS, newTrack, updateTrack, type Project, type Track } from './project';

const MASTER = 'master';
const freshId = () => uid() + uid();
const unit = (v: number) => Math.min(1, Math.max(0, v));
const within = (i: number, max: number) => Math.min(max, Math.max(0, Math.round(i)));

// ---------- channels ----------

export const busOf = (p: Pick<Project, 'buses'>, id: string): Bus | undefined => p.buses.find((b) => b.id === id);
/** Channels that may have effects: the band, tracks, buses and the master. */
export const hasStrip = (p: Project, id: string) => id === MASTER || hasBand(p, id) || p.tracks.some((t) => t.id === id) || !!busOf(p, id);
export const channelName = (p: Project, id: string): string => (isBand(id) ? bandName(p, id) : id === 'click' ? 'Click' : id === MASTER ? 'Master' : null) ?? p.tracks.find((t) => t.id === id)?.name ?? busOf(p, id)?.name ?? 'Channel';
export const stripOf = (p: Pick<Project, 'strips'>, id: string): ChannelStrip => p.strips[id] ?? EMPTY_STRIP;

/** A macro lets go of effects that are not on the channel any more, and goes with the last of them. */
function pruned(s: ChannelStrip): ChannelStrip {
  const here = new Set(s.inserts.map((i) => i.id));
  if (!s.macros || s.macros.every((m) => m.maps.every((x) => here.has(x.insert)))) return s;
  const { macros, ...rest } = s, left = macros.map((m) => ({ ...m, maps: m.maps.filter((x) => here.has(x.insert)) })).filter((m) => m.maps.length);
  return left.length ? { ...rest, macros: left } : rest;
}
const setStrip = (p: Project, id: string, patch: Partial<ChannelStrip>): Project => ({ ...p, strips: { ...p.strips, [id]: pruned({ ...stripOf(p, id), ...patch }) } });
const dropLanes = (lanes: AutomationLane[], gone: (l: AutomationLane) => boolean) => (lanes.some(gone) ? lanes.filter((l) => !gone(l)) : lanes);

/** Pan of a channel, -1..1. */
export function setChannelPan(p: Project, id: string, pan: number): Project {
  const v = Math.min(1, Math.max(-1, pan));
  if (isBand(id)) {
    const { pan: was, ...rest } = p.playback, { [id]: _now, ...others } = was ?? {}, next = v ? { ...others, [id]: v } : others;
    return { ...p, playback: Object.keys(next).length ? { ...rest, pan: next } : rest };
  }
  if (busOf(p, id)) return { ...p, buses: p.buses.map((b) => (b.id === id ? { ...b, pan: v } : b)) };
  return updateTrack(p, id, { pan: v });
}
/** Null for channels without a pan. */
export const channelPan = (p: Project, id: string): number | null => (isBand(id) ? p.playback.pan?.[id] ?? 0 : (p.tracks.find((t) => t.id === id) ?? busOf(p, id))?.pan ?? null);

/** The level that suits each style. The older chain expects to be fed a little lower. */
const STYLE_LEVEL: Record<MasterStyle, number> = { classic: 0.9, clean: 1 };
/** Switch the end of the signal path. A fader that was never moved goes to where the new style wants it. */
export function setMasterStyle(p: Project, style: MasterStyle): Project {
  if (p.master.style === style) return p;
  return { ...p, master: { style, volume: p.master.volume === STYLE_LEVEL[p.master.style] ? STYLE_LEVEL[style] : p.master.volume } };
}
export const masterReset = (p: Pick<Project, 'master'>) => STYLE_LEVEL[p.master.style];

// ---------- effects ----------

export interface InsertPlace { channel: string; index: number; insert: Insert }
/** Where an effect is, by its id. */
export function findInsert(p: Pick<Project, 'strips'>, insertId: string | null): InsertPlace | null {
  if (insertId) for (const [channel, s] of Object.entries(p.strips)) { const index = s.inserts.findIndex((i) => i.id === insertId); if (index >= 0) return { channel, index, insert: s.inserts[index] }; }
  return null;
}
export const insertsFull = (p: Pick<Project, 'strips'>, id: string) => stripOf(p, id).inserts.length >= DAW_LIMITS.inserts;

/** Put effects on a channel, at the end unless `at` says where. What does not fit is left out. */
export function addInserts(p: Project, channel: string, inserts: readonly Insert[], at = Infinity): Project {
  const now = stripOf(p, channel).inserts, room = DAW_LIMITS.inserts - now.length;
  if (!hasStrip(p, channel) || room <= 0 || !inserts.length) return p;
  const i = within(at, now.length);
  return setStrip(p, channel, { inserts: [...now.slice(0, i), ...inserts.slice(0, room), ...now.slice(i)] });
}

/** Take an effect off, with the automation of its controls. */
export function removeInsert(p: Project, insertId: string): Project {
  const at = findInsert(p, insertId);
  if (!at) return p;
  return {
    ...setStrip(p, at.channel, { inserts: stripOf(p, at.channel).inserts.filter((i) => i.id !== insertId) }),
    automation: dropLanes(p.automation, (l) => l.target.startsWith(`fx:${insertId}:`)),
  };
}

/** Move an effect to a place on its own channel or another one. `to` counts the places before it is taken out. Its automation goes with it. */
export function moveInsert(p: Project, insertId: string, channel: string, to: number): Project {
  const at = findInsert(p, insertId);
  if (!at || !hasStrip(p, channel)) return p;
  const from = stripOf(p, at.channel).inserts;
  if (at.channel === channel) {
    const i = within(to > at.index ? to - 1 : to, from.length - 1);
    if (i === at.index) return p;
    const inserts = from.filter((x) => x.id !== insertId);
    inserts.splice(i, 0, at.insert);
    return setStrip(p, channel, { inserts });
  }
  if (insertsFull(p, channel)) return p;
  const there = [...stripOf(p, channel).inserts];
  there.splice(within(to, there.length), 0, at.insert);
  const mine = (l: AutomationLane) => l.target.startsWith(`fx:${insertId}:`);
  return withFittingKeys({
    ...setStrip(setStrip(p, at.channel, { inserts: from.filter((x) => x.id !== insertId) }), channel, { inserts: there }),
    automation: p.automation.some(mine) ? p.automation.map((l) => (mine(l) ? { ...l, channel } : l)) : p.automation,
  }, channel);
}

const editInsert = (p: Project, insertId: string, fn: (i: Insert) => Insert): Project => {
  const at = findInsert(p, insertId);
  if (!at) return p;
  const next = fn(at.insert);
  return next === at.insert ? p : setStrip(p, at.channel, { inserts: stripOf(p, at.channel).inserts.map((i) => (i.id === insertId ? next : i)) });
};
export const setInsertOn = (p: Project, insertId: string, on: boolean) => editInsert(p, insertId, (i) => (i.on === on ? i : { ...i, on }));
/** How much of an effect is heard beside its own input, 0..1. */
export const setInsertMix = (p: Project, insertId: string, mix: number) => editInsert(p, insertId, (i) => {
  const { mix: was = 1, ...rest } = i, next = Number.isFinite(mix) ? unit(mix) : 1;
  return next === was ? i : next < 1 ? { ...rest, mix: next } : rest;
});
/** Change some controls of an effect. Values are kept within the limits of each control. */
export const setInsertParams = (p: Project, insertId: string, patch: Readonly<Record<string, number>>) => editInsert(p, insertId, (i) => {
  const defs = effectOf(i.type)?.params, next = { ...i.params };
  for (const [k, v] of Object.entries(patch)) { if (!Number.isFinite(v)) continue; const d = defs?.find((x) => x.id === k); next[k] = d ? Math.min(d.max, Math.max(d.min, v)) : v; }
  return Object.keys(next).length === Object.keys(i.params).length && Object.entries(next).every(([k, v]) => i.params[k] === v) ? i : { ...i, params: next };
});
/** Give an effect all the values of a preset, with defaults for what the preset does not mention. */
/** Keep what a hosted plugin says it is set to. */
export const setInsertState = (p: Project, insertId: string, params: Readonly<Record<string, number>>, state: unknown) => editInsert(p, insertId, (i) => ({ ...i, params: { ...i.params, ...params }, state }));
export const loadInsertParams = (p: Project, insertId: string, params: Readonly<Record<string, number>>) => editInsert(p, insertId, (i) => ({ ...i, params: fillParams(effectOf(i.type)?.params ?? [], params) }));
export const setInsertAsset = (p: Project, insertId: string, asset: string | undefined) => editInsert(p, insertId, ({ asset: _was, ...i }) => (asset ? { ...i, asset } : i));

// ---------- sends and routing ----------

/** Why the channel `from` may not move an effect, or null when it may. */
export function keyRefusal(p: Project, insertId: string, from: string): string | null {
  const at = findInsert(p, insertId);
  if (!at || from === 'master' || !hasStrip(p, from)) return 'It is not there any more.';
  if (from === at.channel) return 'That is the channel itself.';
  return wouldFeedBack(p.strips, from, at.channel) ? `"${channelName(p, at.channel)}" already shapes "${channelName(p, from)}", so the two would chase each other.` : null;
}
/** Let another channel move an effect, or give the effect back its own sound. */
export const setInsertKey = (p: Project, insertId: string, from: string | null): Project => {
  const now = findInsert(p, insertId)?.insert.side ?? null;
  if (now === from || (from && keyRefusal(p, insertId, from))) return p;
  return editInsert(p, insertId, ({ side: _was, ...i }) => (from ? { ...i, side: from } : i));
};
/** Effects that came from elsewhere keep the channel that moves them only where that is possible. */
function withFittingKeys(p: Project, channel: string): Project {
  const { inserts } = stripOf(p, channel);
  if (!inserts.some((i) => i.side)) return p;
  return inserts.reduce((q, i) => (i.side ? setInsertKey(q, i.id, i.side) : q), setStrip(p, channel, { inserts: inserts.map(({ side: _side, ...i }) => i) }));
}
/** Why sound of `from` may not go to `to`, in words for the user, or null when it may. */
export function routeRefusal(p: Project, from: string, to: string): string | null {
  if (from === MASTER) return 'The master is the end of the path and goes nowhere else.';
  if (to === MASTER) return null;
  if (!busOf(p, to)) return 'That bus is no longer in the song.';
  if (from === to) return 'A bus cannot feed itself.';
  return wouldFeedBack(p.strips, from, to) ? `"${channelName(p, to)}" already goes to "${channelName(p, from)}", so the sound would run in a circle and howl.` : null;
}

export const setOutput = (p: Project, channel: string, to: string): Project => (stripOf(p, channel).output === to || !hasStrip(p, channel) || routeRefusal(p, channel, to) ? p : setStrip(p, channel, { output: to }));

export function addSend(p: Project, channel: string, bus: string, level = 0.5, pre = false): Project {
  const { sends } = stripOf(p, channel);
  if (!hasStrip(p, channel) || sends.length >= DAW_LIMITS.sends || sends.some((s) => s.bus === bus) || routeRefusal(p, channel, bus) || bus === MASTER) return p;
  return setStrip(p, channel, { sends: [...sends, { bus, level: unit(level), pre }] });
}
export function setSend(p: Project, channel: string, bus: string, patch: Partial<Pick<Send, 'level' | 'pre'>>): Project {
  const { sends } = stripOf(p, channel), now = sends.find((s) => s.bus === bus);
  if (!now) return p;
  const next = { ...now, ...patch, level: unit(patch.level ?? now.level) };
  return next.level === now.level && next.pre === now.pre ? p : setStrip(p, channel, { sends: sends.map((s) => (s === now ? next : s)) });
}
export function removeSend(p: Project, channel: string, bus: string): Project {
  const { sends } = stripOf(p, channel);
  if (!sends.some((s) => s.bus === bus)) return p;
  return { ...setStrip(p, channel, { sends: sends.filter((s) => s.bus !== bus) }), automation: dropLanes(p.automation, (l) => l.channel === channel && l.target === `send:${bus}`) };
}

// ---------- buses ----------

export function newBus(p: Pick<Project, 'buses'>, name = 'Bus'): Bus {
  const taken = new Set(p.buses.map((b) => b.name));
  let free = name === 'Bus' ? 'Bus 1' : name;
  for (let n = 2; taken.has(free); n++) free = `${name} ${n}`;
  return { id: freshId(), name: free.slice(0, 40), colour: (p.buses.length + 3) % 8, volume: 1, pan: 0, mute: false, solo: false };
}
export const addBus = (p: Project, bus: Bus): Project => (p.buses.length >= DAW_LIMITS.buses || busOf(p, bus.id) ? p : { ...p, buses: [...p.buses, bus] });
export const updateBus = (p: Project, id: string, patch: Partial<Pick<Bus, 'name' | 'colour'>>): Project => {
  const name = patch.name?.trim().slice(0, 40), b = busOf(p, id);
  if (!b) return p;
  const next = { ...b, name: name || b.name, colour: patch.colour ?? b.colour };
  return next.name === b.name && next.colour === b.colour ? p : { ...p, buses: p.buses.map((x) => (x.id === id ? next : x)) };
};
export function moveBus(p: Project, id: string, by: number): Project {
  const from = p.buses.findIndex((b) => b.id === id), to = from + by;
  if (from < 0 || !by || to < 0 || to >= p.buses.length) return p;
  const buses = [...p.buses];
  buses.splice(to, 0, ...buses.splice(from, 1));
  return { ...p, buses };
}

/** Take out a bus. What went through it goes to the master, and sends to it and every line that belonged to either are gone. */
export function removeBus(p: Project, id: string): Project {
  if (!busOf(p, id)) return p;
  const strips: Record<string, ChannelStrip> = {};
  for (const [k, s] of Object.entries(p.strips)) if (k !== id) strips[k] = s.output === id || s.sends.some((x) => x.bus === id) ? { ...s, output: s.output === id ? MASTER : s.output, sends: s.sends.filter((x) => x.bus !== id) } : s;
  return { ...p, buses: p.buses.filter((b) => b.id !== id), strips, automation: dropLanes(p.automation, (l) => l.channel === id || l.target === `send:${id}`) };
}

/** Bring back a removed bus with everything that led to it, into a song that may have changed since. */
export function restoreBus(p: Project, before: Project, id: string): Project {
  const at = before.buses.findIndex((b) => b.id === id);
  if (at < 0 || busOf(p, id) || p.buses.length >= DAW_LIMITS.buses) return p;
  let next: Project = { ...p, buses: [...p.buses.slice(0, at), before.buses[at], ...p.buses.slice(at)] };
  const own = before.strips[id];
  if (own) {
    const { sends: _sends, output: _output, ...rest } = own;
    next = setStrip(next, id, { ...rest, inserts: own.inserts.map(({ side: _side, ...i }) => i) });
    next = setOutput(next, id, own.output);
    for (const s of own.sends) next = addSend(next, id, s.bus, s.level, s.pre);
  }
  for (const [k, s] of Object.entries(before.strips)) if (k !== id && hasStrip(next, k)) {
    if (s.output === id && stripOf(next, k).output === MASTER) next = setOutput(next, k, id);
    for (const x of s.sends) if (x.bus === id) next = addSend(next, k, id, x.level, x.pre);
  }
  for (const i of own?.inserts ?? []) if (i.side) next = setInsertKey(next, i.id, i.side);
  const lanes = before.automation.filter((l) => (l.channel === id || l.target === `send:${id}`) && targetExists(next, l.channel, l.target) && !laneOf(next, l.channel, l.target));
  return { ...next, automation: [...next.automation, ...lanes].slice(0, DAW_LIMITS.lanes) };
}

/** Send the output of these channels through a new bus. The bus takes over where they went, when they all went to the same place. */
export function groupChannels(p: Project, ids: readonly string[], bus: Bus): Project {
  const mine = [...new Set(ids)].filter((id) => id !== MASTER && hasStrip(p, id));
  if (!mine.length || p.buses.length >= DAW_LIMITS.buses) return p;
  const outs = new Set(mine.map((id) => stripOf(p, id).output)), [out] = outs;
  let next = addBus(p, bus);
  if (outs.size === 1 && out !== MASTER && !mine.includes(out)) next = setOutput(next, bus.id, out);
  for (const id of mine) next = setOutput(next, id, bus.id);
  return next;
}

// ---------- copying a whole channel ----------

/** What a channel does to its sound, detached from the song it came from. */
export interface StripCopy { from: string; strip: ChannelStrip; volume: number; pan: number | null; lanes: AutomationLane[] }
export const copyStrip = (p: Project, id: string): StripCopy => ({ from: channelName(p, id), strip: stripOf(p, id), volume: channelVolume(p, id), pan: channelPan(p, id), lanes: p.automation.filter((l) => l.channel === id && l.target.startsWith('fx:')) });

/** Effects with ids of their own, and the automation that belongs to them. */
export function freshInserts(inserts: readonly Insert[], lanes: readonly AutomationLane[] = [], channel = ''): { inserts: Insert[]; lanes: AutomationLane[] } {
  const ids = new Map(inserts.map((i) => [i.id, freshId()]));
  return {
    inserts: inserts.map((i) => ({ ...i, id: ids.get(i.id)! })),
    lanes: lanes.flatMap((l) => { const [kind, insert, param] = l.target.split(':'), id = ids.get(insert); return kind === 'fx' && id ? [{ ...l, id: freshId(), channel, target: `fx:${id}:${param}`, points: l.points.map((q) => ({ ...q, id: freshId() })) }] : []; }),
  };
}

/** Give a channel the effects, sends, output, level and pan of a copied one. Connections that are not possible here are left out. */
export function pasteStrip(p: Project, id: string, copy: StripCopy): Project {
  if (!hasStrip(p, id)) return p;
  const fresh = freshInserts(copy.strip.inserts.slice(0, DAW_LIMITS.inserts), copy.lanes, id);
  // The new effects are in the order of the old ones, which is how a macro finds the ones it moves.
  const order = copy.strip.inserts.map((i) => i.id), macros = copy.strip.macros?.map((m) => ({ ...m, id: freshId(), maps: m.maps.flatMap((x) => { const i = fresh.inserts[order.indexOf(x.insert)]; return i ? [{ ...x, insert: i.id }] : []; }) })).filter((m) => m.maps.length);
  const old = new Set(stripOf(p, id).inserts.map((i) => i.id));
  const wanted = new Set(copy.strip.sends.map((s) => s.bus));
  const kept = p.automation.filter((l) => l.channel !== id || !(old.has(l.target.split(':')[1]) || (l.target.startsWith('send:') && !wanted.has(l.target.slice(5)))));
  let next: Project = { ...p, strips: { ...p.strips, [id]: { inserts: fresh.inserts.map(({ side: _side, ...i }) => i), sends: [], output: MASTER, ...(macros?.length ? { macros } : {}) } } };
  if (id !== MASTER) {
    next = setOutput(next, id, copy.strip.output);
    for (const s of copy.strip.sends) next = addSend(next, id, s.bus, s.level, s.pre);
    if (copy.pan !== null && channelPan(next, id) !== null) next = setChannelPan(next, id, copy.pan);
    next = setVolume(next, id, copy.volume);
  }
  for (const i of fresh.inserts) if (i.side) next = setInsertKey(next, i.id, i.side);
  return cleanLanes({ ...next, automation: [...kept, ...fresh.lanes].slice(0, DAW_LIMITS.lanes) });
}
function setVolume(p: Project, id: string, v: number): Project {
  if (isBand(id)) return { ...p, playback: { ...p.playback, mix: { ...p.playback.mix, [id]: v } } };
  return busOf(p, id) ? { ...p, buses: p.buses.map((b) => (b.id === id ? { ...b, volume: v } : b)) } : updateTrack(p, id, { volume: v });
}

/** Replace the effects of a channel, as a preset for the whole channel does. */
export function replaceInserts(p: Project, id: string, inserts: readonly Insert[]): Project {
  if (!hasStrip(p, id)) return p;
  const old = new Set(stripOf(p, id).inserts.map((i) => i.id));
  return { ...setStrip(p, id, { inserts: inserts.slice(0, DAW_LIMITS.inserts) }), automation: dropLanes(p.automation, (l) => l.target.startsWith('fx:') && old.has(l.target.split(':')[1])) };
}

// ---------- automation ----------

export const laneOf = (p: Pick<Project, 'automation'>, channel: string, target: string) => p.automation.find((l) => l.channel === channel && l.target === target);
/** True when a line moves this control, so that turning the control itself would do nothing. */
export const isAutomated = (p: Pick<Project, 'automation'>, channel: string, target: string) => { const l = laneOf(p, channel, target); return !!l && l.on && l.points.length > 0; };

/** A control that is only on or off. Its line goes in steps. */
export const isSwitch = (target: string) => target === 'mute' || (target.startsWith('fx:') && target.endsWith(`:${SWITCH}`));
const mutedOf = (p: Project, id: string) => (isBand(id) ? p.playback.mute[id] : (busOf(p, id) ?? p.tracks.find((t) => t.id === id))?.mute ?? false);

/** Whether the thing a line moves is still in the song. Lines of instruments are left to the instruments. */
export function targetExists(p: Project, channel: string, target: string): boolean {
  if (!hasStrip(p, channel)) return false;
  if (target === 'volume' || target.startsWith('inst:')) return true;
  if (target === 'pan' || target === 'mute') return channel !== MASTER;
  const [kind, id] = target.split(':'), s = stripOf(p, channel);
  return kind === 'send' ? s.sends.some((x) => x.bus === id) : kind === 'fx' && s.inserts.some((i) => i.id === id);
}

/** Where a control stands now, 0..1, as its line would draw it. */
export function targetValue(p: Project, channel: string, target: string): number {
  if (target === 'volume') return channelVolume(p, channel);
  if (target === 'pan') return ((channelPan(p, channel) ?? 0) + 1) / 2;
  if (target === 'mute') return mutedOf(p, channel) ? 1 : 0;
  if (target.startsWith('inst:')) {
    const patch = p.tracks.find((t) => t.id === channel)?.patch, d = patch && movable(patch).find((x) => x.id === target.slice(5));
    return d && patch.type !== 'pads' ? toUnit(d, patch.params[d.id] ?? d.def) : 0.5;
  }
  const [kind, id, param] = target.split(':'), s = stripOf(p, channel);
  if (kind === 'send') return s.sends.find((x) => x.bus === id)?.level ?? 0;
  const i = s.inserts.find((x) => x.id === id);
  if (param === BLEND) return i?.mix ?? 1;
  if (param === SWITCH) return i?.on === false ? 0 : 1;
  const d = i && effectOf(i.type)?.params.find((x) => x.id === param);
  return d ? toUnit(d, i.params[param] ?? d.def) : 0.5;
}

/** Start a line for a control, with one point where the control stands now. The line that is there already stays as it is. */
export function addLane(p: Project, channel: string, target: string, tick = 0): Project {
  if (laneOf(p, channel, target) || p.automation.length >= DAW_LIMITS.lanes || !targetExists(p, channel, target)) return p;
  return { ...p, automation: [...p.automation, { id: freshId(), channel, target, on: true, points: [{ id: freshId(), tick: Math.max(0, Math.round(tick)), value: unit(targetValue(p, channel, target)), curve: isSwitch(target) ? 'hold' : 'linear' }] }] };
}
const editLane = (p: Project, laneId: string, fn: (l: AutomationLane) => AutomationLane): Project => {
  const was = p.automation.find((l) => l.id === laneId), next = was && fn(was);
  return !was || next === was ? p : { ...p, automation: p.automation.map((l) => (l === was ? next! : l)) };
};
export const removeLane = (p: Project, laneId: string): Project => (p.automation.some((l) => l.id === laneId) ? { ...p, automation: p.automation.filter((l) => l.id !== laneId) } : p);
export const setLaneOn = (p: Project, laneId: string, on: boolean) => editLane(p, laneId, (l) => (l.on === on ? l : { ...l, on }));

const ordered = (points: AutoPoint[]) => points.sort((a, b) => a.tick - b.tick);
/** Add a point. One that is already at that tick takes the new value instead, so a line never has two values at one place. */
export const addPoint = (p: Project, laneId: string, tick: number, value: number, curve: Curve = 'linear', id = freshId()) => editLane(p, laneId, (l) => {
  const at = Math.max(0, Math.round(tick)), there = l.points.find((q) => q.tick === at);
  if (there) return there.value === unit(value) ? l : { ...l, points: l.points.map((q) => (q === there ? { ...q, value: unit(value) } : q)) };
  return l.points.length >= DAW_LIMITS.points ? l : { ...l, points: ordered([...l.points, { id, tick: at, value: unit(value), curve }]) };
});
/** Move points by a distance, all by the same amount. The first stops at the start of the song. A point that is passed over stays; one that is landed on gives way. */
export const movePoints = (p: Project, laneId: string, ids: ReadonlySet<string>, ticks: number, value: number) => editLane(p, laneId, (l) => {
  const chosen = l.points.filter((q) => ids.has(q.id));
  if (!chosen.length || (!ticks && !value)) return l;
  const by = Math.max(Math.round(ticks), -chosen[0].tick);
  const moved = chosen.map((q) => ({ ...q, tick: q.tick + by, value: unit(q.value + value) })), taken = new Set(moved.map((q) => q.tick));
  return { ...l, points: ordered([...l.points.filter((q) => !ids.has(q.id) && !taken.has(q.tick)), ...moved]) };
});
export const removePoints = (p: Project, laneId: string, ids: ReadonlySet<string>) => editLane(p, laneId, (l) => (l.points.some((q) => ids.has(q.id)) ? { ...l, points: l.points.filter((q) => !ids.has(q.id)) } : l));
export const setCurve = (p: Project, laneId: string, ids: ReadonlySet<string>, curve: Curve) => editLane(p, laneId, (l) => (l.points.some((q) => ids.has(q.id) && q.curve !== curve) ? { ...l, points: l.points.map((q) => (ids.has(q.id) ? { ...q, curve } : q)) } : l));

/** Drop lines that move something the song no longer has. */
export const cleanLanes = (p: Project): Project => { const automation = dropLanes(p.automation, (l) => !targetExists(p, l.channel, l.target)); return automation === p.automation ? p : { ...p, automation }; };

// ---------- turning a channel into a recording ----------

/**
 * True when the pan of a channel turns a stereo sound, and false for the built-in voices without effects,
 * which are mono and follow another law (see `fit` in audio/desk.ts).
 */
export const pansStereo = (p: Project, id: string) => { const t = p.tracks.find((x) => x.id === id), s = stripOf(p, id); return s.inserts.length > 0 || s.sends.some((x) => x.pre) || (!!t && (t.kind !== 'instrument' || !!t.patch)); };

/**
 * The song to render to get what one channel plays, through its effects. Level, sends and output stay
 * out of it, because the new track keeps those as live controls. So does pan, except for a mono channel,
 * where the recording could not follow it exactly.
 */
export function bounceSong(p: Project, id: string): Project {
  const baked = !pansStereo(p, id), own = { [id]: { ...stripOf(p, id), sends: [], output: MASTER } };
  // Channels that move its effects are at work too, without being heard.
  const keys = keysOf({ buses: p.buses, automation: p.automation, strips: { ...p.strips, ...own, [MASTER]: EMPTY_STRIP } }, [id]);
  const { pan: sides, ...playback } = p.playback, side = baked && isBand(id) ? sides?.[id] : undefined;
  return {
    ...p, buses: p.buses.filter((b) => keys.has(b.id)), master: { style: 'clean', volume: 1 }, playback: side ? { ...playback, pan: { [id]: side } } : playback,
    strips: { ...Object.fromEntries(Object.entries(p.strips).filter(([k]) => keys.has(k))), ...own },
    automation: p.automation.filter((l) => keys.has(l.channel) || l.channel === id && (l.target.startsWith('fx:') || l.target.startsWith('inst:') || (baked && l.target === 'pan'))),
    tracks: p.tracks.map((t) => ({ ...t, volume: 1, mute: false, solo: false, pan: t.id === id && baked ? t.pan : 0 })),
  };
}

export interface Bounced { asset: string; /** Seconds of the song. */ seconds: number; /** Level that undoes what was taken off to keep the file from clipping. */ gain: number }

/** Put the recording of a channel on a new audio track that takes over its level, sends and output, and mute the original. */
export function placeBounce(p: Project, id: string, b: Bounced, trackId = freshId()): Project {
  if (p.tracks.length >= LIMITS.tracks || (!hasBand(p, id) && !p.tracks.some((t) => t.id === id))) return p;
  const at = p.tracks.findIndex((t) => t.id === id), was = p.tracks[at], live = pansStereo(p, id), { mute, solo } = isBand(id) ? { mute: p.playback.mute[id], solo: p.playback.solo[id] } : was;
  const track: Track = { ...newTrack('piano', `${channelName(p, id).slice(0, LIMITS.trackName - 10)} (bounced)`), id: trackId, kind: 'audio', volume: channelVolume(p, id), pan: live ? channelPan(p, id) ?? 0 : 0, clef: was?.clef ?? 'treble', colour: was?.colour ?? null, mute, solo };
  const s = stripOf(p, id);
  const lanes = p.automation.filter((l) => l.channel === id && (l.target === 'volume' || l.target === 'mute' || l.target.startsWith('send:') || (live && l.target === 'pan'))).slice(0, DAW_LIMITS.lanes - p.automation.length);
  const tracks = [...p.tracks.slice(0, at + 1), track, ...p.tracks.slice(at + 1)];
  return {
    ...p,
    tracks: tracks.map((t) => (t.id === id ? { ...t, mute: true, solo: false } : t)),
    playback: isBand(id) ? { ...p.playback, mute: { ...p.playback.mute, [id]: true }, solo: { ...p.playback.solo, [id]: false } } : p.playback,
    strips: s.sends.length || s.output !== MASTER ? { ...p.strips, [trackId]: { inserts: [], sends: s.sends, output: s.output } } : p.strips,
    clips: [...p.clips, newClip({ trackId, name: track.name, asset: b.asset, start: 0, length: b.seconds, gain: b.gain })],
    // A line that mutes the original would also open it again.
    automation: [...p.automation.map((l) => (l.channel === id && l.target === 'mute' && l.on ? { ...l, on: false } : l)), ...lanes.map((l) => ({ ...l, id: freshId(), channel: trackId, points: l.points.map((q) => ({ ...q, id: freshId() })) }))],
  };
}

/** Every channel in the order the mixer shows them. */
/** Decibels before the first effect, and whether the wave is turned upside down there. */
export function setInput(p: Project, id: string, patch: { trim?: number; invert?: boolean }): Project {
  const { trim, invert, ...rest } = { ...stripOf(p, id), ...patch }, db = Math.min(TRIM_RANGE, Math.max(-TRIM_RANGE, trim ?? 0));
  return { ...p, strips: { ...p.strips, [id]: { ...rest, ...(db ? { trim: db } : {}), ...(invert ? { invert } : {}) } } };
}

export const mixerOrder = (p: Project): string[] => [...channelOrder(p), ...p.buses.map((b) => b.id), MASTER];
