// Gets recordings of the library ready: only the ones that a song plays, and only as much of each as is heard.
// What a song or an export plays is pinned, so that nothing loaded meanwhile can push it out.
// Each recording is also made anew for every pitch it is played at, because browsers do that badly while they play. An
// export waits for these, playback uses the ones that are ready.
import type { Patch } from '../../state/daw';
import type { PerformedNote } from '../performance/types';
import type { TempoMap } from '../../music/tempo';
import { infoOf } from './catalogue';
import { CONTROL } from '../../state/schema';
import { BEND_RANGE, type Moves } from '../controls';
import { make, WORKERS } from './make';
import { lengthAfter } from './resample';
import { warmResonance } from './resonance';
import { pick, speedOf, type Ask } from './select';
import type { LibraryFile, LibraryInfo, LibraryZone } from './types';
import { liveTier, soundBudget } from '../quality';
import { decode } from '../clips/buffers';

/** Folder of an instrument. */
export const folderOf = (set: string) => `${import.meta.env.BASE_URL}samples/lib/${set}@${infoOf(set)?.rev ?? 1}/`;
const FETCH_TIMEOUT_MS = 30_000, AT_ONCE = 8, RETRY_AFTER_MS = 4_000;
export type Tier = 1 | 2 | 3;

// ---------- which recording answers to what ----------

const zones = new Map<string, readonly LibraryZone[]>(), asking = new Map<string, Promise<readonly LibraryZone[] | null>>();
/** The list of recordings of an instrument, if it is here already. */
export const zonesOf = (set: string): readonly LibraryZone[] | undefined => zones.get(set);
export function loadZones(set: string): Promise<readonly LibraryZone[] | null> {
  const here = zones.get(set);
  if (here) return Promise.resolve(here);
  let p = asking.get(set);
  if (!p) asking.set(set, p = fetch(`${folderOf(set)}zones.json`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }).then(async (r) => {
    if (!r.ok) throw new Error(set);
    const file = await r.json() as LibraryFile;
    zones.set(set, file.zones);
    return file.zones;
  }).catch(() => null).finally(() => asking.delete(set)));
  return p;
}
/** For tests: an instrument whose list does not have to be fetched. */
export function giveZones(set: string, list: readonly LibraryZone[]) { zones.set(set, list); return () => { zones.delete(set); }; }

// ---------- decoded sound ----------

interface Held { buffer: AudioBuffer; /** The whole recording is here, and not only its beginning. */ whole: boolean; /** In seconds, of one that was made for a pitch. */ loop?: readonly [number, number] | null }
const held = new Map<string, Held>(), pins = new Map<object, ReadonlySet<string>>(), failedAt = new Map<string, number>();
const keyOf = (set: string, file: string, rate: number) => `${rate}|${set}/${file}`;
/** Of the recording as it was made for one pitch. */
const madeKey = (set: string, file: string, rate: number, speed: number) => `${keyOf(set, file, rate)}~${Math.round(Math.log2(speed) * 12000)}`;
const size = (b: AudioBuffer) => b.length * b.numberOfChannels * 4;
let total = 0;

const isPinned = (key: string) => { for (const p of pins.values()) if (p.has(key)) return true; return false; };
function put(key: string, h: Held) {
  const was = held.get(key);
  if (was) { total -= size(was.buffer); held.delete(key); }
  held.set(key, h);
  total += size(h.buffer);
  tidy();
}
function tidy() {
  const budget = soundBudget();
  if (total > budget) for (const [k, x] of held) { if (total <= budget) break; if (isPinned(k)) continue; held.delete(k); total -= size(x.buffer); }
}
/** Hold on to what `owner` plays until it asks for something else or lets go. */
function pin(owner: object, keys: ReadonlySet<string>) { pins.set(owner, keys); }
export function unpin(owner: object) { pins.delete(owner); turns.delete(owner); tidy(); }
/** Bytes of decoded recordings that are in memory now. */
export const heldBytes = () => total;
/** Whether there is any recording of this instrument to play now. */
export const anyOf = (set: string) => [...held.keys()].some((k) => k.includes(`|${set}/`));
/** Let go of everything that nothing plays. */
export function dropUnused(): number { const was = total; for (const [k, x] of held) if (!isPinned(k)) { held.delete(k); total -= size(x.buffer); } return was - total; }

