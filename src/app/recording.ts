// Recording: which tracks are armed, what each takes from the input, and one recording from start to saved clip.
// Lives outside React, because a recording must survive every redraw and every change of view.
import { unfreeze } from '../state/freeze';
import { useSyncExternalStore } from 'react';
import { importAudio } from '../audio/clips/buffers';
import { engine } from '../audio/engine';
import { Input, inputProblem, joinBlocks, lostIn, refusal, type Captured, type Delivered, type InputChannels, type Kept, type Lane } from '../audio/record/input';
import { delayOf, keepDelay, measuredOtherwise, plainName, wireless, type Route } from '../audio/record/delays';
import { measureDelay } from '../audio/record/measure';
import { MonitorPath, shortChain } from '../audio/record/monitor';
import { fxReady, prepareFx } from '../audio/fx/host';
import { effectOf } from '../audio/fx/registry';
import { mixLevels } from '../audio/mix';
import { getQuality } from '../audio/quality';
import { encodeWav } from '../audio/wav';
import { layoutSong } from '../audio/arrange';
import { metreAt } from '../music/metre';
import { tempoOf } from '../music/tempo';
import { barTicks } from '../music/timing';
import { uid } from '../music/theory';
import { newAudioTrack } from '../state/clips';
import type { AudioClip } from '../state/daw';
import { addRecording, clipsFrom, withoutUnder, type Leg } from '../state/recording';
import { dropAudio, keepStorage, listAudio, storageRoom, writeAudio, type TakeInfo } from '../state/assets';
import { addTrack, LIMITS, type Project, type ProjectApi, type Track } from '../state/project';
import { isWaiting, lanesOf } from '../state/takes';

import { announce } from './announce';
import { audition } from './audition';
import { keepAwake } from './awake';
import { showTakes } from '../features/takes/rows';
import { trackToRecord } from './recordTarget';
import { getUi, setUi, type ToastFn } from './studio';

export type RecordStatus = 'idle' | 'opening' | 'ready' | 'recording' | 'saving';
/** How the input is heard: not at all, as it comes in, or through the effects of its track. */
export type Monitoring = 'off' | 'direct' | 'effects';
/** What a track takes from the input. */
type Choice = Pick<Lane, 'channels' | 'gain'>;
export interface RecordState {
  status: RecordStatus;
  /** The first of the armed tracks. */
  armed: string | null;
  /** Every armed track, and what it takes from the one input that is open. */
  arms: readonly Lane[];
  error: string | null;
  /** The input was refused, by the site settings of the browser or by the system. */
  refused: 'site' | 'system' | null;
  /** The track that was to be armed when the input could not be opened. */
  wanted: string | null;
  device: string | null;
  /** What the open input delivers. */
  got: Delivered | null;
  /** The device went silent by itself, as for a phone call. */
  silent: boolean;
  monitor: Monitoring;
  /** Through the effects, but past those that answer late. */
  lowDelay: boolean;
  /** Record only inside the loop region. */
  punch: boolean;
  /** Keep the last minute in memory while a track is armed. */
  remember: boolean;
  /** Measured or typed delay of the open input in milliseconds, or null to trust the browser. */
  delay: number | null;
  /** The open input was measured before, but with another output, sample rate or buffer. */
  stale: boolean;
  devices: { id: string; name: string }[];
  /** What plays, by name, where the browser tells. */
  output: string;
}
type Settings = Pick<RecordState, 'device' | 'monitor' | 'lowDelay' | 'punch' | 'remember'>;

const KEY = 'sw4:input', MOST_PICKS = 100;
const CHANNELS: readonly InputChannels[] = ['one', 'two', 'stereo'];
const pickFrom = (x: { channels?: unknown; gain?: unknown } | undefined): Choice => ({ channels: CHANNELS.find((c) => c === x?.channels) ?? 'one', gain: typeof x?.gain === 'number' && x.gain >= 0 && x.gain <= 8 ? x.gain : 1 });
/** What was chosen last, for tracks that have no choice of their own, and the choices of each track. */
let last: Choice = { channels: 'one', gain: 1 }, picks = new Map<string, Choice>();
/** From before delays were kept for each device: a single one, for the device that was chosen then. */
let legacy: { device: string | null; delay: number } | null = null;
function saved(): Settings {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Omit<Partial<Settings>, 'monitor'> & { monitor?: unknown; channels?: unknown; gain?: unknown; delay?: unknown; tracks?: Record<string, { channels?: unknown; gain?: unknown }> };
    const device = typeof x.device === 'string' ? x.device : null;
    last = pickFrom(x);
    picks = new Map(Object.entries(x.tracks ?? {}).map(([id, v]) => [id, pickFrom(v)]));
    if (typeof x.delay === 'number' && Math.abs(x.delay) <= 1000) legacy = { device, delay: x.delay };
    return { device, monitor: x.monitor === true || x.monitor === 'effects' ? 'effects' : x.monitor === 'direct' ? 'direct' : 'off', lowDelay: x.lowDelay !== false, punch: x.punch === true, remember: x.remember === true };
  } catch { return { device: null, monitor: 'off', lowDelay: true, punch: false, remember: false }; }
}
function save() {
  const { device, monitor, lowDelay, punch, remember } = state;
  try { localStorage.setItem(KEY, JSON.stringify({ device, monitor, lowDelay, punch, remember, ...last, ...(legacy && { delay: legacy.delay }), tracks: Object.fromEntries([...picks].slice(-MOST_PICKS)) })); } catch { /* kept until the page closes */ }
}

