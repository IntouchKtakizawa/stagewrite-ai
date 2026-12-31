// Small files, made by the encoder that is part of the browser. Which one that is differs: AAC in Chrome,
// Edge and Safari on most computers and phones, only Opus in Firefox, and none in older browsers.
import { AAC_FRAME, aacConfig, m4aFile } from './m4a';
import { OPUS_RATE, oggFile } from './ogg';
import type { Tags } from './tags';

export type LossyType = 'm4a' | 'opus';
export type Kbps = 128 | 192 | 256;
const CODEC = { m4a: 'mp4a.40.2', opus: 'opus' } as const;

const configOf = (type: LossyType, rate: number, channels: number, kbps: Kbps): AudioEncoderConfig => ({ codec: CODEC[type], sampleRate: rate, numberOfChannels: channels, bitrate: kbps * 1000 });

let known: Promise<LossyType | null> | null = null;
/** The small kind of file this browser can make, if any. */
export const lossyType = () => (known ??= (async () => {
  if (typeof AudioEncoder === 'undefined') return null;
  for (const [type, rates] of [['m4a', [44100, 48000]], ['opus', [OPUS_RATE]]] as const) {
    const can = await Promise.all(rates.flatMap((rate) => ([128, 192, 256] as const).map((kbps) => AudioEncoder.isConfigSupported(configOf(type, rate, 2, kbps)).then((r) => r.supported === true, () => false))));
    if (can.every(Boolean)) return type;
  }
  return null;
})());

interface Packet { data: Uint8Array<ArrayBuffer>; frames: number }
const PIECE = 9600;

/** Sends sound through the encoder. `sample` gives any sample, also past the end. */
async function packetsOf(config: AudioEncoderConfig, frames: number, sample: (channel: number, i: number) => number, onStep?: (done: number) => void): Promise<{ packets: Packet[]; config?: Uint8Array<ArrayBuffer> }> {
  const { sampleRate: rate, numberOfChannels: channels } = config, packets: Packet[] = [];
  let about: Uint8Array<ArrayBuffer> | undefined, failure: Error | null = null;
  const encoder = new AudioEncoder({
    output(chunk, more) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      packets.push({ data, frames: Math.round(((chunk.duration ?? 0) * rate) / 1e6) });
      const d = more?.decoderConfig?.description;
      if (d && !about) about = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice();
    },
    error(e) { failure = e; },
  });
  try {
    encoder.configure(config);
    for (let from = 0; from < frames; from += PIECE) {
      const n = Math.min(PIECE, frames - from), data = new Float32Array(n * channels);
      for (let c = 0; c < channels; c++) for (let i = 0; i < n; i++) data[c * n + i] = Math.max(-1, Math.min(1, sample(c, from + i)));
      const piece = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: n, numberOfChannels: channels, timestamp: Math.round((from * 1e6) / rate), data });
      encoder.encode(piece);
      piece.close();
      // Not faster than it can keep up with, or the whole song would wait in memory.
      while (encoder.encodeQueueSize > 16 && !failure) await new Promise((r) => { setTimeout(r, 1); });
      if (failure) throw failure;
      onStep?.(from / frames);
    }
    await encoder.flush();
  } catch (e) {
    throw failure ?? e;
  } finally { if (encoder.state !== 'closed') encoder.close(); }
  if (!packets.length) throw new Error('This browser made an empty file. Export FLAC or WAV instead.');
  return { packets, config: about };
}

const leads = new Map<string, number>();
/**
 * Samples that an AAC encoder puts before the sound. No browser says how many, and they differ, so a click
 * is sent through and looked for. Without a decoder to look with, a file begins with a moment of silence.
 */
async function leadOf(config: AudioEncoderConfig, about: Uint8Array<ArrayBuffer>): Promise<number> {
  const key = `${config.sampleRate} ${config.bitrate}`, before = leads.get(key);
  if (before !== undefined) return before;
  let lead = 0;
  try {
    const at = 12000, { packets } = await packetsOf(config, 24000, (_c, i) => (i === at ? 0.9 : 0));
    let seen = 0, top = 0, place = at;
    const decoder = new AudioDecoder({
      output(sound) {
        const x = new Float32Array(sound.numberOfFrames);
        sound.copyTo(x, { planeIndex: 0, format: 'f32-planar' });
        x.forEach((v, i) => { if (Math.abs(v) > top) { top = Math.abs(v); place = seen + i; } });
        seen += x.length;
        sound.close();
      },
      error() { top = 0; },
    });
    decoder.configure({ codec: config.codec, sampleRate: config.sampleRate, numberOfChannels: config.numberOfChannels, description: about });
    packets.forEach((p, i) => decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round((i * AAC_FRAME * 1e6) / config.sampleRate), data: p.data })));
    await decoder.flush();
    decoder.close();
    if (top > 0.1 && place >= at && place - at <= 4 * AAC_FRAME) lead = place - at;
  } catch { /* Then nothing is skipped. */ }
  leads.set(key, lead);
  return lead;
}

export interface LossyOptions { type: LossyType; rate: number; kbps: Kbps; tags?: Tags; gain?: number; onStep?: (done: number) => void }

export async function encodeLossy(sound: readonly Float32Array[], { type, rate, kbps, tags, gain = 1, onStep }: LossyOptions): Promise<Blob> {
  const frames = sound[0].length, channels = sound.length, config = configOf(type, rate, channels, kbps);
  // A little silence after the end pushes out what the encoder still holds.
  const { packets, config: about } = await packetsOf(config, frames + 4 * AAC_FRAME, (c, i) => (i < frames ? sound[c][i] * gain : 0), onStep);
  if (type === 'opus') {
    if (!about) throw new Error('This browser did not describe the file it made. Export FLAC or WAV instead.');
    return oggFile({ packets, head: about, frames }, tags);
  }
  const setup = about ?? Uint8Array.from(aacConfig(rate, channels));
  return m4aFile({ packets: packets.map((p) => p.data), config: setup, rate, channels, frames, lead: await leadOf(config, setup), bitrate: kbps * 1000 }, tags);
}
