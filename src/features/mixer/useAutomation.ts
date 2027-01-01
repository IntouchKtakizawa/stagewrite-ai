// Faders and knobs in the hand while the song plays. A control that is moved gives up its line for that time
// and is heard as it is moved. What is to be kept is collected here and written to the song in one piece
// when the song stops or the loop turns, so that a pass is one step to undo however often the hand pauses.
import { useSyncExternalStore } from 'react';
import { getLayout } from '../../app/layout';
import { shows } from '../../app/levels';
import { getUi, raiseLevel, setUi, useStudio, type ToastFn } from '../../app/studio';
import type { MenuItem } from '../../components/Menu';
import { laneValue } from '../../audio/automation';
import { engine } from '../../audio/engine';
import { effectOf } from '../../audio/fx/registry';
import { addSample, GLIDE, writeStroke, type Mode, type Sample } from '../../state/automate';
import { addPoint, channelName, isAutomated, isSwitch, laneOf, stripOf, targetExists, targetValue } from '../../state/mixer';
import { setChannelVolume, type Project, type ProjectApi } from '../../state/project';
import { linkedWith, setFader } from '../../state/stacks';
import { heightOf, targetsOf } from '../arrange/automation';
import { chooseTarget, setArrange } from '../arrange/view';
import { together } from '../band/selection';
import { preview } from './inserts';

type Api = Pick<ProjectApi, 'current' | 'update'>;
const keyOf = (channel: string, target: string) => `${channel} ${target}`;

// ---------- what each channel does with moves ----------

/** By song, and by song and channel where a channel differs. They last until the page is closed, so that no song is written over unasked. */
let modes: Readonly<Record<string, Mode>> = {};
/** The click is no part of the song, and has no lines. With few controls nothing says that moves are kept, so none are. */
export const modeOf = (song: string, channel: string): Mode => (channel === 'click' || !shows(getUi().level, 'studio') ? 'read' : modes[`${song}/${channel}`] ?? modes[song] ?? 'read');
export function setMode(api: Api, channels: readonly string[] | 'all', mode: Mode) {
  const song = api.current().id;
  known = api;
  modes = channels === 'all' ? { ...Object.fromEntries(Object.entries(modes).filter(([k]) => k !== song && !k.startsWith(`${song}/`))), [song]: mode } : { ...modes, ...Object.fromEntries(channels.map((c) => [`${song}/${c}`, mode])) };
  // A value that goes on by itself ends when nothing asks for it any more.
  for (const s of strokes.values()) if (s.phase === 'latched' && /^(read|touch)$/.test(modeOf(song, s.channel))) { keep(s, engine.tick, true); goBack(s); }
  if (mode === 'write' && engine.playing) beginWriting();
  tell();
}
export const MODES: readonly { id: Mode; name: string; about: string }[] = [
  { id: 'read', name: 'Read', about: 'moves are not kept' },
  { id: 'touch', name: 'Touch', about: 'kept until you let go' },
  { id: 'latch', name: 'Latch', about: 'the last value goes on until you stop' },
  { id: 'write', name: 'Write', about: 'replaces level and pan from the start' },
];
export const modeItems = (api: Api, channels: readonly string[] | 'all', now: Mode | null): MenuItem[] => MODES.map((m) => ({ id: `mode-${m.id}`, label: `${m.name}: ${m.about}`, checked: now === m.id, run: () => setMode(api, channels, m.id) }));
/** Bring the line of a control into view on the timeline. */
export function showLine(song: string, channel: string, target: string) {
  raiseLevel('studio', 'Automation');
  setArrange({ automation: true });
  chooseTarget(song, channel, target);
  if (getLayout() === 'phone') setUi({ pane: 'arrange' });
}

// ---------- what is in the hand ----------

interface Stroke {
  channel: string; target: string; mode: Mode; value: number;
  /** Null while nothing is kept: in Read, and while the song stands still. */
  samples: Sample[] | null;
  /** Held by the hand, going on by itself, or on its way back to its line. */
  phase: 'hand' | 'latched' | 'back';
  back?: { tick: number; from: number };
  jumps: boolean;
  /** The control the hand is on, when this one only comes along. */
  by: string;
  timer?: ReturnType<typeof setTimeout>;
}
interface Kept { channel: string; target: string; samples: Sample[]; back: boolean; jumps: boolean }