let state: RecordState = { status: 'idle', armed: null, arms: [], error: null, refused: null, wanted: null, got: null, silent: false, delay: null, stale: false, devices: [], output: '', ...saved() };
const listeners = new Set<() => void>();
export const getRecording = () => state;
function set(patch: Partial<RecordState>) {
  state = { ...state, ...patch };
  if (patch.arms) state.armed = patch.arms[0]?.id ?? null;
  keepAwake(state.status === 'recording');
  listeners.forEach((l) => l());
}
export function useRecording<T>(select: (s: RecordState) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => select(state));
}
export const isArmed = (s: RecordState, trackId: string) => s.arms.some((a) => a.id === trackId);

export interface Desk {
  api: ProjectApi;
  toast: ToastFn;
  /** Take a message away that is no longer true. */
  untoast?: (msg: string) => void;
  /** Start the song for recording, from this tick. False when it could not start. */
  begin: (from: number, record: Taking) => Promise<boolean>;
  /** Record into the song that is playing, without stopping it. What the recording replaces goes silent between the two ticks. */
  join: (record: Taking) => void;
  /** The recording is over and the song plays on as it is now. */
  leave: () => void;
  halt: () => void;
  /** Open the settings of recording, with the input, its level and how to allow the microphone. */
  explain?: () => void;
}
export interface Taking { trackIds: readonly string[]; from: number; to: number; loop: boolean }
/** The recordings of the song that are heard while others are being made. */
export const heardMeanwhile = (p: Project, r: Taking): AudioClip[] => r.trackIds.reduce((x, id) => ({ ...x, clips: withoutUnder(x, id, r.from, r.to) }), p).clips;
let desk: Desk | null = null;
export const connectRecorder = (d: Desk) => { desk = d; };

/** Messages about recording that are on the screen and belong to what was done before. */
const said = new Set<string>();
function say(msg: string, action?: Parameters<ToastFn>[1], stay = false) { if (stay) said.add(msg); desk?.toast(msg, action, stay); }
function unsay() { said.forEach((m) => desk?.untoast?.(m)); said.clear(); }

let input: Input | null = null;
/** Injected instead of a device by tests and by nothing else. */
let feed: MediaStream | null = null;
export const feedRecorder = (s: MediaStream | null) => { feed = s; };

export const inputLevel = (trackId = state.armed) => input?.level(trackId ?? '') ?? { level: 0, clipped: null };
export const clearClip = () => input?.clearClip();
/** Seconds between a sound at the microphone and its arrival in the page. */
const inputDelay = () => (state.delay !== null ? state.delay / 1000 : input?.latency ?? 0);
/** Seconds between a sound being due and its echo from a player arriving in the recording. */
export const roundTrip = () => engine.outputLatency + inputDelay();
const deviceOutput = () => (engine.ctx ? engine.ctx.outputLatency || engine.ctx.baseLatency || 0 : 0);

/** What is heard of an armed track, how late it is in seconds, and what is left out for that. */
export function monitoring(trackId: string): { seconds: number; skipped: string[]; /** The delay of the input itself is known. */ sure: boolean } {
  const sure = state.delay !== null || !!input?.latency, base = inputDelay() + deviceOutput();
  if (state.monitor !== 'effects' || !state.lowDelay) return { seconds: state.monitor === 'effects' ? roundTrip() : base, skipped: [], sure };
  const { skipped, seconds } = shortChain(desk?.api.current().strips[trackId]?.inserts ?? [], engine.ctx?.sampleRate ?? 48000);
  return { seconds: base + seconds, skipped: skipped.map((i) => effectOf(i.type)?.name ?? i.type), sure };
}

const routeOf = (): Route | null => (input ? { input: input.name || state.device || '', output: state.output, rate: input.ctx.sampleRate, buffer: getQuality().buffer } : null);
/** Take the delay that belongs to what is plugged in now. */
function recall() {
  const r = routeOf();
  if (!r) return;
  if (legacy && legacy.device === state.device) { if (delayOf(r) === null && !measuredOtherwise(r)) keepDelay(r, legacy.delay); legacy = null; save(); }
  set({ delay: delayOf(r), stale: measuredOtherwise(r) });
}
/** The output that is played through when it is not the one of the system, by name. Each has a delay of its own. */
let through: string | null = null;
export function playThrough(name: string | null) {
  through = name && plainName(name);
  void listDevices().then(() => { if (input) recall(); else set({ delay: null, stale: false }); });
}
export function setDelay(ms: number | null) {
  const r = routeOf();
  if (!r) return;
  keepDelay(r, ms);
  set({ delay: ms, stale: measuredOtherwise(r) });
}

/** The input that was unplugged, to be offered again when it is back. */
let missing: { name: string; arms: readonly Lane[] } | null = null;
async function listDevices() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices(), outputs = all.filter((d) => d.kind === 'audiooutput' && d.label);
    set({
      devices: all.filter((d) => d.kind === 'audioinput' && d.deviceId).map((d, i) => ({ id: d.deviceId, name: d.label || `Input ${i + 1}` })),
      output: through ?? plainName((outputs.find((d) => d.deviceId === 'default') ?? outputs[0])?.label ?? ''),
    });
  } catch { /* the list stays as it was */ }
}
if (typeof navigator !== 'undefined') navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  if (state.status === 'idle' && !missing) return;
  void listDevices().then(() => {
    // Where a recording lands is worked out from the delay, so it stays as it was until that is over.
    if (state.status === 'ready' && !measuring) recall();
    if (!missing || !state.devices.some((d) => plainName(d.name) === missing!.name)) return;
    const { name, arms } = missing;
    missing = null;
    if (state.status === 'idle') say(`${name} is back.`, { label: 'Arm again', run: () => { void open(arms); } });
  });
});