const used = (key: string): Held | undefined => { const h = held.get(key); if (h) { held.delete(key); held.set(key, h); } return h; };
/** A recording as it is to be played: `speed` is 1 when it was made for its pitch. Times of the loop are those of the buffer. */
export interface Sound { buffer: AudioBuffer; speed: number; loop: readonly [number, number] | null }
/**
 * What there is of a recording for a note that plays it at `speed` for `seconds`. The one used last is dropped last.
 * With `later`, one that is not made for this speed yet will be: for playback, where more notes of this key may come.
 */
export function soundFor(set: string, z: LibraryZone, rate: number, speed: number, seconds: number, later: boolean): Sound | null {
  const plain = used(keyOf(set, z.file, rate)), made = used(madeKey(set, z.file, rate, speed));
  // Made for a shorter note, it would end too early. Where it is all there is, that is still better than nothing.
  if (made && (made.whole || !plain || made.buffer.duration >= Math.min(seconds, plain.buffer.duration / speed - 0.05))) return { buffer: made.buffer, speed: 1, loop: made.loop ?? null };
  if (!plain) return null;
  if (later && liveTier() === 3) makeLate(set, z, rate, speed, plain);
  return { buffer: plain.buffer, speed, loop: z.loop && z.loop[1] <= plain.buffer.duration + 0.001 ? z.loop : null };
}

/** Seconds of fade where a recording is cut short. */
const CUT_FADE = 0.02;
/** Keep `seconds` of a recording. The rest of a long one that only short notes play would fill the memory for nothing. */
function cut(b: AudioBuffer, seconds: number): Held {
  const n = Math.min(b.length, Math.ceil(seconds * b.sampleRate));
  if (n > b.length * 0.7) return { buffer: b, whole: true };
  const out = new AudioBuffer({ numberOfChannels: b.numberOfChannels, length: n, sampleRate: b.sampleRate }), fade = Math.min(n, Math.round(b.sampleRate * CUT_FADE));
  for (let c = 0; c < b.numberOfChannels; c++) {
    const to = out.getChannelData(c);
    to.set(b.getChannelData(c).subarray(0, n));
    for (let i = 0; i < fade; i++) to[n - 1 - i] *= i / fade;
  }
  return { buffer: out, whole: false };
}

const busy = new Map<string, Promise<boolean>>();
/** Seconds of it that have to be there. */
function ready(key: string, need: number): boolean { const h = held.get(key); return !!h && (h.whole || h.buffer.duration >= need); }
async function fetchOne(set: string, file: string, rate: number, need: number): Promise<boolean> {
  const key = keyOf(set, file, rate);
  for (;;) {
    if (ready(key, need)) return true;
    const going = busy.get(key);
    if (!going) break;
    // Somebody else is fetching it, perhaps less of it.
    if (!await going) return false;
  }
  const job = (async () => {
    try {
      const r = await fetch(folderOf(set) + file, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!r.ok) throw new Error(file);
      put(key, cut(await decode(await r.arrayBuffer(), rate), need + 1));
      failedAt.delete(key);
      return true;
    } catch { failedAt.set(key, Date.now()); return false; }
  })();
  busy.set(key, job);
  try { return await job; } finally { busy.delete(key); }
}
/** Ask for a recording that turned out to be missing while it was due, but not for every note again. */
export function fetchLate(set: string, file: string, rate: number) {
  const key = keyOf(set, file, rate);
  if (!busy.has(key) && Date.now() - (failedAt.get(key) ?? -Infinity) > RETRY_AFTER_MS) void fetchOne(set, file, rate, Infinity);
}

// ---------- the same at another pitch ----------

