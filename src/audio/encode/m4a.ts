// M4A files: AAC in the container of MPEG-4, which phones, computers and chat apps all play.
import { joined, latin, mp4Tags, u32be, type Tags } from './tags';

/** Samples in one packet of AAC. */
export const AAC_FRAME = 1024;

type Part = Uint8Array | readonly number[];
const box = (name: string, ...parts: Part[]) => { const data = joined(parts); return joined([u32be(data.length + 8), latin(name), data]); };
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const zeros = (n: number) => new Uint8Array(n);
/** No turning and no scaling, for a picture that is not there. */
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32be);
const described = (tag: number, ...parts: Part[]) => { const data = joined(parts); return joined([[tag, 0x80, 0x80, 0x80, data.length], data]); };

/** What a decoder has to know first, for encoders that do not say it: plain AAC, the rate and the channels. */
export const aacConfig = (rate: number, channels: number) => u16((2 << 11) | ((rate === 44100 ? 4 : 3) << 7) | (channels << 3));

export interface AacSound {
  packets: readonly Uint8Array[];
  config: Part;
  rate: number;
  channels: number;
  /** Length of the sound itself. */
  frames: number;
  /** Samples the encoder puts before it, which players skip. */
  lead: number;
  bitrate: number;
}

export function m4aFile(s: AacSound, tags: Tags = {}): Blob {
  // Some players go on to the last packet, so there is none after the end.
  const { rate, channels } = s, packets = s.packets.slice(0, Math.ceil((s.lead + s.frames) / AAC_FRAME)), size = packets.reduce((n, p) => n + p.length, 0), whole = packets.length * AAC_FRAME, frames = Math.min(s.frames, whole - s.lead);
  const type = box('ftyp', latin('M4A '), u32be(0x200), latin('M4A mp42isom'));
  const esds = box('esds', u32be(0), described(3, u16(1), [0],
    described(4, [0x40, 0x15], [0, 0x18, 0], u32be(s.bitrate), u32be(s.bitrate), described(5, s.config)), described(6, [2])));
  const entry = box('mp4a', zeros(6), u16(1), zeros(8), u16(channels), u16(16), zeros(4), u32be(rate * 65536), esds);
  // The place of the sound depends on how long everything before it is, and that does not depend on the place.
  const movie = (at: number) => box('moov',
    box('mvhd', u32be(0), u32be(0), u32be(0), u32be(rate), u32be(frames), u32be(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32be(2)),
    box('trak',
      box('tkhd', u32be(7), u32be(0), u32be(0), u32be(1), u32be(0), u32be(frames), zeros(8), u16(0), u16(0), u16(0x100), u16(0), MATRIX, u32be(0), u32be(0)),
      box('edts', box('elst', u32be(0), u32be(1), u32be(frames), u32be(s.lead), u32be(0x10000))),
      box('mdia',
        box('mdhd', u32be(0), u32be(0), u32be(0), u32be(rate), u32be(whole), u16(0x55c4), u16(0)),
        box('hdlr', u32be(0), u32be(0), latin('soun'), zeros(12), latin('Sound'), [0]),
        box('minf', box('smhd', u32be(0), u32be(0)), box('dinf', box('dref', u32be(0), u32be(1), box('url ', u32be(1)))),
          box('stbl',
            box('stsd', u32be(0), u32be(1), entry),
            box('stts', u32be(0), u32be(1), u32be(packets.length), u32be(AAC_FRAME)),
            box('stsc', u32be(0), u32be(1), u32be(1), u32be(packets.length), u32be(1)),
            box('stsz', u32be(0), u32be(0), u32be(packets.length), packets.flatMap((p) => u32be(p.length))),
            box('stco', u32be(0), u32be(1), u32be(at)))))),
    mp4Tags(tags));
  const head = movie(movie(0).length + type.length + 8);
  return new Blob([type, head, joined([u32be(size + 8), latin('mdat')]), joined(packets)], { type: 'audio/mp4' });
}