/** The input went away while a recording was being saved. */
let gone = false;
/** The delay of the input is being measured, which listens to the same input. */
let measuring = false;
let opening = 0;
const inSong = (id: string) => !!desk?.api.current().tracks.some((t) => t.id === id && t.kind === 'audio');

/** Open the input for these tracks. `make` adds the track first when it is new: not before it is sure that it can be recorded on. */
async function open(arms: readonly Lane[], make?: () => void): Promise<boolean> {
  const mine = ++opening;
  shut();
  set({ status: 'opening', error: null, refused: null, wanted: null, got: null, silent: false });
  try {
    const next = await Input.open(engine.ensure(), state.device, arms, feed ?? undefined);
    if (mine === opening) await listDevices();
    if (mine === opening) make?.();
    const there = arms.filter((a) => inSong(a.id));
    if (mine !== opening || !there.length) { next.close(); if (mine === opening) set({ status: 'idle', arms: [] }); return false; }
    input = next;
    input.onEnded = () => { void lost(); };
    input.onSilent = (silent) => { set({ silent }); if (silent && state.status === 'recording') say('The input went silent. Another program or a call may have taken it.', undefined, true); };
    input.onChange = () => { if (state.status === 'ready' && !measuring) fit(state.arms); else if (input) set({ got: input.delivered }); };
    missing = null;
    set({ status: 'ready' });
    recall();
    fit(there);
    if (state.remember) input.remember(REMEMBERED);
    warnWireless();
    return true;
  } catch (e) {
    if (mine === opening) set({ status: 'idle', arms: [], error: inputProblem(e, state.device !== null), refused: refusal(e), wanted: arms.find((a) => inSong(a.id))?.id ?? null });
    return false;
  }
}
/** Bring the tracks in line with what the device has. Silence is never recorded from an input that is not there. */
function fit(arms: readonly Lane[]) {
  if (!input) return;
  const got = input.delivered;
  let next = arms;
  if (got.channels < 2) {
    if (arms.length > 1) say(`${got.name || 'This input'} delivers one channel, so only one track can record.`);
    else if (arms.some((a) => a.channels !== 'one')) say(`${got.name || 'This input'} delivers one channel, so Input 1 is used.`);
    next = arms.slice(0, 1).map((a) => ({ ...a, channels: 'one' }));
  }
  input.use(next);
  set({ arms: next, got });
  route();
}

const warned = new Set<string>();
function warnWireless() {
  const names = [input?.name ?? '', state.output], key = names.join('|');
  if (warned.has(key) || !wireless(names, deviceOutput())) return;
  warned.add(key);
  say('This sound goes through Bluetooth, or arrives as late as if it did. You will hear the song and yourself late. Use headphones with a cable to record.', undefined, true);
}

/** The short ways that are in use, by track. */
const paths = new Map<string, MonitorPath>();
function shut() {
  for (const m of paths.values()) m.dispose();
  paths.clear();
  input?.close(); input = null;
}
/** Let the armed tracks be heard as it is chosen, with the effects and levels that the song has now. */
function route() {
  const p = desk?.api.current(), mic = input;
  if (!mic) return;
  const short = p && (state.monitor === 'direct' || (state.monitor === 'effects' && state.lowDelay)) && !measuring;
  for (const [id, m] of paths) if (!short || !state.arms.some((a) => a.id === id)) { mic.monitor(id, null); m.dispose(); paths.delete(id); }
  if (!short) { for (const { id } of state.arms) mic.monitor(id, state.monitor === 'effects' && !measuring ? engine.channelInput(id) : null); return; }
  const all = Object.values(p.strips).flatMap((s) => s.inserts), mix = mixLevels(p), buses = new Set(p.buses.map((b) => b.id));
  // The files of effects are kept for the whole song at once, so all of them are asked for, not only those of this track.
  if (state.monitor === 'effects' && !fxReady(mic.ctx, all)) void prepareFx(mic.ctx, all).then(() => { if (input === mic && fxReady(mic.ctx, all)) route(); }, () => { /* the desk reports it */ });
  for (const { id } of state.arms) {
    const track = p.tracks.find((t) => t.id === id), strip = state.monitor === 'effects' ? p.strips[id] : undefined, silent = !track || mix[id]?.silent;
    let path = paths.get(id);
    if (!path) { path = new MonitorPath(mic.ctx, engine.aside); paths.set(id, path); }
    path.apply({
      inserts: shortChain(strip?.inserts ?? [], mic.ctx.sampleRate).kept,
      trim: (strip?.invert ? -1 : 1) * 10 ** ((strip?.trim ?? 0) / 20), gain: silent ? 0 : track.volume, pan: track?.pan ?? 0,
      sends: (strip?.sends ?? []).filter((s) => buses.has(s.bus)).map((s) => ({ to: engine.channelInput(s.bus), level: silent ? 0 : s.level, pre: s.pre })),
    });
    mic.monitor(id, path.input);
  }
}

