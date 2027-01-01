// Sound of the user's files, decoded and shaped as their clips ask: reversed, stretched, tuned. Each
// result is made once and shared by playback, export, the editors and the waveforms, so what is
// exported is the very sound that was heard.
import { assetBytes, getAsset, putAsset, readAudio, writeAudio, type AssetInfo, type AssetSource, type Peaks } from '../../state/assets';
import { isNeutral, type AudioClip, type TuneNote } from '../../state/daw';
import { decodeAiff, isAiff } from './aiff';
import { slicedLegs, sliceSound } from './slices';
import { forgetLong, loadLong, longBytes, PIECE_SECONDS, readyLong, type LongSound } from './long';
import { peaksOf } from './peaksRun';

/** What about a clip changes the samples themselves. Level, fades and position are applied while playing. */
export type Shape = Pick<AudioClip, 'asset' | 'reverse' | 'mono' | 'stretch' | 'pitch' | 'warp'> & Partial<Pick<AudioClip, 'tune' | 'character' | 'formants' | 'dips'>>;

const movedNames = new WeakMap<object, string>();
/** The notes that sound different from how they were sung, as a name for the result. Asked for while scheduling, so it is kept. */
export function moved(s: Pick<Shape, 'tune'>): string {
  if (!s.tune?.length) return '';
  let name = movedNames.get(s.tune);
  if (name === undefined) movedNames.set(s.tune, name = s.tune.filter((n) => !isNeutral(n)).map((n) => `${n.start}:${n.end}:${n.shift}:${n.drift}:${n.vibrato}`).join());
  return name;
}
const dipsOf = (s: Pick<Shape, 'dips'>) => s.dips?.filter((d) => d.db < 0) ?? [];
/** Whether the sound goes through the time-stretcher or the slicer at all. */
const worked = (s: Shape) => s.stretch !== 1 || !!s.pitch || !!s.warp.length || !!s.formants;
/** Settings that version 4 did not have. Empty where they make no difference, so the names of all other sounds stay as they were. */
const manner = (s: Shape) => [worked(s) && s.character, worked(s) && s.formants !== undefined && `f${s.formants}`, dipsOf(s).map((d) => `${d.start}:${d.end}:${d.db}`).join()].filter(Boolean).map((x) => `|${x}`).join('');
export const isPlain = (s: Shape) => !s.reverse && !s.mono && !worked(s) && !moved(s) && !dipsOf(s).length;
/** A name for the sound that a clip plays. Two clips with the same one play the same samples. */
export const shapeName = (s: Shape) => keyOf(s, 0);
const keyOf = (s: Shape, rate: number) => `${s.asset}|${rate}|${isPlain(s) ? '' : `${+s.reverse}${+s.mono}|${s.stretch}|${s.pitch}|${s.warp.map((w) => `${w.src}:${w.dst}`).join()}|${moved(s)}${manner(s)}`}`;

// ---------- a memory that forgets what was used longest ago ----------

const memory = (typeof navigator !== 'undefined' && (navigator as { deviceMemory?: number }).deviceMemory) || 8;
/** Bytes of decoded sound to hold on to. Tests make it small. */
export const budget = { bytes: (memory >= 8 ? 640 : memory >= 4 ? 320 : 160) * 2 ** 20 };
const ready = new Map<string, AudioBuffer>();
const pending = new Map<string, Promise<AudioBuffer | null>>();
/** Buffers the open song plays. These are never dropped, because playback cannot wait for them. */
let pinned = new Set<string>();
/** Recordings of the open song that are read from the disk instead, because there is no room for all of them. */
let streamed = new Set<string>();
/** Goes up when another song is opened, so that loading for the last one ends. */
let era = 0;
/** Goes up whenever the song says anew what it needs. Only the last one decides what is kept. */
let pins = 0;
const bytes = (b: AudioBuffer) => b.length * b.numberOfChannels * 4;

function trim() {
  let total = 0;
  for (const b of ready.values()) total += bytes(b);
  for (const [k, b] of ready) { if (total <= budget.bytes) return; if (!pinned.has(k)) { ready.delete(k); total -= bytes(b); } }
}
const remember = (key: string, b: AudioBuffer) => { ready.delete(key); ready.set(key, b); trim(); };
export const heldBytes = () => [...ready.values()].reduce((n, b) => n + bytes(b), longBytes());
/** What the open song needs of it, and how many of its recordings are read from the disk. */
export function memoryUse(): { held: number; song: number; streamed: number } {
  let song = longBytes();
  for (const k of pinned) { const b = ready.get(k); if (b) song += bytes(b); }
  return { held: heldBytes(), song, streamed: streamed.size };
}
/** Forget everything about a file, after it was deleted. */
export function forgetAsset(id: string) { for (const k of ready.keys()) if (k.startsWith(`${id}|`)) ready.delete(k); forgetLong(id); }
/** Give back the memory of the song that was open. Whatever the next one needs is loaded when it plays. */
export function forgetSong() { era++; pinned = new Set(); streamed = new Set(); ready.clear(); peakMemory.clear(); forgetLong(); }

