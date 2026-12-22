// Renders a song to audio faster than real time, with the same voices and mixing desk as playback.
import { PPQ } from '../music/timing';
import type { Arrangement } from './arrange';
import { MASTER_LATENCY, Player, seeded, type ChannelMix } from './player';
import { loadSamples, pathsFor } from './samples';
import { encodeWav, type BitDepth } from './wav';

export interface RenderOptions {
  bpm: number;
  humanize: boolean;
  mix: Record<string, ChannelMix>;
  sampleRate: 44100 | 48000;
  bits: BitDepth;
  /** Seconds kept after the last bar, for notes to ring out. */
  tail?: number;
  onProgress?: (share: number) => void;
  signal?: AbortSignal;
}

export const TAIL_SECONDS = 2;
/** Beyond this, browsers run out of memory for one recording. */
export const MAX_MINUTES = 20;
export const songSeconds = (arr: Pick<Arrangement, 'total'>, bpm: number) => (arr.total / PPQ) * (60 / bpm);

/** Seconds of music prepared at a time. Notes are only turned into sound just before they are due. */
const WINDOW = 2;
const MASTER_LEVEL = 0.9;

const aborted = () => new DOMException('Cancelled', 'AbortError');

/** The whole song as left and right samples. Rejects with an AbortError when cancelled. */
export async function renderPcm(arr: Arrangement, o: RenderOptions): Promise<Float32Array<ArrayBuffer>[]> {
  const seconds = songSeconds(arr, o.bpm);
  if (seconds <= 0) throw new Error('There is nothing to export yet.');
  if (seconds > MAX_MINUTES * 60) throw new Error(`Audio export is limited to ${MAX_MINUTES} minutes. This song lasts ${Math.ceil(seconds / 60)}.`);
  const tail = o.tail ?? TAIL_SECONDS;
  const frames = Math.round((seconds + tail) * o.sampleRate);
  const skip = Math.round(MASTER_LATENCY * o.sampleRate);
  const ctx = new OfflineAudioContext(2, frames + skip, o.sampleRate);
  // Muted parts need no work at all.
  const notes = arr.notes.filter((n) => o.mix[n.channel]?.gain !== 0);
  const { failed } = await loadSamples(pathsFor(notes), ctx);
  if (failed) throw new Error(`${failed} sound file${failed > 1 ? 's' : ''} could not be loaded, so the recording would have silent notes. Check your connection and try again.`);
  if (o.signal?.aborted) throw aborted();

  const player = new Player(ctx, { level: MASTER_LEVEL, maxVoices: 256, random: seeded(1) });
  player.setMix(o.mix);
  player.out.connect(ctx.destination);
  const spt = 60 / o.bpm / PPQ;
  let next = 0;
  const schedule = (until: number) => {
    while (next < notes.length && notes[next].tick * spt < until) {
      const n = notes[next++];
      player.perform(n, n.tick * spt, { seconds: n.dur * spt, humanize: o.humanize, earliest: ctx.currentTime });
    }
  };

  const buffer = await new Promise<AudioBuffer>((resolve, reject) => {
    // Without a next window the render simply stays suspended and is thrown away.
    o.signal?.addEventListener('abort', () => reject(aborted()), { once: true });
    if (typeof ctx.suspend === 'function') {
      schedule(WINDOW * 1.5);
      for (let at = WINDOW; at < seconds; at += WINDOW) {
        void ctx.suspend(at).then(() => {
          if (o.signal?.aborted) return;
          // Half a window of overlap, so a note is always in place before its time.
          schedule(at + WINDOW * 1.5);
          o.onProgress?.((at / (seconds + tail)) * 0.9);
          return ctx.resume();
        }).catch(reject);
      }
    } else schedule(Infinity);
    ctx.startRendering().then(resolve, reject);
  });
  if (o.signal?.aborted) throw aborted();

  const out = [0, 1].map((c) => buffer.getChannelData(c).slice(skip) as Float32Array<ArrayBuffer>);
  // Whatever still rings at the very end fades out instead of being cut.
  const fade = Math.min(frames, Math.round(0.25 * o.sampleRate));
  for (const ch of out) for (let i = 0; i < fade; i++) ch[frames - 1 - i] *= i / fade;
  return out;
}

export interface WavResult { blob: Blob; seconds: number; /** Highest sample before conversion, where 1 is full scale. */ peak: number }

export async function renderWav(arr: Arrangement, o: RenderOptions): Promise<WavResult> {
  const pcm = await renderPcm(arr, o);
  let peak = 0;
  for (const ch of pcm) for (const x of ch) { const a = Math.abs(x); if (a > peak) peak = a; }
  const blob = await encodeWav(pcm, o.sampleRate, o.bits, (d) => { if (o.signal?.aborted) throw aborted(); o.onProgress?.(0.9 + d * 0.1); });
  if (o.signal?.aborted) throw aborted();
  return { blob, seconds: pcm[0].length / o.sampleRate, peak };
}