/** The song changed: a track that is gone needs no input, and what is heard follows the knobs. */
export function followSong(p: Project) {
  for (const { id } of state.arms) if (!p.tracks.some((t) => t.id === id)) disarm(id);
  if (state.monitor !== 'off') route();
}

async function lost() {
  const was = state.status, name = plainName(input?.name ?? ''), { arms } = state;
  if (was === 'saving') { gone = true; return; }
  if (was === 'recording') { say('The input was disconnected. What was recorded until then is kept.', undefined, true); await stopRecording(); }
  disarm();
  if (name) missing = { name, arms };
  set({ error: 'The input was disconnected.' });
}

let opened: Promise<boolean> | null = null;
const pickOf = (trackId: string): Lane => ({ id: trackId, ...(picks.get(trackId) ?? last) });
/**
 * Let a track listen to the input. The others let go of it, unless it is added to them. When that is refused,
 * a message says why, unless the place that asked shows it.
 */
export async function arm(trackId: string, { add = false, quiet = false }: { add?: boolean; quiet?: boolean } = {}): Promise<boolean> {
  if (state.status === 'recording' || state.status === 'saving' || measuring) return false;
  // The first of two tracks may still be waiting for the browser.
  if (add && state.status === 'opening') await opened;
  if (isArmed(state, trackId) && state.status === 'ready') return true;
  let arms: Lane[] = [pickOf(trackId)];
  if (add && state.status === 'ready' && state.arms.length) {
    const free = CHANNELS.slice(0, 2).find((c) => state.arms.length < 2 && !state.arms.some((a) => a.channels === c)) ?? null;
    if (!free || !state.got || state.got.channels < 2) { say(!free ? 'Two tracks can record at once, one for each input.' : `${state.got?.name || 'This input'} delivers one channel. An interface with two inputs can record two tracks at once.`); return false; }
    // A pair of inputs is given up by the track that had both.
    arms = [...state.arms.map((a) => (a.channels === 'stereo' ? { ...a, channels: 'one' as const } : a)), { ...pickOf(trackId), channels: state.arms[0].channels === 'stereo' ? 'two' : free }];
  }
  // What comes in is heard through the effects of the track, and what is recorded changes it.
  desk?.api.update((p) => unfreeze(p, [trackId]));
  if (input && state.status === 'ready') { fit(arms); return true; }
  opened = open(arms);
  if (await opened) return true;
  if (!quiet) sayWhy();
  return false;
}
/** Nothing is said when it was the user who let go of the track meanwhile. */
const sayWhy = () => { if (state.error) say(state.error, { label: state.refused ? 'How to allow it' : 'Choose input', run: () => desk?.explain?.() }, true); };
/** Let go of the input, for one track or for all. */
export function disarm(trackId?: string) {
  if (state.status === 'recording' || state.status === 'saving') return;
  const rest = trackId === undefined ? [] : state.arms.filter((a) => a.id !== trackId);
  if (trackId !== undefined && rest.length === state.arms.length) return;
  if (rest.length && input) { fit(rest); return; }
  opening++;
  shut();
  set({ status: 'idle', arms: [], got: null, silent: false });
}
export function setInput(patch: Partial<Settings>) {
  const device = patch.device !== undefined && patch.device !== state.device;
  if (device && (measuring || state.status === 'recording' || state.status === 'saving')) return;
  set(patch);
  save();
  if (device) { if (state.arms.length) void open(state.arms); return; }
  if (patch.remember !== undefined) input?.remember(patch.remember ? REMEMBERED : 0);
  if (patch.monitor !== undefined || patch.lowDelay !== undefined) route();
}
/** Which channel a track takes, and how much louder it is made. */
export function setLane(trackId: string, patch: Partial<Choice>) {
  if (patch.channels !== undefined && (measuring || state.status === 'recording' || state.status === 'saving')) return;
  const next = { ...pickFrom(state.arms.find((a) => a.id === trackId) ?? pickOf(trackId)), ...patch };
  picks.delete(trackId); picks.set(trackId, next);
  last = next;
  save();
  if (!input) return;
  const arms = state.arms.map((a) => (a.id === trackId ? { ...a, ...next } : a));
  if (patch.channels !== undefined) fit(arms); else { input.use(arms); set({ arms }); }
}

// ---------- one recording ----------

const MAX_SECONDS = 45 * 60;
/** One track of a recording, with its own file and its own place on the disk. */
interface Part { take: TakeInfo; pending: Kept[] }
interface Running { parts: Part[]; trackIds: string[]; song: string; rate: number; punch: { start: number; end: number } | null; latency: number; chunk: number; writes: Promise<void>; full: boolean; begun: boolean; unlock: () => void; limit: number; /** Where the playhead was. */ at: number; /** It began while the song was playing. */ live: Taking | null }
let run: Running | null = null;
/** Peaks of the recording so far, for drawing it while it grows. `time` is on the audio clock, as heard. */
const livePeaks = new Map<string, { time: number; peak: number }[]>();
export const peaksOf = (trackId: string): readonly { time: number; peak: number }[] => livePeaks.get(trackId) ?? [];

const takeName = (p: Project, trackId: string) => {
  const track = p.tracks.find((t) => t.id === trackId)?.name ?? 'Recording', taken = new Set(p.clips.map((c) => c.name));
  for (let n = 1; ; n++) if (![...taken].some((x) => x === `${track} ${n}` || x.startsWith(`${track} ${n} `))) return `${track} ${n}`;
};
const chunkKey = (take: string, n: number) => `${take}:${String(n).padStart(6, '0')}`;
interface Chunk { frame: number; channels: Float32Array[] }

