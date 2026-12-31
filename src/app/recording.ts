// Recording: which track is armed, which input it listens to, and one recording from start to saved clip.
// Lives outside React, because a recording must survive every redraw and every change of view.
import { unfreeze } from '../state/freeze';
import { useSyncExternalStore } from 'react';
import { importAudio } from '../audio/clips/buffers';
import { engine } from '../audio/engine';
import { CLIP_LEVEL, Input, inputProblem, joinBlocks, type Captured, type InputChannels } from '../audio/record/input';
import type { CaptureBlock } from '../audio/record/capture';
import { measureDelay } from '../audio/record/measure';
import { encodeWav } from '../audio/wav';
import { layoutSong } from '../audio/arrange';
import { metreAt } from '../music/metre';
import { tempoOf } from '../music/tempo';
import { barTicks } from '../music/timing';
import { uid } from '../music/theory';
import { newAudioTrack } from '../state/clips';
import { addRecording, clipsFrom } from '../state/recording';
import { dropAudio, keepStorage, listAudio, storageRoom, writeAudio, type TakeInfo } from '../state/assets';
import { addTrack, LIMITS, type Project, type ProjectApi } from '../state/project';

import { audition } from './audition';
import { getUi, setUi, type ToastFn } from './studio';

export type RecordStatus = 'idle' | 'opening' | 'ready' | 'recording' | 'saving';
export interface RecordState {
  status: RecordStatus;
  /** The audio track that records. */
  armed: string | null;
  error: string | null;
  device: string | null;
  channels: InputChannels;
  gain: number;
  monitor: boolean;
  /** Record only inside the loop region. */
  punch: boolean;
  /** Measured or typed delay of the input in milliseconds, or null to trust the browser. */
  delay: number | null;
  devices: { id: string; name: string }[];
}
type Saved = Pick<RecordState, 'device' | 'channels' | 'gain' | 'monitor' | 'punch' | 'delay'>;

const KEY = 'sw4:input';
const DEFAULTS: Saved = { device: null, channels: 'one', gain: 1, monitor: false, punch: false, delay: null };
function saved(): Saved {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return {
      device: typeof x.device === 'string' ? x.device : null, channels: x.channels === 'two' || x.channels === 'stereo' ? x.channels : 'one',
      gain: typeof x.gain === 'number' && x.gain >= 0 && x.gain <= 8 ? x.gain : 1, monitor: x.monitor === true, punch: x.punch === true,
      delay: typeof x.delay === 'number' && Math.abs(x.delay) <= 1000 ? x.delay : null,
    };
  } catch { return DEFAULTS; }
}

let state: RecordState = { status: 'idle', armed: null, error: null, devices: [], ...saved() };
const listeners = new Set<() => void>();
export const getRecording = () => state;
function set(patch: Partial<RecordState>) { state = { ...state, ...patch }; listeners.forEach((l) => l()); }
export function useRecording<T>(select: (s: RecordState) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => select(state));
}

export interface Desk {
  api: ProjectApi;
  toast: ToastFn;
  /** Start the song for recording, from this tick. False when it could not start. */
  begin: (from: number, record: Taking) => Promise<boolean>;
  /** Record into the song that is playing, without stopping it. What the recording replaces goes silent between the two ticks. */
  join: (record: Taking) => void;
  /** The recording is over and the song plays on as it is now. */
  leave: () => void;
  halt: () => void;
}
interface Taking { trackId: string; from: number; to: number; loop: boolean }
let desk: Desk | null = null;
export const connectRecorder = (d: Desk) => { desk = d; };

let input: Input | null = null;
/** Injected instead of a device by tests and by nothing else. */
let feed: MediaStream | null = null;
export const feedRecorder = (s: MediaStream | null) => { feed = s; };

export const inputLevel = () => ({ level: input?.level ?? 0, clipped: (input?.top ?? 0) >= CLIP_LEVEL });
export const clearClip = () => { if (input) input.top = 0; };
/** Seconds between a sound being due and its echo from a player arriving in the recording. */
export const roundTrip = () => engine.outputLatency + (state.delay !== null ? state.delay / 1000 : input?.latency ?? 0);