/** The buffer if it is there now. For use while scheduling, where nothing can be waited for. */
export const readyBuffer = (s: Shape, rate: number): AudioBuffer | undefined => ready.get(keyOf(s, rate));
/** The same for playback, where a long recording may be on the disk. */
export const readySound = (s: Shape, rate: number): AudioBuffer | LongSound | undefined => { const key = keyOf(s, rate); return (streamed.has(key) ? readyLong(s.asset, rate) : undefined) ?? ready.get(key); };

/** Get a buffer ready. Null when the file is not on this device; rejects when it cannot be decoded. */
export function loadBuffer(s: Shape, rate: number): Promise<AudioBuffer | null> {
  const key = keyOf(s, rate), hit = ready.get(key);
  if (hit) { remember(key, hit); return Promise.resolve(hit); }
  let p = pending.get(key);
  if (!p) {
    p = make(s, rate).then((b) => { if (b) remember(key, b); return b; }).finally(() => pending.delete(key));
    pending.set(key, p);
  }
  return p;
}

const plain = (asset: string): Shape => ({ asset, reverse: false, mono: false, stretch: 1, pitch: 0, warp: [] });
export const loadAsset = (id: string, rate: number) => loadBuffer(plain(id), rate);
export const readyAsset = (id: string, rate: number) => readyBuffer(plain(id), rate);

/** Load all of these, and keep them until the next call. Returns the ids of files that are missing or broken. */
export async function loadShapes(shapes: readonly Shape[], rate: number, pin = true): Promise<string[]> {
  const unique = new Map(shapes.map((s) => [keyOf(s, rate), s])), bad = new Set<string>(), mine = era;
  if (pin) {
    // Kept until it is known which of them have to go.
    pinned = new Set([...pinned, ...unique.keys()]);
    const turn = ++pins, long = await tooMuch(shapes, rate);
    if (mine !== era) return [];
    if (turn === pins) { streamed = new Set(long.keys()); pinned = new Set([...unique.keys()].filter((k) => !streamed.has(k))); }
    // One at a time, because each is held whole while it is cut up.
    for (const [key, { asset }] of long) {
      const s = await loadLong(asset, rate, () => assetBytes(asset).then((b) => (b ? decode(b, rate) : null)).catch(() => null));
      if (mine !== era) return [];
      if (s) { unique.delete(key); if (streamed.has(key)) ready.delete(key); } else if (turn === pins) { streamed.delete(key); pinned.add(key); }
    }
    trim();
  }
  // Two at a time: decoding needs a lot of memory for a moment.
  const queue = [...unique.values()];
  await Promise.all([0, 1].map(async () => { for (let s = queue.shift(); s && mine === era; s = queue.shift()) { const asset = s.asset; if (!await loadBuffer(s, rate).catch(() => null)) bad.add(asset); } }));
  return [...bad];
}

/** Recordings to leave on the disk so that the rest fits in memory, longest first. None when everything fits. */
async function tooMuch(shapes: readonly (Shape & { loopLength?: number })[], rate: number): Promise<Map<string, Shape>> {
  const sizes = new Map<string, { s: Shape; size: number; long: boolean }>();
  for (const s of shapes) {
    const key = keyOf(s, rate), have = sizes.get(key);
    // What is looped, reversed or stretched has to be there as a whole.
    if (have) { have.long &&= !s.loopLength; continue; }
    const b = ready.get(key), a = b ? null : await getAsset(s.asset).catch(() => undefined), seconds = b?.duration ?? a?.seconds ?? 0;
    sizes.set(key, { s, size: b ? bytes(b) : seconds * rate * Math.min(2, a?.channels ?? 2) * 4 * (isPlain(s) ? 1 : s.stretch), long: isPlain(s) && !s.loopLength && seconds > PIECE_SECONDS * 4 });
  }
  let total = 0;
  for (const x of sizes.values()) total += x.size;
  const out = new Map<string, Shape>();
  for (const [key, x] of [...sizes].sort((a, b) => b[1].size - a[1].size)) { if (total <= budget.bytes) break; if (x.long) { out.set(key, x.s); total -= x.size; } }
  return out;
}

/**
 * One voice that keeps its formants is moved the way the note editor does it, which measured nearer to a real voice
 * at the new pitch than the time-stretcher. What lies between the notes moves along.
 */