/** Write what has arrived to the disk, so that a crash loses a second at most. */
function persist(r: Running) {
  const due = r.parts.filter((x) => x.pending.length);
  if (!due.length || r.full) { for (const x of r.parts) x.pending = []; return; }
  // With the place in the song, which only the running engine knows.
  const place = r.begun && run === r ? { legs: engine.journey.map(({ time, tick }) => ({ time, tick })), latency: roundTrip(), punch: r.punch } : null, rows: Parameters<typeof writeAudio>[0][number][] = [];
  for (const x of due) {
    const b = joinBlocks(x.pending, r.rate), row: Chunk = { frame: Math.round(b.from * r.rate), channels: b.channels };
    x.pending = [];
    if (place) rows.push(['takes', x.take.id, { ...x.take, ...place } satisfies TakeInfo]);
    rows.push(['chunks', chunkKey(x.take.id, r.chunk), row]);
  }
  r.chunk++;
  r.writes = r.writes.then(() => writeAudio(rows)).catch(() => spill(r));
}
/** Nothing more of this recording reaches the disk. */
function spill(r: Running) {
  if (!r.full) say('The disk is full or cannot be written to. This recording goes on in memory only: stop soon, and make room.', undefined, true);
  r.full = true;
}

const lockName = (take: string) => `sw4-take-${take}`;
/** Marks the take as being recorded, so that another tab does not mistake it for one left by a crash. */
function hold(take: string): () => void {
  let free = () => {};
  if (navigator.locks) void navigator.locks.request(lockName(take), () => new Promise<void>((ok) => { free = ok; }));
  return () => free();
}

/** The track that was added to record on. Together with its first recording it is one step. */
let made: { track: Track; after: Project } | null = null;

/** Arm the audio track that is chosen or was prepared, or a new one. False when that failed. */
export async function openMicrophone(): Promise<boolean> {
  if (!desk) return false;
  const { api } = desk, p = api.current(), there = trackToRecord(p, getUi().trackId);
  if (there) return arm(there, { quiet: true });
  if (p.tracks.length >= LIMITS.tracks) { say(`A song can have ${LIMITS.tracks} tracks. Delete one to record on a new one.`); return false; }
  const names = new Set(p.tracks.map((t) => t.name));
  let name = 'Recording';
  for (let n = 2; names.has(name); n++) name = `Recording ${n}`;
  const t = newAudioTrack(name);
  return open([pickOf(t.id)], () => { made = { track: t, after: api.update((prev) => addTrack(prev, t)) }; setUi({ trackId: t.id }); });
}

/** Start recording on the armed tracks, on the audio track that is chosen or was prepared, or on a new one. */
export async function startRecording(): Promise<void> {
  if (!desk || state.status === 'recording' || state.status === 'saving' || state.status === 'opening') return;
  const { api } = desk;
  if (measuring) { say('The delay is being measured. Record when it is done.'); return; }
  unsay();
  let p = api.current();
  const region = getUi().loopRegion, punch = state.punch && region ? region : null, at = engine.tick;
  const ready = state.status === 'ready' && !!input && state.arms.length > 0 && state.arms.every((a) => inSong(a.id));
  // With the track armed, recording begins where the song is. Otherwise the input has to be opened first.
  const live = engine.playing && ready && !audition.get() && (!punch || at < punch.start);
  if (live) input!.keep(); else if (engine.playing) desk.halt();
  if (!ready) {
    if (!(await openMicrophone())) { sayWhy(); return; }
    p = api.current();
  }
  const mic = input!, arms = state.arms, trackIds = arms.map((a) => a.id);
  if (!trackIds.includes(getUi().trackId ?? '')) setUi({ trackId: trackIds[0] });
  const roomy = storageRoom().catch(() => null).then((room) => { if (room && room.quota - room.used < 60 * 2 ** 20) say('There is little room left on this device. A long recording may not fit.', undefined, true); });
  if (!live) await roomy;
  // The input may have been unplugged, or let go of, while the disk was looked at.
  if (run || input !== mic || state.arms !== arms || state.status !== 'ready') return;
  void keepStorage();

  // Punching in needs a run-up.
  const from = punch && at >= punch.start ? Math.max(0, punch.start - barTicks(metreAt(layoutSong(p).metres, punch.start - 1).ts)) : at, rate = mic.ctx.sampleRate, started = Date.now();
  const parts = arms.map((a): Part => ({ take: { id: uid() + uid(), name: takeName(p, a.id), sampleRate: rate, channels: a.channels === 'stereo' ? 2 : 1, started, songId: p.id, trackId: a.id, start: from, skip: 0 }, pending: [] }));
  const free = parts.map((x) => hold(x.take.id)), byTrack = new Map(parts.map((x) => [x.take.trackId, x]));
  const r: Running = { parts, trackIds, song: p.id, rate, punch, latency: 0, chunk: 0, writes: Promise.resolve(), full: false, begun: false, unlock: () => free.forEach((f) => f()), limit: 0, at, live: null };
  run = r;
  livePeaks.clear();
  for (const id of trackIds) livePeaks.set(id, []);
  let since = 0;
  mic.onBlock = (lane, b) => {
    livePeaks.get(lane)?.push({ time: b.frame / rate - r.latency, peak: b.peak });
    byTrack.get(lane)?.pending.push(b);
    // Counted once for all tracks, and written when the last of them has its part of this block.
    if (lane !== trackIds[trackIds.length - 1]) return;
    since += b.channels[0].length;
    if (since >= rate) { since = 0; persist(r); }
  };
  r.writes = writeAudio(parts.map((x) => ['takes', x.take.id, x.take])).catch(() => spill(r));
  set({ status: 'recording', error: null });
  // Going round makes a take of each round, which is only wanted when a region was chosen for it.
  const taking: Taking = { trackIds, from: punch?.start ?? from, to: punch?.end ?? Infinity, loop: !punch && !!region };
  if (live) { api.update((x) => unfreeze(x, trackIds)); r.live = taking; r.latency = roundTrip(); desk.join(taking); } else mic.keep();
  const begun = live || await desk.begin(from, taking).catch(() => false);
  if (run !== r) return;
  if (begun) r.begun = true;
  if (!begun) { await discard(r); say('Recording did not start, and nothing was recorded. Press Record to try again.', undefined, true); return; }
  // Good enough for drawing. A device that has just started does not know its delay yet, so placing asks again.
  r.latency = roundTrip();
  warnWireless();
  r.limit = window.setTimeout(() => { say(`Recording stopped after ${MAX_SECONDS / 60} minutes, the longest this browser can hold.`, undefined, true); void stopRecording(); }, MAX_SECONDS * 1000);
}

