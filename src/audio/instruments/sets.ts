// Instruments recorded note by note. Those that come with the app (see recorded.ts) are fetched when they
// are first played, and the service worker keeps them from then on, like every sample of the app. One
// from elsewhere is fetched once, when the user asks for it, and kept beside the user's own sounds, in
// the `sounds` store of the audio database, so clearing out unused recordings never removes it.
import { audioKeys, contentId, dropAudio, readAudio, writeAudio, type AudioStore } from '../../state/assets';
import type { SamplesPatch } from '../../state/daw';
import { decode } from '../clips/buffers';
import { SAMPLE_BASE } from '../samples';
import type { Voice } from '../voices';
import { RECORDED } from './recorded';
import { startSampler } from './sampler';
import { holdSound, readySound } from './sounds';
import type { PatchNote } from './types';

/** One recording and the keys and loudness it answers to. */
export interface SetZone {
  file: string;
  root: number;
  lo: number;
  hi: number;
  /** 1..127, both included. Left out, every loudness. */
  velLo?: number;
  velHi?: number;
  /** Semitones that bring the recording to its key. */
  tune?: number;
  /** Shares of the length, when the recording can go round. */
  loop?: readonly [from: number, to: number];
  /** Seconds a held note takes to die away, as the decay of the sampler counts them. What died away before the loop was taken out of the recording. */
  decay?: number;
  /** dB. */
  gain?: number;
}
export interface SampleSet {
  /** Saved in songs: letters, digits, dots and dashes. */
  id: string;
  name: string;
  category: string;
  /** Who made it and under which licence. Shown before it is fetched. */
  credit: string;
  /** It is a part of the app: nothing has to be installed, and every copy of StageWrite has it. */
  bundled?: boolean;
  /** Address that the file names are added to. Empty for a set of the app, whose files are beside the other recordings. */
  base: string;
  files: readonly { name: string; bytes: number; /** First 32 hex digits of its SHA-256. Files of the app itself have none. */ hash?: string }[];
  zones: readonly SetZone[];
  /** Settings of the sampler that all its notes share, such as release. */
  params?: Readonly<Record<string, number>>;
}

const sets = new Map<string, SampleSet>(RECORDED.map(({ set }) => [set.id, set]));
/** Add a set to the list. Nothing is fetched until the user asks for it. */
export function registerSet(s: SampleSet) { sets.set(s.id, s); return () => { sets.delete(s.id); }; }
export const listSets = (): SampleSet[] => [...sets.values()];
export const getSet = (id: string): SampleSet | undefined => sets.get(id);
export const setBytes = (s: SampleSet) => s.files.reduce((n, f) => n + f.bytes, 0);

const STORE: AudioStore = 'sounds';
const keyOf = (set: string, file: string) => `set:${set}:${file}`;
const refOf = (set: string, file: string) => `set:${set}:${file}`;

export type SetState = 'unknown' | 'absent' | 'installed';
/** `absent` includes a set of which only a part arrived. */
export async function setState(id: string): Promise<SetState> {
  const s = sets.get(id);
  if (!s) return 'unknown';
  if (s.bundled) return 'installed';
  const have = new Set(await audioKeys(STORE, `set:${id}:`));
  return s.files.every((f) => have.has(keyOf(id, f.name))) ? 'installed' : 'absent';
}

