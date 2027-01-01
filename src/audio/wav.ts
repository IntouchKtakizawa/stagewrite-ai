// WAV files from rendered audio.
import { wavInfo, type Tags } from './encode/tags';

/** 16 and 24 are whole numbers and end at full scale. 32 is floating point, which has room above it. */
export type BitDepth = 16 | 24 | 32;

const headerBytes = (bits: BitDepth) => (bits === 32 ? 58 : 44);
/** Bytes a stereo recording of this length takes. */
export const wavBytes = (seconds: number, rate: number, bits: BitDepth, channels = 2) => headerBytes(bits) + Math.round(seconds * rate) * channels * (bits / 8);

function header(frames: number, channels: number, rate: number, bits: BitDepth, after = 0): Uint8Array<ArrayBuffer> {
  // Floating point asks for a longer description and a count of the samples.
  const float = bits === 32, length = headerBytes(bits);
  const h = new DataView(new ArrayBuffer(length));
  const block = channels * (bits / 8), size = frames * block;
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) h.setUint8(at + i, s.charCodeAt(i)); };
  tag(0, 'RIFF'); h.setUint32(4, length - 8 + size + after, true); tag(8, 'WAVE');
  tag(12, 'fmt '); h.setUint32(16, float ? 18 : 16, true); h.setUint16(20, float ? 3 : 1, true); h.setUint16(22, channels, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * block, true); h.setUint16(32, block, true); h.setUint16(34, bits, true);
  if (float) { tag(38, 'fact'); h.setUint32(42, 4, true); h.setUint32(46, frames, true); }
  tag(length - 8, 'data'); h.setUint32(length - 4, size, true);
  return new Uint8Array(h.buffer);
}

/**
 * Samples as interleaved little-endian PCM. 16-bit gets triangular dither, so quiet tails fade
 * into even noise instead of crackling; true silence stays silent. Whatever lies above full scale is
 * cut off in 16 and 24 bits: measure with `peakOf` first. 32-bit samples are written as they are.
 * `gain` is applied on the way.
 */
export function encodePcm(channels: readonly Float32Array[], from: number, to: number, bits: BitDepth, random: () => number = Math.random, gain = 1): Uint8Array<ArrayBuffer> {
  const n = channels.length;
  const out = new Uint8Array((to - from) * n * (bits / 8));
  const view = new DataView(out.buffer);
  let at = 0;
  if (bits === 32) {
    for (let i = from; i < to; i++) for (let c = 0; c < n; c++) { view.setFloat32(at, channels[c][i] * gain, true); at += 4; }
    return out;
  }
  const top = 2 ** (bits - 1) - 1;
  for (let i = from; i < to; i++) {
    for (let c = 0; c < n; c++) {
      const x = channels[c][i] * gain;
      const dither = bits === 16 && x !== 0 ? random() - random() : 0;
      const v = Math.max(-top - 1, Math.min(top, Math.round(x * top + dither)));
      if (bits === 16) { view.setInt16(at, v, true); at += 2; }
      else { out[at] = v & 255; out[at + 1] = (v >> 8) & 255; out[at + 2] = (v >> 16) & 255; at += 3; }
    }
  }
  return out;
}

/** Highest sample, where 1 is full scale, and how many lie above it. NaN when the sound is not valid. */
export function peakOf(channels: readonly Float32Array[]): { peak: number; over: number } {
  let peak = 0, over = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) {
    const a = Math.abs(ch[i]);
    if (a > peak) peak = a; else if (a !== a) return { peak: NaN, over: 0 };
    if (a > 1) over++;
  }
  return { peak, over };
}

const CHUNK = 1 << 18;

/** Build the file a piece at a time, giving the page a turn in between. What `tags` say goes after the sound. */
export async function encodeWav(channels: readonly Float32Array[], rate: number, bits: BitDepth, onStep?: (done: number) => void, gain = 1, tags?: Tags): Promise<Blob> {
  const frames = channels[0].length, info = wavInfo(tags, rate, frames);
  // Whatever follows the sound begins at an even place.
  const gap = info.length ? (frames * channels.length * (bits / 8)) % 2 : 0;
  const parts: BlobPart[] = [header(frames, channels.length, rate, bits, gap + info.length)];
  for (let from = 0; from < frames; from += CHUNK) {
    parts.push(encodePcm(channels, from, Math.min(frames, from + CHUNK), bits, Math.random, gain));
    onStep?.(Math.min(1, (from + CHUNK) / frames));
    await new Promise((r) => { setTimeout(r); });
  }
  if (info.length) parts.push(new Uint8Array(gap), info);
  return new Blob(parts, { type: 'audio/wav' });
}
