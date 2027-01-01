// Renders a song to audio faster than real time, with the same voices and mixing desk as playback.
import { TempoMap, tempoOf } from '../music/tempo';
import { getAsset } from '../state/assets';
import type { AudioClip } from '../state/daw';
import type { Project } from '../state/schema';
import type { Arrangement } from './arrange';
import type { PerformedNote } from './performance/types';
import { isPlain, loadAsset, loadBuffer, moved, shapeName } from './clips/buffers';
import { chainTail, effectOf } from './fx/registry';
import { isOfApp, loadPatches } from './instruments';
import { deskOf, type DeskSpec, type Wired } from './mix';
import { WARM_UP } from './master';
import { Player, seeded, type ChannelMix } from './player';
import { infoOf } from './library/catalogue';
import { prepareLibrary, releaseLines, ringOf as ringOfNote, unpin } from './library/load';
import { RESONANCE_TAIL } from './library/resonance';
import { performed } from './performance';
import { loadSamples, pathsFor } from './samples';
import { encodeWav, peakOf, type BitDepth } from './wav';

export interface RenderOptions {
  bpm: number;
  humanize: boolean;
  mix: Record<string, ChannelMix>;
  /** The song itself, for its tempo changes, effects, routing and automation. */
  project?: Pick<Project, 'bpm' | 'tempo'> & Wired;
  /** Levels of the whole mix, when this is one part of it: the band is then loosened up exactly as in the mix. */
  whole?: Record<string, ChannelMix>;
  /** Only this part of the song, in ticks. */
  range?: { start: number; end: number };
  sampleRate: 44100 | 48000;
  bits: BitDepth;
  /** Seconds kept after the last bar, for notes to ring out. 0 ends the file exactly on the bar line. */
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
const BAND: ReadonlySet<string> = new Set(['chords', 'bass', 'drums']);

const aborted = () => new DOMException('Cancelled', 'AbortError');

/** Seconds the effects of a song may ring after its end: along each channel's way through its buses, then the master. */
function ringOf(spec: DeskSpec): number {
  const buses = new Set(spec.buses.map((b) => b.id));
  const own = (id: string) => chainTail(spec.strips[id]?.inserts ?? []);
  const along = (id: string, seen: readonly string[]): number => {
    if (seen.includes(id)) return 0;
    const s = spec.strips[id], next = s ? [s.output, ...s.sends.map((x) => x.bus)].filter((b) => buses.has(b)) : [];
    return own(id) + Math.max(0, ...next.map((b) => along(b, [...seen, id])));
  };
  return Math.max(0, ...Object.keys(spec.strips).filter((id) => id !== 'master').map((id) => along(id, []))) + own('master');
}
/** Longest that a cymbal or a string that nobody damps is waited for. */
const RINGS = 6;
/** Seconds that recorded instruments go on after the end of what is exported. */
function notesRing(arr: Arrangement, tempo: TempoMap, from: number, end: number): number {
  const at = tempo.seconds(end);
  let most = 0;
  for (const n of arr.notes as readonly PerformedNote[]) {
    const patch = arr.patches?.[n.channel], info = patch?.type === 'samples' ? infoOf(patch.set) : undefined;
    if (!info || n.tick >= end || n.tick + n.dur <= from) continue;
    const begins = tempo.seconds(n.tick), ring = ringOfNote(info, n);
    // What rings by itself does so from when it is struck, and what is damped from when it is let go.
    const over = ring === Infinity ? begins + RINGS - at : tempo.seconds(Math.min(end, n.tick + n.dur)) + ring * 1.2 - at;
    most = Math.max(most, over + (n.play?.pedal && info.sound.resonance ? RESONANCE_TAIL : 0));
  }
  return Math.min(MAX_TAIL, most);
}
/** Seconds kept after the end of a song, unless told otherwise. */
export const tailOf = (p?: RenderOptions['project']) => (p ? Math.min(MAX_TAIL, Math.max(TAIL_SECONDS, ringOf(deskOf(p)))) : TAIL_SECONDS);

const deviceMemory = (typeof navigator !== 'undefined' && (navigator as { deviceMemory?: number }).deviceMemory) || 8;
/** Bytes an export may hold at once. A page that goes over what the browser allows is closed without a word. */
const MEMORY_LIMIT = Math.max(600, deviceMemory * 320) * 2 ** 20;
/** Bytes of decoded sound an export needs: the files it plays, and the result twice while it is copied out. */
export async function memoryNeeded(clips: readonly AudioClip[], seconds: number, rate: number): Promise<number> {
  const seen = new Set<string>();
  let total = seconds * rate * 2 * 4 * 2;
  for (const c of clips) {
    const key = shapeName(c);
    if (seen.has(key)) continue;
    seen.add(key);
    const a = await getAsset(c.asset);
    // A shaped file is held beside the original while it is made.
    if (a) total += a.seconds * rate * Math.min(2, a.channels) * 4 * (isPlain(c) ? 1 : 1 + c.stretch);
  }
  return total;
}

/** The whole song as left and right samples. Rejects with an AbortError when cancelled. */
export async function renderPcm(written: Arrangement, o: RenderOptions): Promise<Float32Array<ArrayBuffer>[]> {
  const owner = {};
  try { return await renderWith(performed(written), o, owner); } finally { unpin(owner); }
}
async function renderWith(arr: Arrangement, o: RenderOptions, /** Who holds on to the recordings of the library meanwhile. */ owner: object): Promise<Float32Array<ArrayBuffer>[]> {
  const tempo = o.project ? tempoOf(o.project) : new TempoMap(o.bpm);
  const from = Math.max(0, o.range?.start ?? 0), end = Math.min(arr.total, o.range?.end ?? arr.total);
  const seconds = end > from ? tempo.between(from, end) : 0;
  if (seconds <= 0) throw new Error('There is nothing to export yet.');
  if (seconds > MAX_MINUTES * 60) throw new Error(`Audio export is limited to ${MAX_MINUTES} minutes. This song lasts ${Math.ceil(seconds / 60)}.`);
  const spec = o.project && deskOf(o.project);
  // Reverbs and echoes ring for as long as they were set to, not for a fixed time.
  const tail = o.tail ?? Math.max(tailOf(o.project), notesRing(arr, tempo, from, end));
  const frames = Math.round((seconds + tail) * o.sampleRate);
  // Room for effects that answer late. How late is known once they are in place.
  const spare = Math.round(o.sampleRate * (0.5 + WARM_UP));
  // Muted parts need no work at all.
  const quiet = (mix: Record<string, ChannelMix>) => (channel: string) => { const m = mix[channel]; return !!m && !m.key && (m.silent || (m.gain === 0 && !spec?.strips[channel]?.sends.some((x) => x.pre))); };
  const silent = quiet(o.mix), unmixed = quiet(o.whole ?? o.mix);
  const random = seeded(1);
  const notes = arr.notes.filter((n) => (!silent(n.channel) || !unmixed(n.channel)) && n.tick < end && (n.tick >= from || n.tick + n.dur > from));
  const clips = (arr.clips ?? []).filter((c) => !silent(c.trackId) && c.start < end && tempo.seconds(c.start) + c.length > tempo.seconds(from));
  const need = await memoryNeeded(clips, seconds + tail, o.sampleRate);
  if (need > MEMORY_LIMIT) throw new Error(`This export would need about ${(need / 2 ** 30).toFixed(1)} GB of memory, more than the browser allows on this device. Export a shorter range at a time.`);
  const ctx = new OfflineAudioContext(2, frames + spare, o.sampleRate);
  const patches = Object.fromEntries(Object.entries(arr.patches ?? {}).filter(([id]) => !silent(id)));
  const { failed } = await loadSamples(pathsFor(notes.filter((n) => !silent(n.channel)), patches), ctx);
  if (failed) throw new Error(`${failed} sound file${failed > 1 ? 's' : ''} could not be loaded, so the recording would have silent notes. Check your connection and try again.`);
  // Held on to here, so nothing else that is loaded meanwhile can push them out.
  const sounds = new Map<AudioClip, AudioBuffer>(), gone = new Set<string>();
  for (const c of clips) {
    const b = gone.has(c.asset) ? null : await loadBuffer(c, o.sampleRate).catch(() => null);
    // The file is there and only its notes could not be moved. Leaving them as they were sung would be a different song.
    if (!b && moved(c) && !o.signal?.aborted && await loadAsset(c.asset, o.sampleRate).catch(() => null)) throw new Error(`The notes that were moved in "${c.name}" could not be made. Try again, or reset its notes in the audio editor.`);
    if (b) sounds.set(c, b); else gone.add(c.asset);
    if (o.signal?.aborted) throw aborted();
  }
  const heard = spec ? Object.entries(spec.strips).filter(([id]) => !silent(id)) : [];
  // Effects that are bypassed need nothing.
  const inserts = heard.flatMap(([, x]) => x.inserts.filter((i) => i.on && i.asset));
  const lost = (await Promise.all(inserts.map(async (i) => ((await loadAsset(i.asset!, o.sampleRate).catch(() => null)) ? null : effectOf(i.type)?.name ?? i.type)))).filter((n) => n !== null);
  if (lost.length) throw new Error(`An effect cannot be exported. ${lost[0]}: its audio file is not on this device. Choose the file again, or bypass or remove the effect.`);
  const missing = [...new Set([...gone, ...await loadPatches(Object.values(patches), ctx)])];
  if (missing.some(isOfApp)) throw new Error('A recorded instrument of this song could not be loaded, so the export would have silent notes. Check your connection and try again.');
  if (missing.length) throw new Error(`${missing.length} audio file${missing.length > 1 ? 's' : ''} of this song ${missing.length > 1 ? 'are' : 'is'} not on this device, so the export would have silence in ${missing.length > 1 ? 'their' : 'its'} place. Import ${missing.length > 1 ? 'them' : 'it'} again, or mute the clips.`);
  const library = await prepareLibrary({ notes: notes.filter((n) => !silent(n.channel)), patches, moves: arr.moves }, tempo, ctx, owner, { full: true, longer: releaseLines(spec?.lanes), room: MEMORY_LIMIT - need, signal: o.signal });
  if (o.signal?.aborted) throw aborted();
  if (library.missing.length) throw new Error(`${library.missing.map((id) => infoOf(id)?.name ?? id).join(', ')} could not be loaded, so the export would have silent notes. Check your connection and try again.`);
  if (need + library.bytes > MEMORY_LIMIT) throw new Error(`The instruments of this export need about ${((need + library.bytes) / 2 ** 30).toFixed(1)} GB of memory, more than the browser allows on this device. Export a shorter range, or a few tracks at a time.`);
  if (o.signal?.aborted) throw aborted();

  const player = new Player(ctx, { maxVoices: 256, random, tier: 3, desk: spec, mix: o.mix });
  let broken = '';
  player.desk.onFailure = (_insert, message) => { broken = message; };
  await player.desk.prepare();
  if (spec) player.desk.apply(spec);
  // An effect this version or device does not have would be passed by in silence.
  const absent = heard.flatMap(([id, s]) => { if (s.inserts.length) player.desk.stereo(id); return s.inserts.filter((i) => i.on && !player.desk.node(id, i.id)); });
  if (absent.length && !broken) throw new Error(`This song uses ${absent.length === 1 ? 'an effect that is' : 'effects that are'} not available here (${[...new Set(absent.map((i) => effectOf(i.type)?.name ?? i.type))].join(', ')}), so the export would not sound like the song. Bypass or remove ${absent.length === 1 ? 'it' : 'them'} and try again.`);
  player.patches = patches;
  player.setMoves(arr.moves);
  const skip = Math.round(player.desk.latency * o.sampleRate);
  player.out.connect(ctx.destination);
  const at0 = tempo.seconds(from), timeOf = (tick: number) => tempo.seconds(tick) - at0;
  player.prime(from, 0);
  for (const c of clips) {
    const time = timeOf(c.start), into = Math.max(0, -time), buffer = sounds.get(c);
    if (buffer) player.clip(c, buffer, Math.max(0, time), into, seconds - Math.max(0, time));
  }
  let lined = from;
  let next = 0;
  const schedule = (until: number) => {
    const to = Math.min(end, tempo.after(from, until));
    player.automate(lined, to, timeOf);
    lined = to;
    while (next < notes.length && timeOf(notes[next].tick) < until) {
      const n = notes[next++], time = timeOf(n.tick);
      if (silent(n.channel)) {
        // Draw the numbers this note would have used, so the ones that follow get their own.
        if (time >= 0) { if (o.humanize && !(n as PerformedNote).play && BAND.has(n.channel)) { random(); random(); } if (n.instrument === 'drums') random(); }
        continue;
      }
      const stop = Math.min(n.tick + n.dur, o.range ? end : Infinity);
      if (time >= 0) player.perform(n, time, { seconds: tempo.between(n.tick, stop), humanize: o.humanize, earliest: ctx.currentTime });
      else if (n.instrument !== 'drums') player.perform(n, 0, { seconds: tempo.between(from, stop), humanize: false, earliest: 0, offset: -time });
    }
  };

  const windowed = typeof ctx.suspend === 'function';
  schedule(windowed ? WINDOW * 1.5 : seconds);
  await player.desk.settle();
  const buffer = await new Promise<AudioBuffer>((resolve, reject) => {
    // Without a next window the render simply stays suspended and is thrown away.
    o.signal?.addEventListener('abort', () => reject(aborted()), { once: true });
    if (windowed) {
      for (let at = WINDOW; at < seconds; at += WINDOW) {
        void ctx.suspend(at).then(async () => {
          if (o.signal?.aborted) return;
          // Half a window of overlap, so a note is always in place before its time.
          schedule(at + WINDOW * 1.5);
          await player.desk.settle();
          o.onProgress?.((at / (seconds + tail)) * 0.9);
          return ctx.resume();
        }).catch(reject);
      }
    }
    ctx.startRendering().then(resolve, reject);
  });
  if (o.signal?.aborted) throw aborted();
  // Never hand over a mix that is not what was heard.
  if (broken) throw new Error(`An effect failed while exporting: ${broken}. Bypass or remove it and try again.`);

  const out = [0, 1].map((c) => buffer.getChannelData(c).slice(skip, skip + frames) as Float32Array<ArrayBuffer>);
  // Whatever still rings at the very end fades out instead of being cut.
  const fade = Math.min(frames, Math.round(Math.max(0.003, Math.min(0.25, tail)) * o.sampleRate));
  for (const ch of out) for (let i = 0; i < fade; i++) ch[frames - 1 - i] *= i / fade;
  return out;
}

export interface WavResult { blob: Blob; seconds: number; /** Highest sample before conversion, where 1 is full scale. */ peak: number; /** Samples above full scale, which 16 and 24 bits cut off. */ over: number }

/** Peak of a finished render. Rejects sound that no file can hold. */
export const measure = (pcm: readonly Float32Array[]) => valid(peakOf(pcm));
export function valid<T extends { peak: number }>(m: T): T {
  if (!Number.isFinite(m.peak)) throw new Error('An effect produced sound that is not valid, so nothing was saved. Bypass the effects one by one to find it.');
  return m;
}

export async function renderWav(arr: Arrangement, o: RenderOptions & { /** Applied to the finished sound. */ gain?: number }): Promise<WavResult> {
  const pcm = await renderPcm(arr, o);
  const { peak, over } = measure(pcm);
  const blob = await encodeWav(pcm, o.sampleRate, o.bits, (d) => { if (o.signal?.aborted) throw aborted(); o.onProgress?.(0.9 + d * 0.1); }, o.gain);
  if (o.signal?.aborted) throw aborted();
  return { blob, seconds: pcm[0].length / o.sampleRate, peak, over };
}
