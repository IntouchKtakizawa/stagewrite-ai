// Turns one channel into a recording: rendered through its effects, faster than real time, stored like
// any other file and put on a track of its own.
import { renderArrangement } from '../../audio/arrange';
import { importAudio } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { keysOf, wholeLevels, withKeys } from '../../audio/mix';
import { renderPcm } from '../../audio/renderAudio';
import { encodeWav } from '../../audio/wav';
import { tempoOf } from '../../music/tempo';
import { bounceSong, channelName, type Bounced } from '../../state/mixer';
import type { Project } from '../../state/project';

export interface BounceOptions { onProgress?: (share: number) => void; signal?: AbortSignal; sampleRate?: 44100 | 48000 }

/** Loudest sample a file may hold. */
const FULL = 0.99;
/** Quieter than this at the end of the song, nothing is worth mentioning. */
const AUDIBLE = 0.003;

/** `rings` says that the sound goes on past the end of the song, where the new clip stops. */
export async function bounceChannel(p: Project, id: string, o: BounceOptions = {}): Promise<Bounced & { rings: boolean }> {
  const song = bounceSong(p, id), arr = renderArrangement(song), whole = wholeLevels(p), silent = Object.fromEntries(Object.keys(whole).map((k) => [k, { gain: 0, pan: 0, silent: true }]));
  const mix = withKeys(song, { ...silent, [id]: { gain: 1, pan: song.tracks.find((t) => t.id === id)?.pan ?? 0 } }, whole);
  const own = engine.ctx?.sampleRate, sampleRate = o.sampleRate ?? (own === 44100 ? 44100 : 48000);
  const pcm = await renderPcm(arr, { bpm: p.bpm, humanize: p.playback.humanize, project: song, mix, sampleRate, bits: 24, onProgress: o.onProgress, signal: o.signal });
  const seconds = tempoOf(p).seconds(arr.total), end = Math.round(seconds * sampleRate);
  let peak = 0, after = 0;
  for (const ch of pcm) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > peak) peak = a; if (i >= end && a > after) after = a; }
  if (!peak) throw new Error(`${channelName(p, id)} plays nothing, so there is nothing to bounce.`);
  const gain = Math.max(1, peak / FULL);
  if (gain > 1) for (const ch of pcm) for (let i = 0; i < ch.length; i++) ch[i] /= gain;
  const file = await encodeWav(pcm, sampleRate, 24);
  if (o.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const { info } = await importAudio(await file.arrayBuffer(), `${channelName(p, id)} (bounced)`, 'audio/wav', 'bounce');
  return { asset: info.id, seconds, gain, rings: after > AUDIBLE };
}

/** The parts of a song that decide what a bounce sounds like. */
const heard = (p: Project, id: string) => [...[...keysOf(p, [id])].sort().map((k) => p.strips[k]), p.id, p.sections, p.tracks.find((t) => t.id === id)?.patch, p.tracks.find((t) => t.id === id)?.instrument, p.clips, p.blocks, p.patterns, p.tempo, p.bpm, p.timeSig, p.playback, p.strips[id], p.automation];
/** Whether a bounce of `then` is still true of `now`. */
export const stillTrue = (then: Project, now: Project, id: string) => { const a = heard(then, id), b = heard(now, id); return a.every((x, i) => x === b[i]); };