let known: Api | null = null, song = '', toast: ToastFn | null = null;
const strokes = new Map<string, Stroke>();
let kept: Kept[] = [];
/** The song as it stood when faders that go together were taken, so that their balance is not lost at either end. */
const grabbed = new Map<string, Project>();
/** Controls that were still held when the song stopped. Their pass is written, and the rest of the drag is not to change it. */
const over = new Set<string>();
/** A key or a click has no end of its own. This long after the last one, the hand counts as gone. */
const TAP = 400;

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); wake(); return () => { listeners.delete(l); }; };

const standsAt = (p: Project, channel: string, target: string, tick: number) => { const l = laneOf(p, channel, target); return l && l.on && l.points.length ? laneValue(l, tick) : targetValue(p, channel, target); };
/** Where a control is now, 0..1: in the hand, on its line, or null when it stands where the song says. */
export function lineNow(p: Project, channel: string, target: string): number | null {
  const s = strokes.get(keyOf(channel, target));
  return s ? s.value : isAutomated(p, channel, target) ? Math.round(laneValue(laneOf(p, channel, target)!, engine.tick) * 2000) / 2000 : null;
}
/** What has been collected of a control so far, to be drawn over its line. The list grows, so its length says whether it is new. */
const writtenOf = (channel: string, target: string): readonly Sample[] | null => strokes.get(keyOf(channel, target))?.samples ?? kept.findLast((k) => k.channel === channel && k.target === target)?.samples ?? null;
export function useWritten(channel: string, target: string): readonly Sample[] | null {
  useSyncExternalStore(subscribe, () => writtenOf(channel, target)?.length ?? 0);
  return writtenOf(channel, target);
}

function begin(p: Project, channel: string, target: string, mode: Mode, by: string): Stroke {
  const key = keyOf(channel, target), was = strokes.get(key), value = standsAt(p, channel, target, engine.tick);
  if (was) {
    if (was.phase === 'back') { strokes.delete(key); return begin(p, channel, target, mode, by); }
    was.phase = 'hand'; was.by = by;
    return was;
  }
  const [, insert, param] = target.split(':'), options = !!insert && !!param && !!effectOf(stripOf(p, channel).inserts.find((i) => i.id === insert)?.type ?? '')?.params.find((d) => d.id === param)?.options;
  const s: Stroke = { channel, target, mode, value, samples: engine.playing && mode !== 'read' ? [] : null, phase: 'hand', jumps: options || isSwitch(target), by };
  // The clock is looked at before it is there, or a jump of long ago would end it.
  watch();
  strokes.set(key, s);
  wake();
  return s;
}
function put(s: Stroke, value: number) {
  s.value = Math.min(1, Math.max(0, value));
  engine.grip(s.channel, s.target, s.value);
  if (s.samples) addSample(s.samples, engine.tick, s.value);
}
function keep(s: Stroke, tick: number, back: boolean) {
  if (!s.samples?.length) return;
  addSample(s.samples, tick, s.value);
  kept.push({ channel: s.channel, target: s.target, samples: s.samples, back, jumps: s.jumps });
}
function drop(s: Stroke) { clearTimeout(s.timer); strokes.delete(keyOf(s.channel, s.target)); engine.letGo(s.channel, s.target); }

/** Write everything that was collected to the song, as one step. */
function flush() {
  const done = kept, api = known;
  kept = [];
  if (!done.length || !api || api.current().id !== song) return;
  api.update((p) => done.reduce((q, k) => (targetExists(q, k.channel, k.target) ? writeStroke(q, k, (v) => heightOf(k.target, v)) : q), p));
  // Heard at once, before the hand is off and without waiting for the page.
  preview(api.current());
}

let told = false;
/**
 * A control was moved. Returns false when that is nothing to do with automation, and the song itself is to be
 * changed as ever. `value` is 0..1 as lines are kept. A `tap` comes from a key or a click, which nobody lets go of.
 */
