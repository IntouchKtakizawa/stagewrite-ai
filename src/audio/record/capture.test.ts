import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CaptureBlock } from './capture';
import { joinBlocks } from './input';

interface Made { process(input: Float32Array[][]): boolean; port: { onmessage: (e: { data: string }) => void } }

/** What is recorded when the audio thread calls the blocks of a rising line by these numbers. */
async function record(frames: number[]) {
  const sent: CaptureBlock[] = [], scope = globalThis as unknown as { currentFrame: number };
  let Made!: new () => Made;
  vi.resetModules();
  vi.stubGlobal('AudioWorkletProcessor', class { port = { postMessage: (m: CaptureBlock | string) => { if (typeof m !== 'string') sent.push(m); }, onmessage: null }; });
  vi.stubGlobal('registerProcessor', (_: string, c: typeof Made) => { Made = c; });
  vi.stubGlobal('currentFrame', 0);
  await import('./capture');
  const c = new Made();
  c.port.onmessage({ data: 'keep' });
  frames.forEach((f, k) => { scope.currentFrame = f; c.process([[Float32Array.from({ length: 128 }, (_, i) => k * 128 + i + 1)]]); });
  c.port.onmessage({ data: 'flush' });
  return joinBlocks(sent, 48000);
}
const steady = Array.from({ length: 48 }, (_, k) => 9600 + k * 128);

describe('the recorder', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it.each([5, 16, 32])('is not misled when block %i is called by the number of the one before', async (k) => {
    const got = await record(steady.map((f, i) => (i === k ? f - 128 : f)));
    expect(Array.from(got.channels[0])).toEqual(Array.from({ length: 48 * 128 }, (_, i) => i + 1));
  });
  it('leaves room for sound that the device lost, so that what follows stays in time', async () => {
    const got = await record(steady.map((f, i) => (i >= 16 ? f + 256 : f)));
    expect(got.channels[0]).toHaveLength(50 * 128);
    expect(got.channels[0][16 * 128]).toBe(0);
    expect(got.channels[0][18 * 128]).toBe(16 * 128 + 1);
  });
});
