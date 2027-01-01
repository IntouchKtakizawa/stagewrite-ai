// Recorded notes: fetched once, decoded once, shared by playback and audio export.
import { ALL_SAMPLE_PATHS, DRUM_FILES, isSampled, SAMPLE_MAPS, type DrumVoice, type InstrumentId, type SampledInstrument } from './presets';
import type { RenderedNote } from './arrange';

export const SAMPLE_BASE = import.meta.env.BASE_URL + 'samples/';

/** Result of preparing sounds: how many sample files could not be loaded. */
export interface LoadResult { failed: number }

const FETCH_TIMEOUT_MS = 20_000;
/** After a failure, leave the network alone for a moment instead of asking again for every note. */
const RETRY_AFTER_MS = 4_000;

const loading = new Map<string, Promise<AudioBuffer>>();
const decoded = new Map<string, AudioBuffer>();
const failedAt = new Map<string, number>();

export function loadSample(path: string, ctx: BaseAudioContext): Promise<AudioBuffer> {
  let p = loading.get(path);
  if (!p) {
    p = fetch(SAMPLE_BASE + path, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
      .then((r) => { if (!r.ok) throw new Error(`Sample ${path} failed`); return r.arrayBuffer(); })
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => { decoded.set(path, buf); failedAt.delete(path); return buf; });
    p.catch(() => { loading.delete(path); failedAt.set(path, Date.now()); });
    loading.set(path, p);
  }
  return p;
}

export async function loadSamples(paths: Iterable<string>, ctx: BaseAudioContext): Promise<LoadResult> {
  const jobs = [...new Set(paths)].filter((p) => !decoded.has(p)).map((p) => loadSample(p, ctx));
  if (!jobs.length) return { failed: 0 };
  const results = await Promise.allSettled(jobs);
  return { failed: results.filter((r) => r.status === 'rejected').length };
}

/** Try again in the background, but not more often than every few seconds. */
function retry(path: string, ctx: BaseAudioContext) {
  if (Date.now() - (failedAt.get(path) ?? -Infinity) > RETRY_AFTER_MS) loadSample(path, ctx).catch(() => {});
}

export const instrumentPaths = (id: InstrumentId): string[] => (isSampled(id) ? Object.values(SAMPLE_MAPS[id]) : []);
export const drumPaths = (): string[] => Object.values(DRUM_FILES).flat();

/** Recorded notes of an instrument, nearest to `midi` first. */
const nearestCache = new Map<string, { root: number; path: string }[]>();
export function nearestSamples(id: SampledInstrument, midi: number): { root: number; path: string }[] {
  const key = `${id}:${midi}`;
  let list = nearestCache.get(key);
  if (!list) {
    list = Object.entries(SAMPLE_MAPS[id]).map(([k, path]) => ({ root: Number(k), path })).sort((a, b) => Math.abs(a.root - midi) - Math.abs(b.root - midi));
    nearestCache.set(key, list);
  }
  return list;
}

/** Sample files these notes will use. */
export function pathsFor(notes: readonly RenderedNote[], /** Channels that have a sound of their own. */ patches: Readonly<Record<string, unknown>> = {}): Set<string> {
  const paths = new Set<string>();
  const seen = new Map<string, Set<number>>();
  for (const n of notes) {
    if (n.channel in patches) continue;
    const id = n.instrument === 'drums' ? n.drum! : n.instrument;
    let pitches = seen.get(id);
    if (!pitches) seen.set(id, (pitches = new Set()));
    if (pitches.has(n.pitch)) continue;
    pitches.add(n.pitch);
    if (n.instrument === 'drums') DRUM_FILES[n.drum!].forEach((p) => paths.add(p));
    else if (isSampled(n.instrument)) paths.add(nearestSamples(n.instrument, n.pitch)[0].path);
  }
  return paths;
}

/**
 * The best recording that is ready for a note. When the nearest one failed to load, a neighbour is
 * better than silence.
 */
export function sampleFor(id: SampledInstrument, midi: number, ctx: BaseAudioContext): { buffer: AudioBuffer; root: number } | null {
  const list = nearestSamples(id, midi);
  if (!decoded.has(list[0].path)) retry(list[0].path, ctx);
  for (const { root, path } of list) { const buffer = decoded.get(path); if (buffer) return { buffer, root }; }
  return null;
}

/** `pick` is 0..1 and chooses between the recordings of one drum, so repeated hits do not sound identical. */
export function drumSample(voice: DrumVoice | 'crash', pick: number, ctx: BaseAudioContext): AudioBuffer | null {
  const files = DRUM_FILES[voice];
  const first = Math.min(files.length - 1, Math.floor(pick * files.length));
  if (!decoded.has(files[first])) retry(files[first], ctx);
  for (let i = 0; i < files.length; i++) { const b = decoded.get(files[(first + i) % files.length]); if (b) return b; }
  return null;
}

export { ALL_SAMPLE_PATHS };
