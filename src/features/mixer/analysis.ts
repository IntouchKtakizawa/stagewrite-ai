// Renders the whole song as an export would, with the effects of the master and without them, and
// measures both. The result stays until the page closes or another song is measured.
import { useSyncExternalStore } from 'react';
import { renderArrangement } from '../../audio/arrange';
import { mixLevels } from '../../audio/mix';
import { renderPcm } from '../../audio/renderAudio';
import { peakOf } from '../../audio/wav';
import { stripOf } from '../../state/mixer';
import type { Project } from '../../state/project';
import { measureLoudness, type Loudness } from '../../audio/fx/loudness';
import { partsOf, type Part } from '../meters/sections';

/** `over`: samples above full level, which a 16- or 24-bit file cuts off. */
export type Reading = Loudness & { over: number };
export interface Analysis { song: Project; after: Reading; /** The song without the effects of the master, when it has any. */ before: Reading | null; /** Each section by itself, as the song is now. */ parts: Part[] }
export interface State { phase: 'idle' | 'running' | 'failed'; share: number; message: string; result: Analysis | null }

/** The song with the effects of the master bypassed. They stay in the path, so nothing shifts in time. */
export const withoutMaster = (p: Project): Project => { const s = stripOf(p, 'master'); return { ...p, strips: { ...p.strips, master: { ...s, inserts: s.inserts.map((i) => ({ ...i, on: false })) } } }; };
/** Whether two states of a song sound the same through the master: only what is heard counts. */
export const sameSound = (a: Project, b: Project) => a.id === b.id && ([ 'sections', 'tracks', 'playback', 'timeSig', 'bpm', 'tempo', 'clips', 'blocks', 'patterns', 'strips', 'buses', 'master', 'automation'] as const).every((k) => a[k] === b[k]);

const RATE = 48000;
let state: State = { phase: 'idle', share: 0, message: '', result: null };
let stop: AbortController | null = null;
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const useAnalysis = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);

export const cancelAnalysis = () => stop?.abort();
export async function analyse(p: Project) {
  if (stop) return;
  const own = new AbortController(), both = stripOf(p, 'master').inserts.some((i) => i.on);
  stop = own;
  set({ phase: 'running', share: 0, message: '' });
  try {
    const read = async (song: Project, from: number) => {
      const pcm = await renderPcm(renderArrangement(song), { bpm: song.bpm, humanize: song.playback.humanize, mix: mixLevels(song), project: song, sampleRate: RATE, bits: 24, signal: own.signal, onProgress: (x: number) => set({ share: (from + x) / (both ? 2 : 1) }) });
      // Let the bar be drawn before the sums, which hold the page for a moment.
      await new Promise((ok) => { setTimeout(ok, 30); });
      if (own.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      return { ...measureLoudness(pcm, RATE), over: peakOf(pcm).over };
    };
    const after = await read(p, 0), before = both ? await read(withoutMaster(p), 1) : null;
    set({ phase: 'idle', result: { song: p, after, before, parts: partsOf(p, after.momentary) } });
  } catch (e) {
    if (own.signal.aborted) set({ phase: 'idle' });
    else set({ phase: 'failed', message: e instanceof Error ? e.message : 'The song could not be rendered.' });
  } finally { stop = null; }
}