async function listDevices() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    set({ devices: all.filter((d) => d.kind === 'audioinput' && d.deviceId).map((d, i) => ({ id: d.deviceId, name: d.label || `Input ${i + 1}` })) });
  } catch { /* the list stays as it was */ }
}
if (typeof navigator !== 'undefined') navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (state.status !== 'idle') void listDevices(); });

/** The input went away while a recording was being saved. */
let gone = false;
/** The delay of the input is being measured, which listens to the same input. */
let measuring = false;
let opening = 0;
async function open(): Promise<boolean> {
  const mine = ++opening;
  input?.close(); input = null;
  set({ status: 'opening', error: null });
  try {
    const next = await Input.open(engine.ensure(), { device: state.device, channels: state.channels, gain: state.gain }, feed ?? undefined);
    if (mine !== opening || !state.armed) { next.close(); return false; }
    input = next;
    input.onEnded = () => { void lost(); };
    route();
    set({ status: 'ready' });
    void listDevices();
    return true;
  } catch (e) {
    if (mine === opening) set({ status: 'idle', armed: null, error: inputProblem(e) });
    return false;
  }
}
const route = () => input?.monitor(state.monitor && state.armed ? engine.channelInput(state.armed) : null);

async function lost() {
  const was = state.status;
  if (was === 'saving') { gone = true; return; }
  if (was === 'recording') { desk?.toast('The input was disconnected. What was recorded until then is kept.', undefined, true); await stopRecording(); }
  disarm();
  set({ error: 'The input was disconnected.' });
}

export async function arm(trackId: string): Promise<boolean> {
  if (state.status === 'recording' || state.status === 'saving') return false;
  // What comes in is heard through the effects of the track, and what is recorded changes it.
  desk?.api.update((p) => unfreeze(p, [trackId]));
  set({ armed: trackId });
  if (input && state.status === 'ready') { route(); return true; }
  return open();
}
export function disarm() {
  if (state.status === 'recording' || state.status === 'saving') return;
  opening++;
  input?.close(); input = null;
  set({ status: 'idle', armed: null });
}
export function setInput(patch: Partial<Saved>) {
  const device = (patch.device !== undefined && patch.device !== state.device) || (patch.channels !== undefined && patch.channels !== state.channels);
  if (device && (measuring || state.status === 'recording' || state.status === 'saving')) return;
  // A measured delay belongs to the device it was measured on.
  set({ ...patch, ...(patch.device !== undefined && patch.device !== state.device && patch.delay === undefined ? { delay: null } : {}) });
  try { const { device: d, channels, gain, monitor, punch, delay } = state; localStorage.setItem(KEY, JSON.stringify({ device: d, channels, gain, monitor, punch, delay } satisfies Saved)); } catch { /* kept until the page closes */ }
  if (device && state.armed) { void open(); return; }
  if (patch.gain !== undefined && input) input.gain = patch.gain;
  if (patch.monitor !== undefined) route();
}

// ---------- one recording ----------

const MAX_SECONDS = 45 * 60;
interface Running { take: TakeInfo; name: string; punch: { start: number; end: number } | null; latency: number; chunk: number; pending: CaptureBlock[]; writes: Promise<void>; full: boolean; begun: boolean; unlock: () => void; limit: number; /** Where the playhead was. */ at: number; /** It began while the song was playing. */ live: Taking | null }
let run: Running | null = null;
/** Peaks of the recording so far, for drawing it while it grows. `time` is on the audio clock, as heard. */
export const livePeaks: { time: number; peak: number }[] = [];

