import { describe, expect, it } from 'vitest';
import { encodeWav } from '../wav';
import { readWavInfo } from './wavInfo';

// The layouts are written out by hand from the published descriptions of the chunks, not made with code of the app.
const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255], u16 = (n: number) => [n & 255, (n >> 8) & 255];
const f32 = (n: number) => [...new Uint8Array(new Float32Array([n]).buffer)], ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const chunk = (id: string, data: number[]) => [...ascii(id), ...u32(data.length), ...data, ...(data.length % 2 ? [0] : [])];
/** Mono, 16 bits, 48 kHz. */
const wav = (frames: number, ...more: number[][]) => {
  const body = [...ascii('WAVE'), ...chunk('fmt ', [...u16(1), ...u16(1), ...u32(48000), ...u32(96000), ...u16(2), ...u16(16)]), ...chunk('data', Array<number>(frames * 2).fill(0)), ...more.flat()];
  return new Uint8Array([...ascii('RIFF'), ...u32(body.length), ...body]).buffer;
};
const smpl = (note: number, fraction = 0, loops: [number, number][] = []) => chunk('smpl', [...u32(0), ...u32(0), ...u32(20833), ...u32(note), ...u32(fraction), ...u32(0), ...u32(0), ...u32(loops.length), ...u32(0), ...loops.flatMap(([a, b], i) => [...u32(i), ...u32(0), ...u32(a), ...u32(b), ...u32(0), ...u32(0)])]);
const acid = (flags: number, root: number, beats: number, tempo: number) => chunk('acid', [...u32(flags), ...u16(root), ...u16(0x8000), ...f32(0), ...u32(beats), ...u16(4), ...u16(4), ...f32(tempo)]);

describe('what a WAV file says about itself', () => {
  it('reads the key and the loop, whose last sample is played too', () => {
    expect(readWavInfo(wav(1000, smpl(57, 0, [[250, 749]])))).toEqual({ root: 57, loop: { start: 0.25, end: 0.75 } });
    expect(readWavInfo(wav(1000, smpl(60, 2 ** 31)))).toEqual({ root: 60.5 });
  });
  it('reads marked places in order', () => {
    const point = (id: number, frame: number) => [...u32(id), ...u32(frame), ...ascii('data'), ...u32(0), ...u32(0), ...u32(frame)];
    expect(readWavInfo(wav(1000, chunk('cue ', [...u32(3), ...point(1, 500), ...point(2, 0), ...point(3, 750)])))).toEqual({ cues: [0, 0.5, 0.75] });
  });
  it('reads the tempo of a loop, exactly where the number of beats says so, and none of a one-shot', () => {
    // Four beats in 96,000 samples at 48 kHz: 120.
    expect(readWavInfo(wav(96000, acid(0, 60, 4, 120.4)))).toEqual({ bpm: 120 });
    expect(readWavInfo(wav(96000, acid(2, 45, 0, 93)))).toEqual({ root: 45, bpm: 93 });
    expect(readWavInfo(wav(96000, acid(1, 60, 4, 120)))).toBeNull();
  });
  it('reads back what the export of the app writes', async () => {
    const file = await (await encodeWav([new Float32Array(48000)], 48000, 24, undefined, 1, { title: 'Song', bpm: 97.5, comment: '3/4, A minor', places: [{ at: 0, name: 'Verse' }, { at: 0.5, name: 'Chorus' }] })).arrayBuffer();
    expect(readWavInfo(file)).toEqual({ bpm: 97.5, cues: [0, 0.5] });
  });
  it('leaves out what cannot be right, and is not upset by a broken file', () => {
    expect(readWavInfo(wav(100, smpl(0, 0, [[50, 400]])))).toBeNull();
    expect(readWavInfo(wav(100, acid(0, 0, 0, 0)))).toBeNull();
    expect(readWavInfo(wav(100))).toBeNull();
    expect(readWavInfo(new Uint8Array(ascii('fLaC')).buffer)).toBeNull();
    expect(readWavInfo(new ArrayBuffer(0))).toBeNull();
    const whole = wav(100, smpl(57, 0, [[10, 90]]), acid(0, 0, 4, 120));
    for (let n = 0; n < whole.byteLength; n += 3) expect(() => readWavInfo(whole.slice(0, n))).not.toThrow();
  });
});
