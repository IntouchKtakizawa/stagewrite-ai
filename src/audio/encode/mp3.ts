// MP3, made by LAME. The encoder is a file of its own that is fetched when the first MP3 is made: nobody else
// has to wait for it, and its licence (LGPL) asks that it can be replaced. See docs/studio-4/LICENCES.md.
import { createEncoder } from 'wasm-media-encoders';
// The address with `.wasm` at its end is misspelt in the package and leads nowhere.
import encoderUrl from 'wasm-media-encoders/wasm/mp3?url';
import { id3Tags, joined, latin, u32be, type Tags } from './tags';

export const MP3_KBPS = [128, 192, 256, 320] as const;
export type Mp3Kbps = (typeof MP3_KBPS)[number];

/** Samples of each channel in one frame, and how many the encoder puts before the sound. */
const FRAME = 1152, DELAY = 576;
/** LAME makes low bit rates quieter to avoid clipping, by these factors. An export has the level of the mix, so this is undone. */
const QUIETER: Record<Mp3Kbps, number> = { 128: 0.95, 192: 0.97, 256: 1, 320: 1 };
const PIECE = 100 * FRAME;

/** Frames that LAME makes of this much sound: it adds silence until the last sample can be decoded too. */
function framesOf(samples: number): number {
  const rest = FRAME - ((samples + DELAY) % FRAME);
  return (samples + DELAY + rest + (rest < DELAY ? FRAME : 0)) / FRAME;
}
/** Size of a file, apart from its tags. */
export const mp3Bytes = (seconds: number, rate: number, kbps: Mp3Kbps) => Math.round(((framesOf(Math.round(seconds * rate)) + 1) * FRAME * kbps * 125) / rate);

const CRC = Uint16Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1; return c; });
const crc16 = (data: Uint8Array, from = 0) => { let c = from; for (const b of data) c = (c >>> 8) ^ CRC[(c ^ b) & 255]; return c; };
const u16be = (n: number) => [(n >>> 8) & 255, n & 255];

/**
 * A silent frame before the others that says how long the sound is and how much at its ends does not belong to
 * it, so that the file starts and stops where the song does. The encoder has this switched off, so it is written
 * here, as LAME does it in VbrTag.c. What is not known stays 0.
 */
function infoFrame(first: Uint8Array, about: { rate: number; kbps: Mp3Kbps; frames: number; bytes: number; end: number; crc: number }): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(Math.floor((FRAME * about.kbps * 125) / about.rate)), all = about.bytes + out.length;
  // Like the first frame, but not a byte longer, and without a choice of how its two sides are joined.
  const head = [first[0], first[1], first[2] & ~2, first[3] & ~0x30], side = first[3] >> 6 === 3 ? 17 : 32;
  out.set(joined([
    head, new Uint8Array(side), latin('Info'), u32be(15), u32be(about.frames), u32be(all),
    // Where each hundredth of the time begins. At a constant bit rate these places are evenly spaced.
    Array.from({ length: 100 }, (_, i) => Math.floor((i * 256) / 100)),
    // 57 is what LAME writes for its usual quality; then its name, and 1 for a constant bit rate.
    u32be(57), latin('LAME3.100'), [1, 0], new Uint8Array(8), [0, Math.min(255, about.kbps)],
    [DELAY >> 4, ((DELAY & 15) << 4) | (about.end >> 8), about.end & 255], [0, 0, 0, 0], u32be(all), u16be(about.crc),
  ]));
  const told = 4 + side + 154;
  out.set(u16be(crc16(out.subarray(0, told))), told);
  return out;
}

async function load(): Promise<ArrayBuffer> {
  const got = await fetch(encoderUrl).then((r) => (r.ok ? r.arrayBuffer() : null), () => null);
  if (!got) throw new Error('The part that makes MP3 files could not be loaded. Connect to the internet for the first MP3, or export WAV or FLAC instead.');
  return got;
}

export interface Mp3Options { rate: number; kbps: Mp3Kbps; tags?: Tags; gain?: number; onStep?: (done: number) => void }

export async function encodeMp3(sound: readonly Float32Array[], { rate, kbps, tags, gain = 1, onStep }: Mp3Options): Promise<Blob> {
  const samples = sound[0].length, channels = sound.length as 1 | 2, encoder = await createEncoder('audio/mpeg', await load());
  encoder.configure({ channels, sampleRate: rate, outputSampleRate: rate as 44100 | 48000, bitrate: kbps });
  const parts: Uint8Array<ArrayBuffer>[] = [], up = 1 / QUIETER[kbps];
  let bytes = 0, crc = 0;
  // What the encoder returns is its own memory, which the next piece overwrites.
  const keep = (data: Uint8Array) => { if (!data.length) return; parts.push(data.slice()); bytes += data.length; crc = crc16(data, crc); };
  for (let from = 0; from < samples; from += PIECE) {
    keep(encoder.encode(sound.map((c) => c.subarray(from, from + PIECE).map((v) => Math.max(-1, Math.min(1, v * gain)) * up))));
    onStep?.(from / samples);
    // Where there is no worker, the page can still show this and take a click on Cancel.
    await new Promise((r) => { setTimeout(r); });
  }
  keep(encoder.finalize());
  const frames = Math.round((bytes * rate) / (FRAME * kbps * 125));
  if (frames !== framesOf(samples)) throw new Error('The MP3 file came out incomplete. Export WAV or FLAC instead.');
  const info = infoFrame(parts[0], { rate, kbps, frames, bytes, end: frames * FRAME - DELAY - samples, crc });
  return new Blob([...(tags ? [id3Tags(tags)] : []), info, ...parts], { type: 'audio/mpeg' });
}