/** Forget the copies on the disk of these parts, and let go of the recording. */
async function clear(r: Running, parts: readonly Part[] = r.parts) {
  clearTimeout(r.limit);
  await r.writes;
  if (parts.length) await dropAudio(parts.flatMap((x) => [['takes', x.take.id] as ['takes', string], ...Array.from({ length: r.chunk }, (_, i): ['chunks', string] => ['chunks', chunkKey(x.take.id, i)])])).catch(() => { /* offered as a recovered take next time */ });
  r.unlock();
}
async function discard(r: Running) {
  run = null;
  if (input) { input.onBlock = null; await input.take(); }
  await clear(r);
  set({ status: input ? 'ready' : 'idle' });
}
/** Throw the recording away. */
export async function cancelRecording(): Promise<void> {
  const r = run;
  if (!r || state.status !== 'recording') return;
  desk?.halt();
  await discard(r);
  say('Recording discarded.');
}

const wav = async (c: Captured) => (await encodeWav(c.channels, c.sampleRate, 24)).arrayBuffer();

async function saveAsFile(pcm: Captured, name: string) {
  const [{ FILE_KINDS }, { saveFile }] = await Promise.all([import('../features/io/fileNames'), import('../features/io/saveFile')]);
  const outcome = await saveFile(new Blob([await wav(pcm)], { type: 'audio/wav' }), name, FILE_KINDS.wav);
  if (outcome !== 'cancelled') say(`Recording ${outcome}.`);
}
const listed = (names: readonly string[]) => names.join(' and ');

