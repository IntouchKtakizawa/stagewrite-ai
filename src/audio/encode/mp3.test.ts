// What an MP3 file is made of. Whether it plays is asked of a browser and of FFmpeg in tests/audio/mp3.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { perform } from './index';
import { MP3_KBPS, encodeMp3, mp3Bytes } from './mp3';
import { id3Tags } from './tags';

const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
const tone = (n: number, rate: number, hz = 440) => Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate));
const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at);

const module: string = 'node:fs';
beforeEach(async () => {
  const { readFileSync } = await import(/* @vite-ignore */ module) as { readFileSync: (path: string) => Uint8Array<ArrayBuffer> };
  const encoder = readFileSync('node_modules/wasm-media-encoders/wasm/mp3.wasm');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(encoder)));
});
afterEach(() => { vi.unstubAllGlobals(); });

/** Every frame by its header, which must lead from one to the next up to the last byte. */
function framesIn(b: Uint8Array) {
  const out: { at: number; kbps: number; rate: number; mono: boolean }[] = [];
  for (let at = 0; at < b.length;) {
    expect([b[at], b[at + 1]], `frame ${out.length}`).toEqual([0xff, 0xfb]);
    const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][b[at + 2] >> 4], rate = [44100, 48000][(b[at + 2] >> 2) & 3];
    out.push({ at, kbps, rate, mono: b[at + 3] >> 6 === 3 });
    at += Math.floor((144000 * kbps) / rate) + ((b[at + 2] >> 1) & 1);
    expect(at).toBeLessThanOrEqual(b.length);
  }
  return out;
}

describe('MP3 files', () => {
  it('have whole frames at one bit rate, and a first one that tells their true length', async () => {
    for (const rate of [44100, 48000]) for (const kbps of MP3_KBPS) for (const channels of [1, 2]) for (const n of [1, 575, 576, 577, 30000]) {
      const x = tone(n, rate), b = await bytes(await encodeMp3(channels === 1 ? [x] : [x, x], { rate, kbps })), all = framesIn(b), name = `${rate} ${kbps} ${channels} ${n}`;
      expect(all.every((f) => f.kbps === kbps && f.rate === rate && f.mono === (channels === 1)), name).toBe(true);
      const at = 4 + (channels === 1 ? 17 : 32), frames = u32(b, at + 8), ends = (b[at + 141] << 16) | (b[at + 142] << 8) | b[at + 143];
      expect(latin1(b.slice(at, at + 4)), name).toBe('Info');
      expect(latin1(b.slice(at + 120, at + 129)), name).toBe('LAME3.100');
      expect([frames, u32(b, at + 12)], name).toEqual([all.length - 1, b.length]);
      expect(ends >> 12, name).toBe(576);
      // A decoder gives its last 529 samples only after as much silence again.
      expect(ends & 4095, name).toBeGreaterThanOrEqual(529);
      expect(frames * 1152 - (ends >> 12) - (ends & 4095), name).toBe(n);
      expect(Math.abs(mp3Bytes(n / rate, rate, kbps) - b.length), name).toBeLessThanOrEqual(2);
    }
  }, 60_000);

  it('come from the same worker job as the other kinds, and 320 stays with MP3', async () => {
    const x = tone(48000, 48000), steps: number[] = [];
    const blob = await perform<'file'>([x, x], { kind: 'file', file: { type: 'mp3', rate: 48000, bits: 16, kbps: 320, tags: { title: 'Rain' } } }, (d) => steps.push(d));
    expect(blob.type).toBe('audio/mpeg');
    expect(latin1((await bytes(blob)).slice(0, 3))).toBe('ID3');
    expect(steps).toEqual([0]);
    expect(Math.abs(blob.size - 40000)).toBeLessThan(3000);
  });

  it('can be cancelled between two pieces', async () => {
    let calls = 0;
    await expect(encodeMp3([tone(480000, 48000)], { rate: 48000, kbps: 128, onStep: () => { if (++calls === 2) throw new DOMException('Cancelled', 'AbortError'); } })).rejects.toThrow('Cancelled');
    expect(calls).toBe(2);
  });

  it('say what to do when the encoder cannot be fetched', async () => {
    for (const answer of [async () => { throw new TypeError('offline'); }, async () => new Response('Not found', { status: 404 })]) {
      vi.stubGlobal('fetch', answer);
      await expect(encodeMp3([tone(100, 48000)], { rate: 48000, kbps: 192 })).rejects.toThrow(/Connect to the internet/);
    }
  });
});

describe('ID3 tags', () => {
  /** Frames by name, read by the rules of version 2.3. */
  const read = (b: Uint8Array) => {
    expect([...b.slice(0, 6)]).toEqual([0x49, 0x44, 0x33, 3, 0, 0]);
    expect(b.slice(6, 10).every((x) => x < 128)).toBe(true);
    expect(b.slice(6, 10).reduce((n, x) => n * 128 + x, 0)).toBe(b.length - 10);
    const out: Record<string, Uint8Array> = {};
    for (let at = 10; at < b.length; at += 10 + u32(b, at + 4)) out[latin1(b.slice(at, at + 4))] = b.slice(at + 10, at + 10 + u32(b, at + 4));
    return out;
  };
  const text = (f: Uint8Array) => (f[0] === 1 ? new TextDecoder('utf-16le').decode(f.slice(1)) : latin1(f.slice(1)));

  it('hold Latin text in single bytes and everything else in UTF-16', () => {
    const t = read(id3Tags({ title: '雨 🎵', artist: 'Zoë', bpm: 92.5, comment: '3/4, C minor' }));
    expect(Object.fromEntries(['TIT2', 'TPE1', 'TBPM', 'TSSE'].map((k) => [k, text(t[k])]))).toEqual({ TIT2: '雨 🎵', TPE1: 'Zoë', TBPM: '93', TSSE: 'StageWrite Studio' });
    expect([t.TIT2[0], ...t.TIT2.slice(1, 3), t.TPE1[0]]).toEqual([1, 0xff, 0xfe, 0]);
    expect(latin1(t.COMM)).toBe('\0eng\x003/4, C minor');
    expect([...read(id3Tags({ comment: '雨' })).COMM]).toEqual([1, 0x65, 0x6e, 0x67, 0xff, 0xfe, 0, 0, 0xff, 0xfe, 0xe8, 0x96]);
  });
  it('leave out what is not known, and keep the size right for a long title', () => {
    expect(Object.keys(read(id3Tags({ title: '', bpm: 0 })))).toEqual(['TSSE']);
    expect(read(id3Tags({ title: 'a'.repeat(40000) })).TIT2).toHaveLength(40001);
  });
});