const takeName = (p: Project, trackId: string) => {
  const track = p.tracks.find((t) => t.id === trackId)?.name ?? 'Recording', taken = new Set(p.clips.map((c) => c.name));
  for (let n = 1; ; n++) if (![...taken].some((x) => x === `${track} ${n}` || x.startsWith(`${track} ${n} `))) return `${track} ${n}`;
};
const chunkKey = (take: string, n: number) => `${take}:${String(n).padStart(6, '0')}`;
interface Chunk { frame: number; channels: Float32Array[] }

/** Write what has arrived to the disk, so that a crash loses a second at most. */
function persist(r: Running) {
  if (!r.pending.length || r.full) { r.pending = []; return; }
  const b = joinBlocks(r.pending, r.take.sampleRate);
  r.pending = [];
  const row: Chunk = { frame: Math.round(b.from * r.take.sampleRate), channels: b.channels }, key = chunkKey(r.take.id, r.chunk++);
  // With the place in the song, which only the running engine knows.
  const take: TakeInfo = r.begun && run === r ? { ...r.take, legs: engine.journey.map(({ time, tick }) => ({ time, tick })), latency: roundTrip(), punch: r.punch } : r.take;
  r.writes = r.writes.then(() => writeAudio(take === r.take ? [['chunks', key, row]] : [['takes', take.id, take], ['chunks', key, row]])).catch(() => spill(r));
}
/** Nothing more of this recording reaches the disk. */
function spill(r: Running) {
  if (!r.full) desk?.toast('The disk is full or cannot be written to. This recording goes on in memory only: stop soon, and make room.', undefined, true);
  r.full = true;
}

const lockName = (take: string) => `sw4-take-${take}`;
/** Marks the take as being recorded, so that another tab does not mistake it for one left by a crash. */
function hold(take: string): () => void {
  let free = () => {};
  if (navigator.locks) void navigator.locks.request(lockName(take), () => new Promise<void>((ok) => { free = ok; }));
  return () => free();
}

/** An audio track that was prepared and has nothing on it yet, best one with effects. */
export const emptyInput = (p: Project) => {
  const free = p.tracks.filter((t) => t.kind === 'audio' && !p.clips.some((c) => c.trackId === t.id));
  return free.find((t) => p.strips[t.id]?.inserts.length) ?? free[0];
};
/** Start recording on the armed track, on the selected audio track, on an empty one, or on a new one. */
export async function startRecording(): Promise<void> {
  if (!desk || state.status === 'recording' || state.status === 'saving' || state.status === 'opening') return;
  const { api, toast } = desk;
  if (measuring) { toast('The delay is being measured. Record when it is done.'); return; }
  let p = api.current();
  const region = getUi().loopRegion, punch = state.punch && region ? region : null, at = engine.tick;
  // With the track armed, recording begins where the song is. Otherwise the input has to be opened first.
  const live = engine.playing && state.status === 'ready' && !!input && !audition.get() && p.tracks.some((t) => t.id === state.armed && t.kind === 'audio') && (!punch || at < punch.start);
  if (live) input!.keep(); else if (engine.playing) desk.halt();
  let trackId = p.tracks.find((t) => t.id === state.armed && t.kind === 'audio')?.id ?? p.tracks.find((t) => t.id === getUi().trackId && t.kind === 'audio')?.id ?? emptyInput(p)?.id;
  if (!trackId) {
    if (p.tracks.length >= LIMITS.tracks) { toast(`A song can have ${LIMITS.tracks} tracks. Delete one to record on a new one.`); return; }
    const names = new Set(p.tracks.map((t) => t.name));
    let name = 'Recording';
    for (let n = 2; names.has(name); n++) name = `Recording ${n}`;
    const t = newAudioTrack(name);
    api.update((prev) => addTrack(prev, t));
    trackId = t.id;
    p = api.current();
  }
  setUi({ trackId });
  if (!live && !(await arm(trackId)) || !input) { if (state.error) toast(state.error, undefined, true); return; }
  const roomy = storageRoom().catch(() => null).then((room) => { if (room && room.quota - room.used < 60 * 2 ** 20) toast('There is little room left on this device. A long recording may not fit.', undefined, true); });
  if (!live) await roomy;
  void keepStorage();

  // Punching in needs a run-up.
  const from = punch && at >= punch.start ? Math.max(0, punch.start - barTicks(metreAt(layoutSong(p).metres, punch.start - 1).ts)) : at;
  const take: TakeInfo = { id: uid() + uid(), name: takeName(p, trackId), sampleRate: input.ctx.sampleRate, channels: state.channels === 'stereo' ? 2 : 1, started: Date.now(), songId: p.id, trackId, start: from, skip: 0 };
  const r: Running = { take, name: take.name, punch, latency: 0, chunk: 0, pending: [], writes: Promise.resolve(), full: false, begun: false, unlock: hold(take.id), limit: 0, at, live: null };
  run = r;
  livePeaks.length = 0;
  let since = 0;
  input.onBlock = (b) => {
    livePeaks.push({ time: b.frame / take.sampleRate - r.latency, peak: b.peak });
    r.pending.push(b);
    since += b.channels[0].length;
    if (since >= take.sampleRate) { since = 0; persist(r); }
  };
  r.writes = writeAudio([['takes', take.id, take]]).catch(() => spill(r));
  set({ status: 'recording', error: null });
  // Going round makes a take of each round, which is only wanted when a region was chosen for it.
  const taking: Taking = { trackId, from: punch?.start ?? from, to: punch?.end ?? Infinity, loop: !punch && !!region };
  if (live) { api.update((x) => unfreeze(x, [trackId])); r.live = taking; r.latency = roundTrip(); desk.join(taking); } else input.keep();
  const started = live || await desk.begin(from, taking).catch(() => false);
  if (run !== r) return;
  if (started) r.begun = true;
  if (!started) { await discard(r); toast('Recording did not start, and nothing was recorded. Press Record to try again.', undefined, true); return; }
  // Good enough for drawing. A device that has just started does not know its delay yet, so placing asks again.
  r.latency = roundTrip();
  r.limit = window.setTimeout(() => { toast(`Recording stopped after ${MAX_SECONDS / 60} minutes, the longest this browser can hold.`, undefined, true); void stopRecording(); }, MAX_SECONDS * 1000);
}

