import { describe, expect, it } from 'vitest';
import { columns, drawWave, needsSamples, type Wave } from './drawWave';
import { makePeaks } from './peaks';

const RATE = 44100;
const wave = (x: Float32Array<ArrayBuffer>, decoded = false): Wave => ({ peaks: makePeaks([x]), samples: x.length, buffer: decoded ? { length: x.length, numberOfChannels: 1, getChannelData: () => x } : null });
/** Quiet, with one loud sample. */
const spike = (at: number, length = RATE * 60) => { const x = new Float32Array(length); x[at] = 1; return x; };

describe('columns', () => {
  it('never loses a single loud sample, however far out the view is', () => {
    const w = wave(spike(1_000_003));
    for (const count of [50, 300, 1500, 9000]) {
      const c = columns(w, 0, 0, 1, count), loud = [...c].flatMap((v, i) => (i % 2 && v > 0.9 ? [(i - 1) / 2] : []));
      expect(loud.length).toBeGreaterThan(0);
      const at = (1_000_003 / w.samples) * count;
      loud.forEach((i) => expect(Math.abs(i - at)).toBeLessThan(count === 9000 ? 3 : 2.1));
    }
  });
  it('reads samples close in when they are there', () => {
    const x = Float32Array.from({ length: 10000 }, (_, i) => i / 10000), w = wave(x, true);
    expect(needsSamples(w, 0.5, 0.6, 500)).toBe(true); expect(needsSamples(w, 0, 1, 10)).toBe(false);
    const c = columns(w, 0, 0.5, 0.6, 500);
    expect(c[0]).toBeCloseTo(0.5, 3); expect(c[999]).toBeCloseTo(0.6, 3);
  });
  it('is empty outside the sound', () => {
    const c = columns(wave(new Float32Array(5120).fill(0.5)), 0, -0.5, 1.5, 100);
    expect(c[0]).toBeNaN(); expect(c[199]).toBeNaN(); expect(c[101]).toBeCloseTo(0.5, 1);
    expect([...columns(wave(new Float32Array(0)), 0, 0, 1, 4)].every(Number.isNaN)).toBe(true);
  });
});

it('draws no more than one block for each pixel', () => {
  let blocks = 0;
  const none = () => {};
  const ctx = { getTransform: () => ({ a: 2 }), beginPath: none, fill: none, stroke: none, save: none, restore: none, clip: none, moveTo: none, lineTo: none, rect: () => { blocks++; } } as unknown as CanvasRenderingContext2D;
  drawWave(ctx, wave(spike(5, RATE * 300)), { from: 0, to: 1, width: 400, height: 80, colour: 'red' });
  expect(blocks).toBe(800);
});