export function moveControl(api: Api, channel: string, target: string, value: number, tap = false, say?: ToastFn): boolean {
  const p = api.current(), mode = modeOf(p.id, channel), automated = isAutomated(p, channel, target), key = keyOf(channel, target);
  if (over.has(key) && !engine.playing) return true;
  if (!strokes.has(key) && !automated && (mode === 'read' || !engine.playing)) return false;
  if (!targetsOf(p, channel).some((t) => t.id === target)) return false;
  // Another song: what belongs to the last one has nowhere to go.
  if (song !== p.id) { [...strokes.values()].forEach(drop); kept = []; song = p.id; }
  known = api; toast = say ?? toast;
  // The end of a drag also comes as a click would, and the hand is still on it.
  const held = strokes.get(key), click = tap && !(held?.phase === 'hand' && held.timer === undefined);
  // Faders that go together are kept together, each from where its own line has it.
  const chosen = target === 'volume' ? together(p, channel) : [channel], ids = target === 'volume' ? linkedWith(p, chosen) : chosen;
  if (ids.length > 1) {
    const tick = engine.tick, held = strokes.get(key)?.phase === 'hand' && grabbed.get(key), now = held || ids.reduce((q, c) => setChannelVolume(q, c, strokes.get(keyOf(c, target))?.value ?? standsAt(p, c, target, tick)), p);
    grabbed.set(key, now);
    const next = setFader(now, chosen, channel, value);
    for (const c of ids) follow(p, c, target, mode, key, targetValue(next, c, 'volume'), click);
  } else follow(p, channel, target, mode, key, value, click);
  tell();
  return true;
}
function follow(p: Project, channel: string, target: string, mode: Mode, by: string, value: number, tap: boolean) {
  const s = begin(p, channel, target, mode, by);
  clearTimeout(s.timer); s.timer = undefined;
  put(s, value);
  if (tap) s.timer = setTimeout(() => release(s), engine.playing ? TAP : 0);
}

/** The hand is off a control, and off all that came with it. */
export function letGoOf(channel: string, target: string) {
  const by = keyOf(channel, target);
  over.delete(by);
  for (const s of [...strokes.values()]) if (s.by === by && s.phase === 'hand' && s.timer === undefined) release(s);
}
function release(s: Stroke) {
  clearTimeout(s.timer); s.timer = undefined;
  if (strokes.get(keyOf(s.channel, s.target)) !== s || s.phase !== 'hand') return;
  if (!engine.playing) {
    const api = known;
    // Nothing plays, so a move says how the line should be at the playhead.
    if (api && s.mode !== 'read' && api.current().id === song) api.update((p) => { const l = laneOf(p, s.channel, s.target); return l ? addPoint(p, l.id, engine.tick, s.value, s.jumps ? 'hold' : 'linear') : p; }, { key: `auto-${s.channel}-${s.target}` });
    drop(s); tell();
    return;
  }
  // A switch is pressed and not held, so what it was set to stays, in Touch too.
  if (s.samples && (s.mode !== 'touch' || isSwitch(s.target))) { s.phase = 'latched'; tell(); return; }
  if (s.samples) keep(s, engine.tick, true);
  else if (!told && known && s.mode === 'read') {
    told = true;
    const api = known, { channel } = s;
    toast?.(`${channelName(api.current(), channel)} follows its automation again. In Read, moves are heard and not kept.`, { label: 'Keep moves', run: () => setMode(api, [channel], 'touch') });
  }
  goBack(s);
  tell();
}
/** Back to the line, on the same way that is written into it. */
function goBack(s: Stroke) { if (s.jumps) drop(s); else { s.phase = 'back'; s.samples = null; s.back = { tick: engine.tick, from: s.value }; } }

/** Write begins with the song, on the lines of level and pan that are there. */
function beginWriting() {
  const p = known?.current();
  if (!p) return;
  for (const l of p.automation) if (l.on && l.points.length && (l.target === 'volume' || l.target === 'pan') && modeOf(p.id, l.channel) === 'write' && !strokes.has(keyOf(l.channel, l.target))) {
    song = p.id;
    const s = begin(p, l.channel, l.target, 'write', keyOf(l.channel, l.target));
    put(s, s.value);
    s.phase = 'latched';
  }
}

// ---------- the way of the song ----------

let seen: { tick: number; time: number } | null = null, raf = 0;
/** Seconds by which the playhead may differ from the clock before it counts as having jumped. */
const LEAP = 0.12;