export interface InstallOptions { onProgress?: (share: number) => void; signal?: AbortSignal; fetcher?: typeof fetch }
/** Fetch what is missing of a set. Files that arrived are kept, so trying again carries on where it stopped. */
export async function installSet(id: string, { onProgress, signal, fetcher = fetch }: InstallOptions = {}): Promise<void> {
  const s = sets.get(id);
  if (!s) throw new Error('This instrument is not known to this version of StageWrite.');
  if (s.bundled) return;
  const have = new Set(await audioKeys(STORE, `set:${id}:`)), total = setBytes(s) || 1;
  let got = 0;
  for (const f of s.files) {
    signal?.throwIfAborted();
    if (!have.has(keyOf(id, f.name))) {
      const r = await fetcher(s.base + f.name, { signal });
      if (!r.ok) throw new Error(`${s.name} could not be fetched. Check your connection and try again.`);
      const bytes = await r.arrayBuffer();
      if (await contentId(bytes) !== f.hash) throw new Error(`A part of ${s.name} arrived damaged. Try again.`);
      await writeAudio([[STORE, keyOf(id, f.name), bytes]]);
    }
    got += f.bytes;
    onProgress?.(Math.min(1, got / total));
  }
}
export async function removeSet(id: string) { await dropAudio((await audioKeys(STORE, `set:${id}:`)).map((k) => [STORE, k])); }

const FETCH_TIMEOUT_MS = 20_000, AT_ONCE = 8;
/** Sets that are on their way. Every key that is pressed asks for its set again. */
const coming = new Map<string, Promise<boolean>>();
/** Fetch and decode what is missing of a set of the app. Gives up at the first file that does not come, so that being offline is known at once. */
async function fetchBundled(s: SampleSet, rate: number): Promise<boolean> {
  const todo = s.files.filter((f) => !readySound(refOf(s.id, f.name), rate));
  let ok = true;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let f = todo.shift(); f && ok; f = todo.shift()) {
      try {
        const r = await fetch(SAMPLE_BASE + f.name, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        if (!r.ok) throw new Error(f.name);
        holdSound(refOf(s.id, f.name), rate, await decode(await r.arrayBuffer(), rate));
      } catch { ok = false; }
    }
  }));
  return ok;
}

/** Decode a set. False when it is unknown, not installed or cannot be read; its notes are then silent and export says so. */
export async function loadSet(id: string, ctx: BaseAudioContext): Promise<boolean> {
  const s = sets.get(id);
  if (!s) return false;
  if (s.bundled) {
    const key = `${ctx.sampleRate}|${id}`;
    let p = coming.get(key);
    if (!p) coming.set(key, p = fetchBundled(s, ctx.sampleRate).finally(() => coming.delete(key)));
    return p;
  }
  for (const f of s.files) {
    if (readySound(refOf(id, f.name), ctx.sampleRate)) continue;
    const bytes = await readAudio<ArrayBuffer>(STORE, keyOf(id, f.name)).catch(() => undefined);
    const b = bytes && await decode(bytes, ctx.sampleRate).catch(() => null);
    if (!b) return false;
    holdSound(refOf(id, f.name), ctx.sampleRate, b);
  }
  return true;
}

/** The recording for a key: one that covers it, or the nearest one at that loudness. */
export function zoneFor(s: Pick<SampleSet, 'zones'>, pitch: number, vel: number): SetZone | undefined {
  const v = Math.max(1, Math.round(vel * 127)), loud = s.zones.filter((z) => v >= (z.velLo ?? 1) && v <= (z.velHi ?? 127)), all = loud.length ? loud : s.zones;
  return all.find((z) => pitch >= z.lo && pitch <= z.hi) ?? [...all].sort((a, b) => Math.abs(a.root - pitch) - Math.abs(b.root - pitch))[0];
}

export function startSet(ctx: BaseAudioContext, dest: AudioNode, patch: SamplesPatch, n: PatchNote): Voice[] {
  const s = sets.get(patch.set), z = s && zoneFor(s, n.pitch, n.vel);
  if (!s || !z) return [];
  const params: Record<string, number> = { release: 0.3, ...s.params, ...patch.params, root: z.root, tune: z.tune ?? 0, ...(z.loop ? { loop: 1, loopStart: z.loop[0], loopEnd: z.loop[1] } : {}), ...(z.decay ? { decay: z.decay, sustain: 0 } : {}) };
  return startSampler(ctx, dest, { type: 'sampler', name: patch.name, sound: refOf(s.id, z.file), params: { ...params, gain: (params.gain ?? 0) + (z.gain ?? 0) } }, n);
}
