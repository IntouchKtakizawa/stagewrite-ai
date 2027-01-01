// Gets recordings of the library ready: only the ones that a song plays, and only as much of each as is heard.
// What a song or an export plays is pinned, so that nothing loaded meanwhile can push it out.
import type { Patch } from '../../state/daw';
import type { PerformedNote } from '../performance/types';
import type { TempoMap } from '../../music/tempo';
import { infoOf } from './catalogue';
import { pick, type Ask } from './select';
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

interface Held { buffer: AudioBuffer; /** The whole recording is here, and not only its beginning. */ whole: boolean }
const held = new Map<string, Held>(), pins = new Map<object, ReadonlySet<string>>(), failedAt = new Map<string, number>();
const keyOf = (set: string, file: string, rate: number) => `${rate}|${set}/${file}`;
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
export function unpin(owner: object) { pins.delete(owner); tidy(); }
/** Bytes of decoded recordings that are in memory now. */
export const heldBytes = () => total;
/** Let go of everything that nothing plays. */
export function dropUnused(): number { const was = total; for (const [k, x] of held) if (!isPinned(k)) { held.delete(k); total -= size(x.buffer); } return was - total; }

/** The recording, if it is ready. The one used last is dropped last. */
export function soundOf(set: string, file: string, rate: number): AudioBuffer | null {
  const key = keyOf(set, file, rate), h = held.get(key);
  if (h) { held.delete(key); held.set(key, h); }
  return h?.buffer ?? null;
}

/** Keep `seconds` of a recording. The rest of a long one that only short notes play would fill the memory for nothing. */
function cut(b: AudioBuffer, seconds: number): Held {
  const n = Math.min(b.length, Math.ceil(seconds * b.sampleRate));
  if (n > b.length * 0.7) return { buffer: b, whole: true };
  const out = new AudioBuffer({ numberOfChannels: b.numberOfChannels, length: n, sampleRate: b.sampleRate }), fade = Math.min(n, Math.round(b.sampleRate * 0.02));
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
export const askFor = (n: Pick<PerformedNote, 'pitch' | 'vel' | 'play'>, tier: Tier): Ask => ({
  pitch: n.pitch, vel: n.play?.layer ?? n.vel, rr: n.play?.rr, art: n.play?.noise ?? n.play?.art, string: n.play?.string, stroke: n.play?.stroke, tier,
});
/** Seconds a note goes on after its key went up, at most. */
export const ringOf = (info: LibraryInfo, n: Pick<PerformedNote, 'pitch' | 'play'>): number => (info.sound.rings || n.pitch >= (info.sound.undamped ?? Infinity) ? Infinity : n.play?.release ?? info.sound.release * 1.5);

export interface Need { set: string; file: string; /** Seconds of it that are heard. */ seconds: number }
/** Every recording these notes play. Needs the lists of recordings (loadZones). */
export function needsOf(notes: readonly PerformedNote[], patches: Readonly<Record<string, Patch>>, tempo: TempoMap, tier: Tier): Need[] {
  const out = new Map<string, Need>();
  const add = (set: string, z: LibraryZone, pitch: number, seconds: number) => {
    const key = `${set}/${z.file}`, n = out.get(key), need = z.loop ? Infinity : seconds * 2 ** ((pitch - z.root + (z.tune ?? 0)) / 12) * 1.15 + 0.2;
    if (!n) out.set(key, { set, file: z.file, seconds: need }); else n.seconds = Math.max(n.seconds, need);
  };
  for (const n of notes) {
    const patch = patches[n.channel], info = patch?.type === 'samples' ? infoOf(patch.set) : undefined, list = info && zones.get(info.id);
    if (!info || !list || !(n.vel > 0)) continue;
    const ring = ringOf(info, n) * (((patch as { params: Record<string, number> }).params.release ?? 100) / 100), seconds = tempo.between(n.tick, n.tick + n.dur) + ring;
    for (const p of pick(list, askFor(n, tier))) add(info.id, p.zone, n.pitch, seconds);
    if (info.sound.borrow) for (const p of pick(list, { ...askFor(n, tier), rr: (n.play?.rr ?? 0) + 1 })) add(info.id, p.zone, n.pitch, seconds);
    if (info.sound.releaseLevel !== undefined && !n.play?.noise && n.play?.lift !== 0) for (const p of pick(list, { ...askFor(n, tier), art: 'release' })) add(info.id, p.zone, n.pitch, 4);
  }
  return [...out.values()];
}

export interface Prepared { /** Ids of instruments of which something could not be loaded. */ missing: string[]; /** Bytes that what was asked for takes up. */ bytes: number }
const libraryOf = (patches: Readonly<Record<string, Patch>>) => [...new Set(Object.values(patches).flatMap((p) => (p.type === 'samples' && infoOf(p.set) ? [p.set] : [])))];
/**
 * Load and pin what a song plays. `owner` is who plays it: the engine, or one export. An export asks for
 * everything (`full`), playback for what the quality setting of this device allows.
 */
export async function prepareLibrary(arr: { notes: readonly PerformedNote[]; patches?: Readonly<Record<string, Patch>> }, tempo: TempoMap, ctx: BaseAudioContext, owner: object, { full = false, onProgress }: { full?: boolean; onProgress?: (done: number, of: number) => void } = {}): Promise<Prepared> {
  const patches = arr.patches ?? {}, sets = libraryOf(patches);
  if (!sets.length) { unpin(owner); return { missing: [], bytes: 0 }; }
  const lists = await Promise.all(sets.map(loadZones)), missing = new Set(sets.filter((_, i) => !lists[i]));
  const needs = needsOf(arr.notes, patches, tempo, full ? 3 : liveTier()), rate = ctx.sampleRate;
  pin(owner, new Set(needs.map((n) => keyOf(n.set, n.file, rate))));
  await fetchAll(needs.map((n) => ({ set: n.set, file: n.file, need: n.seconds })), rate, onProgress);
  let bytes = 0;
  for (const n of needs) { const h = held.get(keyOf(n.set, n.file, rate)); if (h) bytes += size(h.buffer); else missing.add(n.set); }
  tidy();
  return { missing: [...missing], bytes };
}

const MIDDLE = 0.62;
/** Get an instrument ready to be played by hand: first a recording for every key, then the other layers. False when it is not to be had. */
export async function warmLibrary(set: string, ctx: BaseAudioContext, onProgress?: (share: number) => void): Promise<boolean> {
  const info = infoOf(set), list = info && await loadZones(set);
  if (!info || !list) return false;
  const files = (vel: number, rr: number) => { const out = new Set<string>(); for (let k = info.range[0]; k <= info.range[1]; k++) for (const p of pick(list, { pitch: k, vel, rr, tier: liveTier() })) out.add(p.zone.file); return [...out]; };
  const ask = (names: string[]) => names.map((file) => ({ set, file, need: 8 }));
  const ok = !await fetchAll(ask(files(MIDDLE, 0)), ctx.sampleRate, (d, n) => onProgress?.(d / n));
  void fetchAll(ask([...new Set([...files(0.3, 0), ...files(0.95, 0), ...files(MIDDLE, 1)])]), ctx.sampleRate);
  return ok;
}
/** Get the recordings of one note ready. */
export async function loadNote(set: string, n: Pick<PerformedNote, 'pitch' | 'vel' | 'play'>, ctx: BaseAudioContext): Promise<boolean> {
  const list = await loadZones(set);
  if (!list) return false;
  return !await fetchAll(pick(list, askFor(n, liveTier())).map((p) => ({ set, file: p.zone.file, need: 8 })), ctx.sampleRate);
}
