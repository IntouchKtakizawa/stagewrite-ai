import { liveArrangement, liveMix, thin } from '../../audio/frozen';
import { renderPcm } from '../../audio/renderAudio';
import type { Project } from '../../state/project';

/** What the number means for playing. */
export const speedText = (x: number) => x < 1 ? 'Slower than the song plays, so playback will probably skip. Freezing tracks helps' : `${x >= 10 ? Math.round(x) : (Math.floor(x * 10) / 10).toFixed(1)} times as fast as the song plays${x < 2 ? ', which is tight' : ''}`;

/** Seconds of the song that are tried. */
const PART = 6;
/**
 * How many times faster than it plays this device works out a part of the song, frozen channels included as
 * recordings. This is measured and not estimated, but away from playback: 1 would be too slow to play.
 */
export async function measureSpeed(p: Project, from: number, signal: AbortSignal): Promise<number> {
  const arr = liveArrangement(p), start = arr.total - from > 1920 ? from : 0, end = Math.min(arr.total, start + (PART * p.bpm * 480) / 60);
  const o = { bpm: p.bpm, humanize: p.playback.humanize, project: thin(p), mix: liveMix(p), range: { start, end }, sampleRate: 48000, bits: 24, tail: 0, signal } as const;
  let best = Infinity, seconds = 0;
  // The first round also loads the sounds.
  for (let i = 0; i < 3; i++) { const t = performance.now(), pcm = await renderPcm(arr, o); if (i) best = Math.min(best, performance.now() - t); seconds = pcm[0].length / 48000; }
  return seconds / (best / 1000);
}
