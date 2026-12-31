// The containers of small files and what files say about themselves. Whether they play is asked of a
// browser in tests/audio/encode.spec.ts.
import { describe, expect, it } from 'vitest';
import { encodeWav, wavBytes } from '../wav';
import { aacConfig, m4aFile } from './m4a';
import { oggFile, opusFrames, opusHead } from './ogg';

const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

describe('WAV files', () => {
  /** The pieces of a file by name, with the place of each. */
  const pieces = (b: Uint8Array) => { const v = new DataView(b.buffer), out: { id: string; data: Uint8Array }[] = []; expect(v.getUint32(4, true) + 8).toBe(b.length); for (let at = 12; at < b.length;) { const size = v.getUint32(at + 4, true); expect(at % 2).toBe(0); out.push({ id: text(b.slice(at, at + 4)), data: b.slice(at + 8, at + 8 + size) }); at += 8 + size + (size % 2); } return out; };
  const x = new Float32Array(48001);

  it('say nothing unless asked, and are then exactly as they were', async () => {
    expect(pieces(await bytes(await encodeWav([x], 48000, 24))).map((p) => p.id)).toEqual(['fmt ', 'data']);
    expect((await encodeWav([x, x], 48000, 24)).size).toBe(wavBytes(48001 / 48000, 48000, 24));
  });
  it('carry title, artist and the places of sections after the sound', async () => {
    // One channel of 24 bits has an odd number of bytes here.
    const all = pieces(await bytes(await encodeWav([x], 48000, 24, undefined, 1, { title: '雨', artist: 'Zoë', bpm: 92.5, comment: '3/4', places: [{ at: 0, name: 'Verse' }, { at: 0.5, name: 'Chorus' }, { at: 9, name: 'Too late' }] })));
    expect(all.map((p) => p.id)).toEqual(['fmt ', 'data', 'LIST', 'cue ', 'LIST']);
    const info = new TextDecoder().decode(all[2].data);
    for (const part of ['INFOINAM', '雨\0', 'IART', 'Zoë\0', 'ICMT', '92.5 BPM, 3/4\0']) expect(info).toContain(part);
    const cue = new DataView(all[3].data.buffer);
    expect([cue.getUint32(0, true), cue.getUint32(8, true), cue.getUint32(32, true)]).toEqual([2, 0, 24000]);
    expect(text(all[4].data)).toMatch(/^adtllabl.*Verse\0labl.*Chorus\0/s);
  });
});

it('an M4A file points at its first packet and skips what the encoder added', async () => {
  const packets = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5]), new Uint8Array([6])];
  const b = await bytes(m4aFile({ packets, config: aacConfig(48000, 2), rate: 48000, channels: 2, frames: 1000, lead: 1500, bitrate: 192000 }, { title: 'Tíde', bpm: 120 })), v = new DataView(b.buffer), s = text(b);
  const at = (name: string) => s.indexOf(name) + 4;
  expect([...b.slice(v.getUint32(at('stco') + 8), v.getUint32(at('stco') + 8) + 6)]).toEqual([1, 2, 3, 4, 5, 6]);
  expect([v.getUint32(at('elst') + 8), v.getUint32(at('elst') + 12)]).toEqual([1000, 1500]);
  expect([...aacConfig(48000, 2)]).toEqual([17, 144]);
  // Boxes lie inside each other without a gap.
  const walk = (from: number, to: number): void => { for (let i = from; i < to;) { const size = v.getUint32(i); expect(size).toBeGreaterThanOrEqual(8); expect(i + size).toBeLessThanOrEqual(to); if (/moov|trak|mdia|minf|stbl|edts|dinf|udta/.test(s.slice(i + 4, i + 8))) walk(i + 8, i + size); i += size; } };
  walk(0, b.length);
});

it('an Ogg file has whole pages, sums that agree, and ends where the sound ends', async () => {
  const head = opusHead(2);
  // What Chrome says about its own.
  expect([...head]).toEqual([79, 112, 117, 115, 72, 101, 97, 100, 1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0]);
  const packets = Array.from({ length: 300 }, (_, i) => new Uint8Array(i === 7 ? 510 : 300 + i).fill(31 << 3));
  const frames = 280 * 960 - 100, b = await bytes(oggFile({ packets, head, frames }, { title: 'A' }, 7)), v = new DataView(b.buffer);
  const got: number[] = [];
  let at = 0, n = 0, end = 0, held = 0;
  for (; at < b.length; n++) {
    expect(text(b.slice(at, at + 4))).toBe('OggS');
    const count = b[at + 26], lengths = b.slice(at + 27, at + 27 + count), size = 27 + count + lengths.reduce((a, l) => a + l, 0), page = b.slice(at, at + size);
    page.fill(0, 22, 26);
    let c = 0;
    for (const x of page) { c ^= x << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1; }
    expect([v.getUint32(at + 22, true), v.getUint32(at + 18, true)]).toEqual([c >>> 0, n]);
    for (const l of lengths) { held += l; if (l < 255) { got.push(held); held = 0; } }
    end = v.getUint32(at + 6, true);
    at += size;
  }
  expect(end).toBe(312 + frames);
  // The two packets of the head, and as many as the sound needs with the 312 samples that are skipped.
  expect(got.slice(2)).toEqual(packets.slice(0, 281).map((p) => p.length));
});

it('an Opus packet says how much sound it holds', () => {
  const frames = (mode: number, code: number, count = 0) => opusFrames(Uint8Array.from([(mode << 3) | code, count]));
  // 20 ms in one piece, twice 10 ms, three times 2.5 ms, 60 ms, 20 ms of the middle kind.
  expect([frames(31, 0), frames(30, 1), frames(28, 3, 3), frames(3, 0), frames(13, 0)]).toEqual([960, 960, 360, 2880, 960]);
});
