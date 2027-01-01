// Freezing a channel: the same rendering as a bounce, kept at full precision and played in its place.
import { renderArrangement } from '../../audio/arrange';
import { importAudio } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { wholeLevels, withKeys } from '../../audio/mix';
import { renderPcm } from '../../audio/renderAudio';
import { loadSample, pathsFor } from '../../audio/samples';
import { encodeWav } from '../../audio/wav';
import type { Freeze } from '../../state/daw';
import { bounceSong, channelName, pansStereo } from '../../state/mixer';
import type { Project } from '../../state/project';
import type { BounceOptions } from './bounce';

export async function renderFreeze(p: Project, id: string, o: BounceOptions = {}): Promise<Freeze> {
  const made = bounceSong(p, id), whole = wholeLevels(p), silent = Object.fromEntries(Object.keys(whole).map((k) => [k, { gain: 0, pan: 0, silent: true }]));
  // Pan stays with the live channel, with its automation.
  const song = { ...made, automation: made.automation.filter((l) => !(l.channel === id && l.target === 'pan')), tracks: made.tracks.map((t) => (t.id === id ? { ...t, pan: 0 } : t)) };
  const own = engine.ctx?.sampleRate, sampleRate = o.sampleRate ?? (own === 44100 ? 44100 : 48000);
  const arr = renderArrangement(song);
  let pcm = await renderPcm(arr, { bpm: p.bpm, humanize: p.playback.humanize, project: song, mix: withKeys(song, { ...silent, [id]: { gain: 1, pan: 0 } }, whole), whole, sampleRate, bits: 32, onProgress: o.onProgress, signal: o.signal });
  if (!pcm.some((ch) => ch.some((v) => v !== 0))) throw new Error(`${channelName(p, id)} plays nothing, so there is nothing to freeze.`);
  // The middle of a mono channel is 3 dB down on both sides. Kept as mono, it goes through the same pan again.
  // Recorded instruments are stereo even where both sides are alike, and turn as stereo does.
  const ctx = new OfflineAudioContext(2, 1, sampleRate), stereo = (await Promise.all([...pathsFor(arr.notes.filter((n) => n.channel === id))].map((x) => loadSample(x, ctx).catch(() => null)))).some((b) => b && b.numberOfChannels > 1);
  if (!stereo && !pansStereo(p, id) && pcm[0].every((v, i) => v === pcm[1][i])) pcm = [pcm[0].map((v) => v * Math.SQRT2)];
  const file = await encodeWav(pcm, sampleRate, 32);
  if (o.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const { info } = await importAudio(await file.arrayBuffer(), `${channelName(p, id)} (frozen)`, 'audio/wav', 'freeze');
  return { asset: info.id, seconds: pcm[0].length / sampleRate };
}