/** Look where the song is, and end what cannot go on: the song stopped, or it jumped somewhere else. */
function watch() {
  const time = engine.ctx?.currentTime ?? 0, { tick, playing } = engine, was = seen;
  seen = playing ? { tick, time } : null;
  if (!strokes.size && !kept.length) return;
  const map = engine.journey.at(-1)?.tempo, off = was && map ? Math.abs(map.seconds(tick) - map.seconds(was.tick) - (time - was.time)) : 0;
  const leapt = playing && !!was && off > LEAP;
  if (!playing || leapt) {
    // Up to the end of the loop when it turned there, and else to where it was last seen.
    const round = engine.round, end = !was ? tick : playing ? (round && tick < was.tick && round.end >= was.tick && round.end - was.tick < GLIDE * 2 ? round.end : was.tick) : off > LEAP ? was.tick : Math.max(was.tick, tick);
    const wrote = new Set<string>();
    for (const s of strokes.values()) { keep(s, end, s.mode === 'touch' && !isSwitch(s.target)); if (s.samples && s.mode === 'write') wrote.add(s.channel); }
    flush();
    for (const s of [...strokes.values()]) {
      // What is still in the hand goes on in the next round.
      if (playing && s.phase === 'hand') { if (s.samples) s.samples = [{ tick: Math.round(tick), value: s.value }]; } else {
        if (!playing && s.phase === 'hand' && s.timer === undefined) over.add(s.by);
        drop(s);
      }
    }
    // Once is enough: another pass must not wipe out what this one wrote.
    if (wrote.size && known) setMode(known, [...wrote], 'touch');
    tell();
  } else for (const s of [...strokes.values()]) if (s.phase === 'back') {
    const p = known!.current(), x = (tick - s.back!.tick) / GLIDE, to = standsAt(p, s.channel, s.target, s.back!.tick + GLIDE);
    if (x >= 1) drop(s); else { s.value = s.back!.from + (to - s.back!.from) * Math.max(0, x); engine.grip(s.channel, s.target, s.value); }
  }
}
function frame() { raf = 0; watch(); tell(); wake(); }
function wake() { if (!raf && engine.playing && (listeners.size || strokes.size) && typeof requestAnimationFrame !== 'undefined') raf = requestAnimationFrame(frame); }
let ran = false;
engine.subscribe((at) => {
  const { playing } = engine, now = playing && !at?.countIn;
  watch();
  if (now && !ran) {
    over.clear();
    // A hand that was on a control before the song began is kept from here.
    for (const s of strokes.values()) if (s.phase === 'hand' && s.mode !== 'read' && !s.samples) { s.samples = []; put(s, s.value); }
    beginWriting();
  }
  ran = now;
  tell(); wake();
});

// ---------- for the interface ----------

export const useMode = (channel: string): Mode => { const { project: p } = useStudio(); return useSyncExternalStore(subscribe, () => modeOf(p.id, channel)); };
/** The mode of all channels, or null when they differ. */
export const useModeOfAll = (channels: readonly string[]): Mode | null => { const { project: p } = useStudio(); return useSyncExternalStore(subscribe, () => { const first = channels.length ? modeOf(p.id, channels[0]) : 'read'; return channels.every((c) => modeOf(p.id, c) === first) ? first : null; }); };
export const useWriting = (channel: string): boolean => useSyncExternalStore(subscribe, () => [...strokes.values()].some((s) => s.channel === channel && s.samples));
const LOCKED = 'A line of automation moves this. Play the song to move it by hand, or choose Touch to change the line at the playhead.';

export interface Control {
  /** Where it is now, 0..1, when a line or a hand moves it. Null when it stands where the song says. */
  value: number | null;
  automated: boolean;
  /** Why it cannot be moved now. */
  held?: string;
  /** Each returns true when the move was taken care of. */
  move: (value: number) => boolean;
  tap: (value: number) => boolean;
  letGo: () => void;
}
/** Why a control cannot be moved now, or null. Its line is in charge while the song stands still. */
export const heldBy = (p: Project, channel: string, target: string): string | null => (isAutomated(p, channel, target) && !engine.playing && modeOf(p.id, channel) === 'read' ? LOCKED : null);
/** One control of a channel, and what automation has to do with it. */
export function useAutomation(channel: string, target: string): Control {
  const { api, project: p, toast: say } = useStudio();
  const value = useSyncExternalStore(subscribe, () => lineNow(p, channel, target)), locked = useSyncExternalStore(subscribe, () => !engine.playing && modeOf(p.id, channel) === 'read');
  const automated = isAutomated(p, channel, target);
  return {
    value, automated, held: automated && locked ? LOCKED : undefined,
    move: (v) => moveControl(api, channel, target, v, false, say), tap: (v) => moveControl(api, channel, target, v, true, say), letGo: () => letGoOf(channel, target),
  };
}

/**
 * A control that is only on or off, in the hand or on its line. `stands` is how the song has it without a line,
 * and `flip` is what a press does when automation has no part in it.
 */
export function useSwitch(channel: string, target: string, stands: boolean, flip: () => void): { on: boolean; held?: string; press: () => void } {
  const line = useAutomation(channel, target), on = line.value === null ? stands : line.value >= 0.5;
  return { on, held: line.held, press: () => { if (!line.held && !line.tap(on ? 0 : 1)) flip(); } };
}