export function sung(s: Shape): Shape {
  if (s.character !== 'voice' || s.formants === undefined || !s.pitch) return s;
  const tune: TuneNote[] = [];
  let at = 0;
  const rest = (end: number) => { if (end > at) tune.push({ id: `rest${tune.length}`, start: at, end, shift: s.pitch, drift: 1, vibrato: 1 }); };
  for (const n of [...s.tune ?? []].sort((a, b) => a.start - b.start)) { rest(n.start); tune.push({ ...n, shift: n.shift + s.pitch }); at = Math.max(at, n.end); }
  rest(LONGEST);
  return { ...s, pitch: 0, tune };
}
/** Longer than any recording, in seconds. */
const LONGEST = 36_000;

async function make(wanted: Shape, rate: number): Promise<AudioBuffer | null> {
  const s = sung(wanted);
  if (isPlain(s)) { const b = await assetBytes(s.asset); return b ? decode(b, rate) : null; }
  const file = await loadAsset(s.asset, rate);
  if (!file || !moved(s)) return file && shape(file, s);
  // Moving notes takes the longest, so its result is kept apart from what is done to it next.
  const only = { ...plain(s.asset), tune: s.tune };
  if (keyOf(only, rate) === keyOf(s, rate)) return (await import('./tuneRun')).tuneBuffer(s.asset, file, s.tune!);
  const tuned = await loadBuffer(only, rate);
  return tuned && shape(tuned, s);
}

// ---------- decoding ----------

/** Said of a file that the browser gives no reason for. */
export const UNKNOWN_SOUND = 'This browser cannot read the sound in this file. WAV, MP3 and FLAC work everywhere.';
/** Turn a file into samples at `rate`. The file itself is left as it is. */
export async function decode(file: ArrayBuffer, rate: number): Promise<AudioBuffer> {
  if (isAiff(file)) {
    const pcm = decodeAiff(file);
    const own = new AudioBuffer({ numberOfChannels: Math.min(2, pcm.channels.length), length: Math.max(1, pcm.channels[0].length), sampleRate: pcm.sampleRate });
    for (let c = 0; c < own.numberOfChannels; c++) own.copyToChannel(pcm.channels[c], c);
    return resample(own, rate);
  }
  try { return await new OfflineAudioContext(1, 1, rate).decodeAudioData(file.slice(0)); }
  catch (e) { throw new Error(UNKNOWN_SOUND, { cause: e }); }
}

async function resample(b: AudioBuffer, rate: number): Promise<AudioBuffer> {
  if (b.sampleRate === rate) return b;
  const ctx = new OfflineAudioContext(b.numberOfChannels, Math.max(1, Math.round(b.duration * rate)), rate);
  const src = ctx.createBufferSource();
  src.buffer = b;
  src.connect(ctx.destination);
  src.start();
  return ctx.startRendering();
}

/** The rate a file was made at, where its header says so. Decoding hides it. */
export function nativeRate(file: ArrayBuffer): number | null {
  const v = new DataView(file), tag = (at: number) => (at + 4 <= v.byteLength ? String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3)) : '');
  if (tag(0) === 'RIFF') for (let at = 12; at + 16 <= v.byteLength; at += 8 + v.getUint32(at + 4, true) + (v.getUint32(at + 4, true) & 1)) if (tag(at) === 'fmt ') return v.getUint32(at + 12, true);
  if (tag(0) === 'fLaC' && v.byteLength > 22) return (v.getUint8(18) << 12) | (v.getUint8(19) << 4) | (v.getUint8(20) >> 4);
  return null;
}

/** Take in a file: check that it can be played, store it as it is and draw its waveform. */
export async function importAudio(file: ArrayBuffer, name: string, type: string, source: AssetSource = 'import'): Promise<{ info: AssetInfo; buffer: AudioBuffer }> {
  const rate = nativeRate(file) ?? 48000;
  const buffer = await decode(file, rate >= 8000 && rate <= 96000 ? rate : 48000);
  if (!buffer.length || !buffer.duration) throw new Error('There is no sound in this file.');
  const info = await putAsset(file, { name, type, seconds: buffer.duration, sampleRate: rate, channels: buffer.numberOfChannels, source }, await peaksOf(buffer));
  return { info, buffer };
}

