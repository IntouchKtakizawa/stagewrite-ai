// WAV files from rendered audio.

export type BitDepth = 16 | 24;

/** Bytes a stereo recording of this length takes. */
export const wavBytes = (seconds: number, rate: number, bits: BitDepth, channels = 2) => 44 + Math.round(seconds * rate) * channels * (bits / 8);

function header(frames: number, channels: number, rate: number, bits: BitDepth): Uint8Array<ArrayBuffer> {
  const h = new DataView(new ArrayBuffer(44));
  const block = channels * (bits / 8), size = frames * block;
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) h.setUint8(at + i, s.charCodeAt(i)); };
  tag(0, 'RIFF'); h.setUint32(4, 36 + size, true); tag(8, 'WAVE');
  tag(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, channels, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * block, true); h.setUint16(32, block, true); h.setUint16(34, bits, true);
  tag(36, 'data'); h.setUint32(40, size, true);
  return new Uint8Array(h.buffer);
}

/**
 * Samples as interleaved little-endian PCM. 16-bit gets triangular dither, so quiet tails fade
 * into even noise instead of crackling; true silence stays silent.
 */
export function encodePcm(channels: readonly Float32Array[], from: number, to: number, bits: BitDepth, random: () => number = Math.random): Uint8Array<ArrayBuffer> {
  const n = channels.length;
  const out = new Uint8Array((to - from) * n * (bits / 8));
  const view = new DataView(out.buffer);
  const top = 2 ** (bits - 1) - 1;
  let at = 0;
  for (let i = from; i < to; i++) {
    for (let c = 0; c < n; c++) {
      const x = channels[c][i];
      const dither = bits === 16 && x !== 0 ? random() - random() : 0;
      const v = Math.max(-top - 1, Math.min(top, Math.round(x * top + dither)));
      if (bits === 16) { view.setInt16(at, v, true); at += 2; }
      else { out[at] = v & 255; out[at + 1] = (v >> 8) & 255; out[at + 2] = (v >> 16) & 255; at += 3; }
    }
  }
  return out;
}

const CHUNK = 1 << 18;

/** Build the file a piece at a time, giving the page a turn in between. */
export async function encodeWav(channels: readonly Float32Array[], rate: number, bits: BitDepth, onStep?: (done: number) => void): Promise<Blob> {
  const frames = channels[0].length;
  const parts: BlobPart[] = [header(frames, channels.length, rate, bits)];
  for (let from = 0; from < frames; from += CHUNK) {
    parts.push(encodePcm(channels, from, Math.min(frames, from + CHUNK), bits));
    onStep?.(Math.min(1, (from + CHUNK) / frames));
    await new Promise((r) => { setTimeout(r); });
  }
  return new Blob(parts, { type: 'audio/wav' });
}
