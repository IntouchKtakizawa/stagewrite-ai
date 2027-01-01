// Doors into the sampler for the rest of the app. They take only the id of a sound: the editor picks the request up when
// it shows, because it is the editor that knows the open song.
import { showEditor } from '../../app/studio';
import type { MusicalKey } from './library';
import { keyOfSound, listenTo, parseMeta, saidOf } from './library';
import { getAsset, readAudio } from '../../state/assets';

export interface SamplerRequest { kind: 'open' | 'chop'; assetId: string; /** The recording on the timeline that is cut, when it is one. */ clipId?: string }
let request: SamplerRequest | null = null;
const listeners = new Set<() => void>();

const ask = (r: SamplerRequest) => { request = r; showEditor('sampler'); listeners.forEach((l) => l()); };
/** Make a track that plays this sound over the keyboard, and show it. */
export const openInSampler = (assetId: string) => ask({ kind: 'open', assetId });
/** Make a track with the sound cut into pads, and show it. A recording that is named gives way to its pads. */
export const chopSample = (assetId: string, clipId?: string) => ask({ kind: 'chop', assetId, clipId });

/** For the editor: the request that waits, once. */
export function takeRequest(): SamplerRequest | null { const r = request; request = null; return r; }
export const onRequest = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export interface SoundFacts {
  /** `estimated` is false when the user or the file says so. `firstBeat` is in seconds. */
  tempo: { bpm: number; estimated: boolean; confidence: number; alternatives: number[]; firstBeat: number } | null;
  key: (MusicalKey & { estimated: boolean; confidence: number }) | null;
}
/** Tempo and key of a sound. Listens to it the first time and remembers the answer. Both are null when nothing was found. */
export async function analyseAsset(assetId: string): Promise<SoundFacts> {
  const heard = await listenTo(assetId), info = await getAsset(assetId);
  if (!info) return { tempo: null, key: null };
  const meta = parseMeta(await readAudio('sounds', `sound:${assetId}`), info), key = keyOfSound(meta), t = heard?.tempo, stated = meta.bpm ?? saidOf(meta).bpm;
  return {
    tempo: stated !== undefined ? { bpm: stated, estimated: false, confidence: 1, alternatives: [], firstBeat: t?.firstBeat ?? 0 } : t ? { bpm: t.bpm, estimated: true, confidence: t.confidence, alternatives: t.alternatives, firstBeat: t.firstBeat } : null,
    key: key && { ...key, confidence: key.estimated ? heard?.key?.confidence ?? 0 : 1 },
  };
}