/** At its own pitch it is played as it is, unless its loop ends between two samples: then a browser interpolates from there on. */
const needsMaking = (z: LibraryZone, rate: number, speed: number) => speed !== 1 || !!z.loop?.some((t) => Math.abs(t * rate - Math.round(t * rate)) > 1e-4);
/** Samples of it that `seconds` of a note take, or all of them where that saves little. */
function framesOf(b: AudioBuffer, z: LibraryZone, speed: number, seconds: number): number {
  const all = lengthAfter(b.length, speed), n = Math.ceil(seconds * b.sampleRate);
  return z.loop || n > all * 0.7 ? all : n;
}
const making = new Map<string, Promise<boolean>>();
async function makeOne(set: string, z: LibraryZone, rate: number, speed: number, seconds: number, must: boolean, wanted: () => boolean): Promise<boolean> {
  const key = madeKey(set, z.file, rate, speed), from = keyOf(set, z.file, rate);
  const there = () => { const h = held.get(key), b = held.get(from)?.buffer; return !!h && (h.whole || h.buffer.duration >= Math.min(seconds, b ? b.duration / speed - 0.05 : Infinity)); };
  while (making.has(key)) await making.get(key);
  if (there()) return true;
  const job = (async () => {
    let whole = false;
    const out = await make(() => {
      const h = held.get(from);
      if (!h || !wanted()) return null;
      const b = h.buffer, frames = framesOf(b, z, speed, seconds), all = lengthAfter(b.length, speed), last = z.loop || frames >= all ? b.length : Math.min(b.length, Math.ceil(frames * speed) + 256);
      whole = h.whole && frames >= all;
      return { ratio: speed, channels: Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).slice(0, last)), options: { loop: z.loop && z.loop[1] <= b.duration + 0.001 ? [z.loop[0] * rate, z.loop[1] * rate] : null, length: frames, fade: Math.round(rate * CUT_FADE) } };
    }, must).catch(() => null);
    if (!out) return false;
    const buffer = new AudioBuffer({ numberOfChannels: out.channels.length, length: out.channels[0].length, sampleRate: rate });
    out.channels.forEach((x, c) => buffer.copyToChannel(x, c));
    put(key, { buffer, whole, loop: out.loop && [out.loop[0] / rate, out.loop[1] / rate] });
    return true;
  })();
  making.set(key, job);
  try { return await job; } finally { making.delete(key); }
}
/** For a note that nobody planned, such as one played by hand: the next one on this key will find it. Only while there is room. */
function makeLate(set: string, z: LibraryZone, rate: number, speed: number, h: Held) {
  const key = madeKey(set, z.file, rate, speed);
  if (!needsMaking(z, rate, speed) || making.has(key) || isPinned(key) || total + size(h.buffer) / speed > soundBudget()) return;
  void makeOne(set, z, rate, speed, h.buffer.duration / speed, false, () => true);
}

async function fetchAll(jobs: { set: string; file: string; need: number }[], rate: number, onProgress?: (done: number, of: number) => void): Promise<number> {
  const todo = jobs.filter((j) => !ready(keyOf(j.set, j.file, rate), j.need)), all = todo.length;
  let failed = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, all) }, async () => {
    for (let j = todo.shift(); j; j = todo.shift()) { if (!await fetchOne(j.set, j.file, rate, j.need)) failed++; onProgress?.(++done, all); }
  }));
  return failed;
}

// ---------- what a song needs ----------

/** How a performed note asks for its recordings. Loading and playing must ask in the same words. */
export const askFor = (info: LibraryInfo, n: Pick<PerformedNote, 'pitch' | 'vel' | 'play'>, tier: Tier): Ask => ({
  pitch: n.pitch, vel: n.play?.layer ?? n.vel, rr: n.play?.rr, art: n.play?.noise ?? n.play?.art, string: n.play?.string, stroke: n.play?.stroke, tier, borrow: info.sound.borrow,
});
/** Seconds a note goes on after its key went up, at most. */
export const ringOf = (info: LibraryInfo, n: Pick<PerformedNote, 'pitch' | 'play'>): number => (info.sound.rings || n.pitch >= (info.sound.undamped ?? Infinity) ? Infinity : n.play?.release ?? info.sound.release * 1.5);

/** Seconds of the sound of letting go that are kept. */
export const LIFT_SECONDS = 4;
/** How far up a note is bent at most, as a speed: that much more of its recording is heard. */
const reachOf = (n: Pick<PerformedNote, 'pitch' | 'play'>, wheel: number) => 2 ** ((Math.max(0, wheel, (n.play?.from?.glide ? n.play.from.pitch - n.pitch : 0), ...(n.play?.bend?.map((b) => b[1]) ?? [])) + (n.play?.vibrato?.cents ?? 0) / 100) / 12);

