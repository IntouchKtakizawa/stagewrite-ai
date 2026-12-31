// Renders a song to audio faster than real time, with the same voices and mixing desk as playback.
import { TempoMap, tempoOf } from '../music/tempo';
import type { Project } from '../state/schema';
import type { Arrangement } from './arrange';
import { loadShapes, readyBuffer } from './clips/buffers';
import { chainTail } from './fx/registry';
import { loadPatches } from './instruments';
import { deskOf } from './mix';
import { Player, seeded, type ChannelMix } from './player';
import { loadSamples, pathsFor } from './samples';
import { encodeWav, type BitDepth } from './wav';

export interface RenderOptions {
  bpm: number;
  humanize: boolean;
  mix: Record<string, ChannelMix>;
  /** The song itself, for its tempo changes, effects, routing and automation. */
  project?: Pick<Project, 'bpm' | 'tempo' | 'tracks' | 'strips' | 'buses' | 'master' | 'automation'>;
  /** Only this part of the song, in ticks. */
  range?: { start: number; end: number };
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
export const songSeconds = (arr: Pick<Arrangement, 'total'>, bpm: number, tempo = new TempoMap(bpm)) => tempo.seconds(arr.total);
/** Longest that effects may add to the end of a recording. */
const MAX_TAIL = 20;

/** Seconds of music prepared at a time. Notes are only turned into sound just before they are due. */
const WINDOW = 2;

const aborted = () => new DOMException('Cancelled', 'AbortError');

/** The whole song as left and right samples. Rejects with an AbortError when cancelled. */
export async function renderPcm(arr: Arrangement, o: RenderOptions): Promise<Float32Array<ArrayBuffer>[]> {
  const tempo = o.project ? tempoOf(o.project) : new TempoMap(o.bpm);
  const from = Math.max(0, o.range?.start ?? 0), end = Math.min(arr.total, o.range?.end ?? arr.total);
  const seconds = end > from ? tempo.between(from, end) : 0;
  if (seconds <= 0) throw new Error('There is nothing to export yet.');
  if (seconds > MAX_MINUTES * 60) throw new Error(`Audio export is limited to ${MAX_MINUTES} minutes. This song lasts ${Math.ceil(seconds / 60)}.`);
  const spec = o.project && deskOf(o.project);
  // Reverbs and echoes ring for as long as they were set to, not for a fixed time.
  const ring = spec ? Math.max(0, ...Object.entries(spec.strips).filter(([id]) => id !== 'master').map(([, s]) => chainTail(s.inserts))) + chainTail(spec.strips.master?.inserts ?? []) : 0;
  const tail = o.tail ?? Math.min(MAX_TAIL, Math.max(TAIL_SECONDS, ring));
  const frames = Math.round((seconds + tail) * o.sampleRate);
  // Room for effects that answer late. How late is known once they are in place.
  const spare = Math.round(o.sampleRate * 0.5);
  const ctx = new OfflineAudioContext(2, frames + spare, o.sampleRate);
  // Muted parts need no work at all.
  const silent = (channel: string) => { const m = o.mix[channel]; return !!m && (m.silent || (m.gain === 0 && !spec?.strips[channel]?.sends.some((x) => x.pre))); };
  const notes = arr.notes.filter((n) => !silent(n.channel) && n.tick < end && (n.tick >= from || n.tick + n.dur > from));
  const clips = (arr.clips ?? []).filter((c) => !silent(c.trackId) && c.start < end && tempo.seconds(c.start) + c.length > tempo.seconds(from));
  const patches = Object.fromEntries(Object.entries(arr.patches ?? {}).filter(([id]) => !silent(id)));
  const { failed } = await loadSamples(pathsFor(notes), ctx);
  if (failed) throw new Error(`${failed} sound file${failed > 1 ? 's' : ''} could not be loaded, so the recording would have silent notes. Check your connection and try again.`);
  const missing = [...await loadShapes(clips, o.sampleRate, false), ...await loadPatches(Object.values(patches), ctx)];
  if (missing.length) throw new Error(`${missing.length} audio file${missing.length > 1 ? 's' : ''} of this song ${missing.length > 1 ? 'are' : 'is'} not on this device, so the export would have silence in ${missing.length > 1 ? 'their' : 'its'} place. Import ${missing.length > 1 ? 'them' : 'it'} again, or mute the clips.`);
  // Held on to here, so nothing else that is loaded meanwhile can push them out.
  const sounds = new Map(clips.map((c) => [c, readyBuffer(c, o.sampleRate)]));
  if (o.signal?.aborted) throw aborted();

  const player = new Player(ctx, { maxVoices: 256, random: seeded(1), desk: spec, mix: o.mix });
  let broken = '';
  player.desk.onFailure = (_insert, message) => { broken = message; };
  await player.desk.prepare();
  if (spec) player.desk.apply(spec);
  player.patches = patches;
  const skip = Math.round(player.desk.latency * o.sampleRate);
  player.out.connect(ctx.destination);
  const at0 = tempo.seconds(from), timeOf = (tick: number) => tempo.seconds(tick) - at0;
  player.desk.prime(from, 0);
  for (const c of clips) {
    const time = timeOf(c.start), into = Math.max(0, -time), buffer = sounds.get(c);
    if (buffer) player.clip(c, buffer, Math.max(0, time), into, seconds - Math.max(0, time));
  }
  let lined = from;
  let next = 0;
  const schedule = (until: number) => {
    const to = Math.min(end, tempo.after(from, until));
    player.desk.automate(lined, to, timeOf);
    lined = to;
    while (next < notes.length && timeOf(notes[next].tick) < until) {
      const n = notes[next++], time = timeOf(n.tick), stop = Math.min(n.tick + n.dur, o.range ? end : Infinity);
      if (time >= 0) player.perform(n, time, { seconds: tempo.between(n.tick, stop), humanize: o.humanize, earliest: ctx.currentTime });
      else if (n.instrument !== 'drums') player.perform(n, 0, { seconds: tempo.between(from, stop), humanize: false, earliest: 0, offset: -time });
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
    } else schedule(seconds);
    ctx.startRendering().then(resolve, reject);
  });
  if (o.signal?.aborted) throw aborted();
  // Never hand over a mix that is not what was heard.
  if (broken) throw new Error(`An effect failed while exporting: ${broken}. Bypass or remove it and try again.`);

  const out = [0, 1].map((c) => buffer.getChannelData(c).slice(skip, skip + frames) as Float32Array<ArrayBuffer>);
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