async function clear(r: Running) {
  clearTimeout(r.limit);
  await r.writes;
  await dropAudio([['takes', r.take.id], ...Array.from({ length: r.chunk }, (_, i): ['chunks', string] => ['chunks', chunkKey(r.take.id, i)])]).catch(() => { /* offered as a recovered take next time */ });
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
  desk?.toast('Recording discarded.');
}

const wav = async (c: Captured) => (await encodeWav(c.channels, c.sampleRate, 24)).arrayBuffer();

async function saveAsFile(pcm: Captured, name: string) {
  const { FILE_KINDS, saveFile } = await import('../features/io/saveFile');
  await saveFile(new Blob([await wav(pcm)], { type: 'audio/wav' }), `${name}.wav`, FILE_KINDS.wav);
}

/** What Record does while recording: a recording that began in the playing song ends without stopping it. */
export const finishRecording = () => stopRecording(!!run?.live && engine.playing);
/** Stop, store the file and put it on the timeline. One undo takes it off again; the file stays. */
export async function stopRecording(playOn = false): Promise<void> {
  const r = run;
  if (!r || !desk || !input || state.status !== 'recording') return;
  const { api, toast } = desk;
  // Stopped while sounds were still loading: nothing has played, and there is no place in the song for it.
  if (!r.begun) { desk.halt(); await discard(r); toast('Recording had not started yet, and nothing was recorded.'); return; }
  run = null;
  set({ status: 'saving' });
  r.latency = roundTrip();
  const legs = [...engine.journey], until = engine.ctx!.currentTime - engine.outputLatency, reach = r.punch || r.live ? 0 : engine.round?.end ?? Infinity;
  // What was there before is heard again from here on.
  if (playOn && r.live) desk.join({ ...r.live, to: Math.min(r.live.to, Math.max(r.live.from + 1, engine.tick)) }); else desk.halt();
  // What was sung just before the button was pressed is still on its way in.
  await new Promise((ok) => { setTimeout(ok, Math.min(800, r.latency * 1000 + 40)); });
  const mic = input, clipped = mic.top >= CLIP_LEVEL;
  const pcm = await mic.take();
  mic.onBlock = null;
  let kept = false;
  try {
    if (!pcm.channels.length) throw new Error('No sound arrived from the input.');
    const seconds = pcm.channels[0].length / pcm.sampleRate;
    const { info } = await importAudio(await wav(pcm), `${r.name}.wav`, 'audio/wav', 'recording');
    kept = true;
    const clips = clipsFrom({ trackId: r.take.trackId, name: r.name, asset: info.id, legs, until, from: pcm.from, seconds, latency: r.latency, punch: r.punch });
    const p = api.current();
    if (p.id !== r.take.songId || !p.tracks.some((t) => t.id === r.take.trackId)) toast(`${r.name} is stored in My Sounds. Its track is not in the open song.`, undefined, true);
    else if (!clips.length) toast(r.punch ? 'Nothing was recorded: playback did not reach the loop region.' : 'The recording was too short to keep.');
    else if (addRecording(p, clips, reach) === p) toast(`${r.name} is stored in My Sounds. The song holds no more regions.`, undefined, true);
    else {
      api.update((prev) => addRecording(prev, clips, reach));
      setUi({ clipIds: new Set([clips.find((c) => !c.mute)!.id]), trackId: r.take.trackId });
      if (pcm.lost > 0.002) toast(`The browser could not keep up and lost ${Math.round(pcm.lost * 1000)} ms of sound. Close other tabs before the next take.`, undefined, true);
      else if (clipped) toast('The input was too loud and is distorted. Turn it down and record again.', undefined, true);
    }
  } catch (e) {
    const why = e instanceof Error ? e.message : '';
    // The last second is written now. What came after the disk was full is only in memory: a file is the way out.
    persist(r);
    await r.writes;
    if (kept) toast('The recording is stored in My Sounds, but it could not be placed.', undefined, true);
    else if (!pcm.channels.length) toast(why, undefined, true);
    else toast(`The recording could not be saved. ${why} ${r.full ? 'It is only in memory: save it as a file before you close this page.' : 'It will be offered again when StageWrite is opened next.'}`,
      { label: 'Save as file', run: () => { void saveAsFile(pcm, r.name).catch(() => toast('The file could not be written.', undefined, true)); } }, true);
  }
  livePeaks.length = 0;
  if (kept || !pcm.channels.length) await clear(r); else { clearTimeout(r.limit); await r.writes; r.unlock(); }
  set({ status: 'ready' });
  // Ready to sing it again.
  if (playOn && engine.playing) desk.leave(); else if (!engine.playing && api.current().id === r.take.songId) engine.seek(r.at);
  if (gone) { gone = false; disarm(); set({ error: 'The input was disconnected.' }); }
}

// ---------- after a crash ----------

/** Recordings that were cut off by a crash or a closed tab. Ones being made in another tab are not among them. */
export async function strandedTakes(): Promise<TakeInfo[]> {
  const takes = await listAudio<TakeInfo>('takes').catch(() => []);
  if (!takes.length) return [];
  const held = new Set((await navigator.locks?.query().catch(() => null))?.held?.map((l) => l.name));
  return takes.filter((t) => t.id !== run?.take.id && !held.has(lockName(t.id)));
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
  const monitored = state.monitor;
  // Hearing the clicks a second time through the monitor would confuse the measurement.
  input.monitor(null);
  measuring = true;
  try {
    const total = await measureDelay(input, to);
    measuring = false;
    if (total === null) return null;
    const ctx = engine.ctx, ms = Math.round((total - (ctx.outputLatency || ctx.baseLatency || 0)) * 10000) / 10;
    setInput({ delay: ms });
    return ms;
  } finally { measuring = false; if (monitored) route(); }
}