export interface Need {
  set: string; file: string; /** Seconds of it that are heard. */ seconds: number;
  /** The speeds it is played at, and for how long at each. */
  pitches: Map<number, { zone: LibraryZone; seconds: number }>;
}
/** Percent the release goes up to: the end of the knob in LIBRARY_PARAMS. */
const RELEASE_MOST = 400;
/** Channels of a desk with a line for the release. */
export const releaseLines = (lanes: readonly { channel: string; target: string; on: boolean }[] = []): ReadonlySet<string> => new Set(lanes.filter((l) => l.on && l.target === 'inst:release').map((l) => l.channel));
/** Every recording these notes play. Needs the lists of recordings (loadZones). */
export function needsOf(notes: readonly PerformedNote[], patches: Readonly<Record<string, Patch>>, tempo: TempoMap, tier: Tier, moves?: Moves, longer?: ReadonlySet<string>): Need[] {
  const out = new Map<string, Need>();
  const add = (set: string, z: LibraryZone, n: PerformedNote, heard: number) => {
    const key = `${set}/${z.file}`, speed = speedOf(z, n.pitch, n.tune), seconds = z.loop ? Infinity : heard * speed * 1.15 + 0.2;
    let need = out.get(key);
    if (!need) out.set(key, need = { set, file: z.file, seconds, pitches: new Map() }); else need.seconds = Math.max(need.seconds, seconds);
    const at = need.pitches.get(speed), long = heard * 1.05 + 0.2;
    if (!at) need.pitches.set(speed, { zone: z, seconds: long }); else at.seconds = Math.max(at.seconds, long);
  };
  for (const n of notes) {
    const patch = patches[n.channel], info = patch?.type === 'samples' ? infoOf(patch.set) : undefined, list = info && zones.get(info.id);
    if (!info || !list || !(n.vel > 0)) continue;
    const ring = ringOf(info, n) * ((longer?.has(n.channel) ? RELEASE_MOST : (patch as { params: Record<string, number> }).params.release ?? 100) / 100);
    const wheel = moves?.controls[n.channel]?.some((l) => l.control === CONTROL.bend) ? moves.bends[n.channel] ?? BEND_RANGE : 0, reach = reachOf(n, wheel), ask = askFor(info, n, tier);
    for (const p of pick(list, ask)) add(info.id, p.zone, n, (tempo.between(n.tick, n.tick + n.dur) + ring) * reach);
    if (info.sound.releaseLevel !== undefined && !n.play?.noise && n.play?.lift !== 0) for (const p of pick(list, { ...ask, art: 'release' })) add(info.id, p.zone, n, LIFT_SECONDS);
  }
  return [...out.values()];
}

export interface Prepared { /** Ids of instruments of which something could not be loaded. */ missing: string[]; /** Most bytes that what was asked for takes up at once. */ bytes: number }
/** What an owner asked for last. Work for anything before it is left undone. */
const turns = new WeakMap<object, object>();
const libraryOf = (patches: Readonly<Record<string, Patch>>) => [...new Set(Object.values(patches).flatMap((p) => (p.type === 'samples' && infoOf(p.set) ? [p.set] : [])))];
/**
 * Load and pin what a song plays. `owner` is who plays it: the engine, or one export. An export asks for
 * everything (`full`), playback for what the quality setting of this device allows.
 */