/** What Record does while recording: a recording that began in the playing song ends without stopping it. */
export const finishRecording = () => stopRecording(!!run?.live && engine.playing);
/** Stop, store the files and put them on the timeline, all in one step. One undo takes them off again; the files stay. */
export async function stopRecording(playOn = false): Promise<void> {
  const r = run;
  if (!r || !desk || !input || state.status !== 'recording') return;
  const { api } = desk;
  // Stopped while sounds were still loading: nothing has played, and there is no place in the song for it.
  if (!r.begun) { desk.halt(); await discard(r); say('Recording had not started yet, and nothing was recorded.'); return; }
  run = null;
  set({ status: 'saving' });
  r.latency = roundTrip();
  const legs = [...engine.journey], until = engine.ctx!.currentTime - engine.outputLatency, exact = !!(r.punch || r.live);
  // What was there before is heard again from here on.
  if (playOn && r.live) desk.join({ ...r.live, to: Math.min(r.live.to, Math.max(r.live.from + 1, engine.tick)) }); else desk.halt();
  // What was sung just before the button was pressed is still on its way in.
  await new Promise((ok) => { setTimeout(ok, Math.min(800, r.latency * 1000 + 40)); });
  const mic = input, clipped = new Set(r.trackIds.map((id) => mic.level(id).clipped));
  const caught = await mic.take();
  mic.onBlock = null;
  // The last second is written now, and stays on the disk for as long as it is in no file.
  persist(r);
  const kept: { part: Part; clips: AudioClip[]; lost: number }[] = [], empty: Part[] = [], failed: Part[] = [];
  for (const part of r.parts) {
    const { take } = part, pcm = caught.get(take.trackId);
    if (!pcm?.channels.length) { empty.push(part); continue; }
    try {
      const { info } = await importAudio(await wav(pcm), `${take.name}.wav`, 'audio/wav', 'recording');
      const clips = clipsFrom({ trackId: take.trackId, name: take.name, asset: info.id, legs, until, from: pcm.from, seconds: pcm.channels[0].length / pcm.sampleRate, latency: r.latency, punch: r.punch });
      kept.push({ part, clips, lost: lostIn(pcm.gaps, clips) });
    } catch (e) {
      await r.writes;
      failed.push(part);
      // What came after the disk was full is only in memory: a file is the way out.
      say(`${r.parts.length > 1 ? take.name : 'The recording'} could not be saved. ${e instanceof Error ? e.message : ''} ${r.full ? 'It is only in memory: save it as a file before you close this page.' : 'It will be offered again when StageWrite is opened next.'}`,
        { label: 'Save as file', run: () => { void saveAsFile(pcm, take.name).catch(() => say('The file could not be written.', undefined, true)); } }, true);
    }
  }
  if (empty.length === r.parts.length) say('No sound arrived from the input.', undefined, true);
  if (kept.length) try { place(api, r, kept, exact, clipped); } catch { say('The recording is stored in My Sounds, but it could not be placed.', undefined, true); }
  livePeaks.clear();
  await clear(r, r.parts.filter((x) => !failed.includes(x)));
  set({ status: 'ready' });
  // Ready to sing it again.
  if (playOn && engine.playing) desk.leave(); else if (!engine.playing && api.current().id === r.song) engine.seek(r.at);
  if (gone) { gone = false; await lost(); } else followSong(api.current());
}
/** What is heard of new recordings: themselves, or the parts of them where they were joined with older takes. */
const heardOf = (p: Project, made: readonly AudioClip[][]) => new Set(made.flatMap((clips) => { const c = clips.find((x) => !x.mute)!, now = p.clips.find((x) => x.id === c.id); return (now?.takes ? p.clips.find((x) => x.takes === now.takes && !isWaiting(x) && x.asset === c.asset && x.start === c.start)?.id : null) ?? c.id; }));
/** Put what was recorded on its tracks, as one step. */
function place(api: ProjectApi, r: Running, kept: readonly { part: Part; clips: AudioClip[]; lost: number }[], exact: boolean, clipped: ReadonlySet<'device' | 'gain' | null>) {
  const p = api.current(), names = (of: typeof kept) => listed(of.map((k) => k.part.take.name));
  const homeless = kept.filter((k) => p.id !== r.song || !p.tracks.some((t) => t.id === k.part.take.trackId)), home = kept.filter((k) => !homeless.includes(k)), there = home.filter((k) => k.clips.length);
  if (homeless.length) say(`${names(homeless)} ${homeless.length > 1 ? 'are' : 'is'} stored in My Sounds. ${homeless.length > 1 ? 'Their tracks are' : 'Its track is'} not in the open song.`, undefined, true);
  if (home.length && !there.length) { say(r.punch ? 'Nothing was recorded: playback did not reach the loop region.' : 'The recording was too short to keep.'); return; }
  if (!there.length) return;
  // All or none, so that what belongs together is not torn apart.
  const all = (x: Project) => { let next = x; for (const k of there) { const more = addRecording(next, k.clips, exact); if (more === next) return x; next = more; } return next; };
  if (all(p) === p) { say(`${names(there)} ${there.length > 1 ? 'are' : 'is'} stored in My Sounds. The song holds no more regions.`, undefined, true); return; }
  const added = made && there.some((k) => k.part.take.trackId === made!.track.id) ? made : null;
  if (added) made = null;
  if (added && api.undoIfLatest(added.after)) api.update((x) => all(addTrack(x, added.track))); else api.update(all);
  setUi({ clipIds: heardOf(api.current(), there.map((k) => k.clips)), trackId: there[0].part.take.trackId });
  const heard = Math.max(...there.map((k) => k.clips.find((c) => !c.mute)!.length));
  announce(`Recording stopped. ${names(there)} kept, ${heard.toFixed(1)} seconds`);
  const again = there.find((k) => lanesOf(api.current(), api.current().clips.find((c) => c.id === k.clips[0].id)?.takes ?? null).length === 2)?.part.take.trackId;
  if (again) say('Both takes are kept. Drag across the parts that you want to hear.', { label: 'Show takes', run: () => { showTakes(again, true); } });
  const level = { label: 'Set the level', run: () => desk?.explain?.() }, lostMs = Math.round(Math.max(...there.map((k) => k.lost)) * 1000);
  if (lostMs > 2) say(`The browser could not keep up and lost ${lostMs} ms of sound. Close other tabs before the next take.`, undefined, true);
  if (clipped.has('device')) say('Too loud, so it is distorted. Turn the microphone or interface down and record again.', level);
  else if (clipped.has('gain')) say('Too loud, so it is distorted. Turn the gain of the input down and record again.', level);
}

// ---------- what was just played ----------

const REMEMBERED = 60;
/** Somebody who stops the song and then keeps what was played along with it means that, for this many seconds. */
const JUST_NOW = 10;
let sounding = false, ended: { legs: Leg[]; until: number; latency: number } | null = null;
engine.subscribe(() => { if (engine.playing) { sounding = true; return; } if (!sounding) return; sounding = false; if (state.remember && engine.ctx) { const latency = engine.outputLatency; ended = { legs: [...engine.journey], until: engine.ctx.currentTime - latency, latency: latency + inputDelay() }; } });
/** Where the first sound is, with a moment before it. */
function firstSound(c: Captured): number {
  let at = Infinity;
  for (const x of c.channels) { const i = x.findIndex((v) => Math.abs(v) > 0.01); if (i >= 0) at = Math.min(at, i); }
  return Number.isFinite(at) ? Math.max(0, at / c.sampleRate - 0.1) : 0;
}

