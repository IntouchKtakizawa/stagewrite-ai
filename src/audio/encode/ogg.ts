// Opus in an Ogg file (RFC 3533, RFC 7845), for browsers that cannot make AAC.
import { joined, latin, u32le, vorbisComments, type Tags } from './tags';

const CRC = Uint32Array.from({ length: 256 }, (_, i) => { let c = i << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1; return c; });
function sum(page: Uint8Array) { let c = 0; for (const b of page) c = (c << 8) ^ CRC[((c >>> 24) ^ b) & 255]; return c >>> 0; }

/** Opus always counts time at this rate. */
export const OPUS_RATE = 48000;
/** For encoders that do not describe what they make. All of them are the same one inside, which begins this much early. */
export const opusHead = (channels: number) => joined([latin('OpusHead'), [1, channels, 312 & 255, 312 >> 8], u32le(OPUS_RATE), [0, 0, 0]]);
/** Samples in a packet, as its first bytes say. */
export function opusFrames(p: Uint8Array): number {
  const mode = p[0] >> 3, many = p[0] & 3;
  const ms = mode < 12 ? [10, 20, 40, 60][mode & 3] : mode < 16 ? [10, 20][mode & 1] : [2.5, 5, 10, 20][mode & 3];
  return ms * (OPUS_RATE / 1000) * (many === 0 ? 1 : many === 3 ? p[1] & 63 : 2);
}
export interface OpusSound {
  packets: readonly Uint8Array[];
  /** The OpusHead of the encoder. */
  head: Uint8Array;
  frames: number;
}

export function oggFile({ packets, head, frames }: OpusSound, tags: Tags = {}, serial = Math.floor(Math.random() * 2 ** 32)): Blob {
  const pages: Uint8Array<ArrayBuffer>[] = [];
  const page = (data: readonly Uint8Array[], position: number, flags: number) => {
    // Lengths are written as bytes of 255 and a last one that is less.
    const lengths = data.flatMap((d) => [...new Array<number>(Math.floor(d.length / 255)).fill(255), d.length % 255]);
    const out = joined([latin('OggS'), [0, flags], u32le(position >>> 0), u32le(Math.floor(position / 2 ** 32)), u32le(serial), u32le(pages.length), u32le(0), [lengths.length], lengths, ...data]);
    out.set(u32le(sum(out)), 22);
    pages.push(out);
  };
  page([head], 0, 2);
  page([joined([latin('OpusTags'), vorbisComments(tags)])], 0, 0);
  // The end is given as a position, so that a player stops with the sound and not with the last packet.
  const skip = head[10] | (head[11] << 8), end = skip + frames;
  let at = 0, waiting: Uint8Array[] = [], taken = 0;
  for (const [i, p] of packets.entries()) {
    const room = Math.floor(p.length / 255) + 1;
    if (taken + room > 255) { page(waiting, at, 0); waiting = []; taken = 0; }
    waiting.push(p); taken += room; at += opusFrames(p);
    if (at >= end || i === packets.length - 1) { page(waiting, Math.min(at, end), 4); break; }
  }
  return new Blob(pages, { type: 'audio/ogg' });
}