export async function prepareLibrary(arr: { notes: readonly PerformedNote[]; patches?: Readonly<Record<string, Patch>>; moves?: Moves }, tempo: TempoMap, ctx: BaseAudioContext, owner: object, { full = false, longer, onProgress, room = Infinity, signal }: { full?: boolean; /** Channels whose release is moved by a line, so that it may be at its longest. */ longer?: ReadonlySet<string>; onProgress?: (done: number, of: number) => void; /** Bytes that an export may use. What does not fit is played as it was recorded. */ room?: number; signal?: AbortSignal } = {}): Promise<Prepared> {
  const patches = arr.patches ?? {}, sets = libraryOf(patches);
  // Who asks last is known before anything is waited for, or an older question could come back after a newer one.
  const turn = {};
  turns.set(owner, turn);
  if (!sets.length) { unpin(owner); return { missing: [], bytes: 0 }; }
  const lists = await Promise.all(sets.map(loadZones)), missing = new Set(sets.filter((_, i) => !lists[i]));
  if (turns.get(owner) !== turn) return { missing: [...missing], bytes: 0 };
  const needs = needsOf(arr.notes, patches, tempo, full ? 3 : liveTier(), arr.moves, longer), rate = ctx.sampleRate;
  // What was made for these notes before is kept as well, until it is known what there is room for.
  const mine = new Set(needs.map((n) => keyOf(n.set, n.file, rate)));
  pin(owner, new Set([...mine, ...needs.flatMap((n) => [...n.pitches.keys()].map((speed) => madeKey(n.set, n.file, rate, speed)))]));
  const hums = sets.some((id) => infoOf(id)!.sound.resonance !== undefined);
  await Promise.all([fetchAll(needs.map((n) => ({ set: n.set, file: n.file, need: n.seconds })), rate, onProgress), hums && warmResonance(rate)]);
  let bytes = 0;
  for (const n of needs) { const h = held.get(keyOf(n.set, n.file, rate)); if (h) bytes += size(h.buffer); else missing.add(n.set); }
  // An export without all of its recordings, or with too many of them, is not made at all.
  if (turns.get(owner) !== turn || (full && (missing.size || bytes > room))) return { missing: [...missing], bytes };

  // In the order of the song, and decided before anything is made, so that it does not depend on which is ready first.
  const plan: { need: Need; pitches: { speed: number; zone: LibraryZone; seconds: number }[]; plain: boolean }[] = [], most = full ? room : liveTier() === 3 ? soundBudget() : 0;
  let now = bytes;
  for (const need of needs) {
    const key = keyOf(need.set, need.file, rate), b = held.get(key)?.buffer;
    if (!b) continue;
    const pitches: (typeof plan)[number]['pitches'] = [];
    let plain = !full;
    for (const [speed, { zone, seconds }] of need.pitches) {
      if (!needsMaking(zone, rate, speed)) { plain = true; continue; }
      const takes = framesOf(b, zone, speed, seconds) * b.numberOfChannels * 4;
      if (now + takes > most) { plain = true; continue; }
      now += takes;
      bytes = Math.max(bytes, now);
      pitches.push({ speed, zone, seconds });
      mine.add(madeKey(need.set, need.file, rate, speed));
    }
    if (!plain) now -= size(b);
    if (pitches.length) plan.push({ need, pitches, plain });
  }
  pin(owner, mine);
  tidy();
  const wanted = () => turns.get(owner) === turn && !signal?.aborted;
  const lane = async () => {
    for (let x = plan.shift(); x && wanted(); x = plan.shift()) {
      const { need, pitches, plain } = x;
      const made = await Promise.all(pitches.map((p) => makeOne(need.set, p.zone, rate, p.speed, p.seconds, full, wanted)));
      // An export plays only what was made from it, so its place is free for the next one.
      if (!plain && made.every(Boolean) && wanted()) { mine.delete(keyOf(need.set, need.file, rate)); tidy(); }
    }
  };
  const lanes = Promise.all(Array.from({ length: full ? WORKERS : 1 }, lane));
  if (full) await lanes;
  return { missing: [...missing], bytes };
}

const MIDDLE = 0.62;
/** Get an instrument ready to be played by hand: first a recording for every key, then the other layers. False when it is not to be had. */
export async function warmLibrary(set: string, ctx: BaseAudioContext, onProgress?: (share: number) => void): Promise<boolean> {
  const info = infoOf(set), list = info && await loadZones(set);
  if (!info || !list) return false;
  if (info.sound.resonance !== undefined) void warmResonance(ctx.sampleRate);
  const files = (vel: number, rr: number) => { const out = new Set<string>(); for (let k = info.range[0]; k <= info.range[1]; k++) for (const p of pick(list, askFor(info, { pitch: k, vel, play: { shift: 0, rr } }, liveTier()))) out.add(p.zone.file); return [...out]; };
  const ask = (names: string[]) => names.map((file) => ({ set, file, need: 8 }));
  const ok = !await fetchAll(ask(files(MIDDLE, 0)), ctx.sampleRate, (d, n) => onProgress?.(d / n));
  void fetchAll(ask([...new Set([...files(0.3, 0), ...files(0.95, 0), ...files(MIDDLE, 1)])]), ctx.sampleRate);
  return ok;
}
/** Get the recordings of one note ready. */
export async function loadNote(set: string, n: Pick<PerformedNote, 'pitch' | 'vel' | 'play'>, ctx: BaseAudioContext): Promise<boolean> {
  const info = infoOf(set), list = info && await loadZones(set);
  if (!info || !list) return false;
  return !await fetchAll(pick(list, askFor(info, n, liveTier())).map((p) => ({ set, file: p.zone.file, need: 8 })), ctx.sampleRate);
}