/** The last minute that the armed tracks heard, for when nobody had pressed Record. Until now it was in memory only. */
export async function keepPast(): Promise<void> {
  const mic = input;
  if (!mic || !desk || state.status !== 'ready' || measuring || !state.remember) return;
  const { api } = desk, p = api.current(), now = mic.ctx.currentTime, tempo = tempoOf(p), head = engine.tick;
  const caught = [...mic.past()].filter(([, c]) => c.channels.length), made: AudioClip[][] = [];
  if (!caught.length) { say('Nothing was heard yet.'); return; }
  const along = engine.playing ? { legs: [...engine.journey], until: now - engine.outputLatency, latency: roundTrip() } : ended && now - ended.until < JUST_NOW && caught.some(([, c]) => c.from < ended!.until) ? ended : null;
  // Along with the song it lands where it was played. Without it, it begins at the playhead with the first sound.
  const begins = Math.min(...caught.map(([, c]) => Math.max(ended?.until ?? 0, c.from + firstSound(c)))), way = along ?? { legs: [{ time: begins, tick: head, tempo }], until: Infinity, latency: 0 };
  set({ status: 'saving' });
  try {
    for (const [trackId, pcm] of caught) {
      const name = takeName(p, trackId), { info } = await importAudio(await wav(pcm), `${name}.wav`, 'audio/wav', 'recording');
      made.push(clipsFrom({ trackId, name, asset: info.id, ...way, from: pcm.from, seconds: pcm.channels[0].length / pcm.sampleRate, punch: null }));
    }
    const all = (x: Project) => made.reduce((y, clips) => addRecording(y, clips), x), there = made.filter((c) => c.length), song = api.current();
    if (song.id !== p.id || !there.length || all(song) === song) say('It is stored in My Sounds, but there is no place for it in the song.', undefined, true);
    else {
      api.update(all);
      const heard = there.map((c) => c.find((x) => !x.mute)!);
      setUi({ clipIds: heardOf(api.current(), there), trackId: heard[0].trackId });
      say(`Kept ${Math.round(Math.max(...heard.map((c) => c.length)))} seconds.`);
    }
  } catch (e) { say(`It could not be kept. ${e instanceof Error ? e.message : ''}`, undefined, true); }
  set({ status: 'ready' });
  if (gone) { gone = false; await lost(); }
}

// ---------- after a crash ----------

/** Recordings that were cut off by a crash or a closed tab. Ones being made in another tab are not among them. */
export async function strandedTakes(): Promise<TakeInfo[]> {
  const takes = await listAudio<TakeInfo>('takes').catch(() => []);
  if (!takes.length) return [];
  const held = new Set((await navigator.locks?.query().catch(() => null))?.held?.map((l) => l.name));
  return takes.filter((t) => !run?.parts.some((x) => x.take.id === t.id) && !held.has(lockName(t.id)));
}
/** Turn what was written of a take into a file in My Sounds. Returns its id, or null when nothing was. */
export async function recoverTake(t: TakeInfo): Promise<string | null> {
  return (await recover(t))?.id ?? null;
}
async function recover(t: TakeInfo): Promise<{ id: string; name: string; from: number; seconds: number } | null> {
  const chunks = await listAudio<Chunk>('chunks', `${t.id}:`), name = `${t.name} (recovered)`;
  let got = null;
  if (chunks.length) {
    const pcm = joinBlocks(chunks, t.sampleRate), { info } = await importAudio(await wav(pcm), `${name}.wav`, 'audio/wav', 'recording');
    got = { id: info.id, name, from: pcm.from, seconds: pcm.channels[0].length / t.sampleRate };
  }
  await dropAudio([['takes', t.id], ...chunks.map((_, i): ['chunks', string] => ['chunks', chunkKey(t.id, i)])]);
  return got;
}
/** Save cut off takes, and put those of the open song back where they were sung, as one step. A track that is gone stays gone: its takes are in My Sounds. */
export async function putBackTakes(takes: readonly TakeInfo[]): Promise<{ saved: number; placed: number }> {
  let saved = 0, placed = 0;
  const key = `recover:${uid()}`;
  for (const t of takes) {
    const got = await recover(t);
    if (!got) continue;
    saved++;
    const api = desk?.api, p = api?.current();
    if (!api || !p || p.id !== t.songId || !t.legs?.length || !p.tracks.some((x) => x.id === t.trackId && x.kind === 'audio')) continue;
    const tempo = tempoOf(p);
    const clips = clipsFrom({ trackId: t.trackId, name: got.name, asset: got.id, legs: t.legs.map((l) => ({ ...l, tempo })), until: Infinity, from: got.from, seconds: got.seconds, latency: t.latency ?? 0, punch: t.punch ?? null });
    if (!clips.length || addRecording(p, clips) === p) continue;
    api.update((prev) => addRecording(unfreeze(prev, [t.trackId]), clips), { key });
    placed++;
  }
  return { saved, placed };
}

/** Measure how late the input is by listening for clicks. Returns milliseconds, or null when they were not heard.
    `to` replaces the speakers in tests. */
export async function measureInput(to?: AudioNode): Promise<number | null> {
  if (!input || measuring || state.status !== 'ready' || !engine.ctx) return null;
  if (engine.playing) desk?.halt();
  measuring = true;
  // Hearing the clicks a second time through the monitor would confuse the measurement.
  route();
  try {
    const mic = input, total = await measureDelay(mic, to);
    if (total === null || input !== mic) return null;
    const ms = Math.round((total - deviceOutput()) * 10000) / 10;
    setDelay(ms);
    return ms;
  } finally { measuring = false; route(); }
}