const peakMemory = new Map<string, Promise<Peaks | null>>();
/** Waveform of a file as it is stored. Kept in the database, so opening a song does not decode everything. */
export function loadPeaks(id: string): Promise<Peaks | null> {
  let p = peakMemory.get(id);
  if (!p) {
    p = (async () => {
      const kept = await readAudio<Peaks>('peaks', id);
      if (kept) return kept;
      const info = await getAsset(id), b = info && await loadAsset(id, 48000).catch(() => null);
      if (!b) return null;
      const made = await peaksOf(b);
      await writeAudio([['peaks', id, made]]).catch(() => { /* drawn again next time */ });
      return made;
    })();
    // A file that arrives later, from a package say, gets another chance.
    void p.then((x) => { if (!x) peakMemory.delete(id); }, () => peakMemory.delete(id));
    peakMemory.set(id, p);
  }
  return p;
}

// ---------- reversing, stretching and tuning ----------

export interface Leg { from: number; to: number; at: number; end: number }
/** How the source, in seconds, is laid out over the result: straight stretches from one warp point to the next. */
export function warpLegs(seconds: number, s: Timing): Leg[] {
  const cells = cellsOf(seconds, s);
  return isSliced(s) ? slicedLegs(cells, !!s.reverse) : cells;
}
export type Timing = Pick<Shape, 'stretch' | 'warp' | 'character'> & Partial<Pick<Shape, 'reverse'>>;
/** Drums are cut at the markers. Without any there is nothing to cut at, and they are stretched in short pieces. */
export const isSliced = (s: Pick<Shape, 'warp' | 'character'>) => s.character === 'drums' && s.warp.length > 0;
/** From one marker to the next. */
function cellsOf(seconds: number, s: Pick<Shape, 'stretch' | 'warp'>): Leg[] {
  // A marker may hold the very end. Decoding can make a file a little shorter than its header says.
  const points = s.warp.filter((w) => w.src > 0 && w.src < seconds + 0.05 && w.dst > 0).map((w) => (w.src > seconds ? { ...w, src: seconds } : w));
  const legs: Leg[] = [];
  let from = 0, at = 0;
  for (const w of points) { const end = w.dst * s.stretch; if (end - at < 0.001) continue; legs.push({ from, to: w.src, at, end }); from = w.src; at = end; }
  if (seconds - from > 1e-6 || !legs.length) legs.push({ from, to: seconds, at, end: at + (seconds - from) * s.stretch });
  return legs;
}
export const shapedSeconds = (seconds: number, s: Timing) => { const l = warpLegs(seconds, s); return l[l.length - 1].end; };

async function shape(b: AudioBuffer, s: Shape): Promise<AudioBuffer> {
  const count = s.mono ? 1 : b.numberOfChannels;
  const out = new AudioBuffer({ numberOfChannels: count, length: b.length, sampleRate: b.sampleRate });
  for (let c = 0; c < count; c++) {
    const to = out.getChannelData(c);
    if (s.mono && b.numberOfChannels > 1) { const l = b.getChannelData(0), r = b.getChannelData(1); for (let i = 0; i < to.length; i++) to[i] = (l[i] + r[i]) / 2; } else to.set(b.getChannelData(c));
    lower(to, dipsOf(s), b.sampleRate);
    if (s.reverse) to.reverse();
  }
  if (!worked(s)) return out;
  const { stretchBuffer, VOICE_BLOCK, DRUM_BLOCK } = await import('./stretch'), how = { block: s.character === 'voice' ? VOICE_BLOCK : s.character === 'drums' ? DRUM_BLOCK : undefined, formants: s.pitch || s.formants ? s.formants : undefined };
  if (!isSliced(s)) return stretchBuffer(out, warpLegs(out.duration, s), s.pitch, how);
  // The pitch is moved first, at the speed it was played. Then only whole pieces are laid out.
  const { duration } = out, whole = s.pitch || s.formants ? await stretchBuffer(out, [{ from: 0, to: duration, at: 0, end: duration }], s.pitch, how) : out;
  const made = sliceSound(Array.from({ length: count }, (_, c) => whole.getChannelData(c)), b.sampleRate, cellsOf(duration, s), s.reverse);
  const laid = new AudioBuffer({ numberOfChannels: count, length: made[0].length, sampleRate: b.sampleRate });
  made.forEach((x, c) => laid.copyToChannel(x, c));
  return laid;
}

/** Turns parts of a sound down, with short fades inside each part. */
export function lower(x: Float32Array, dips: readonly { start: number; end: number; db: number }[], rate: number) {
  for (const d of dips) {
    const from = Math.max(0, Math.round(d.start * rate)), to = Math.min(x.length, Math.round(d.end * rate)), fade = Math.max(1, Math.min(0.03 * rate, (to - from) / 3)), g = 10 ** (d.db / 20);
    for (let i = from; i < to; i++) x[i] *= 1 - (1 - g) * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, (i - from) / fade, (to - 1 - i) / fade)));
  }
}
