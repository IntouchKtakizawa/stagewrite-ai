import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seeded } from './player';
import { detectPitch, toNote, Tuner, TUNING_PRESETS } from './tuner';

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

/** A plucked string: decaying partials, slightly sharp as real strings are, with an arbitrary phase and some hiss. */
function string(freq: number, rate: number, partials: number[], noise = 0, stretch = 0): Float32Array {
  const random = seeded(Math.round(freq * 10));
  const phase = partials.map(() => random() * Math.PI * 2);
  return Float32Array.from({ length: 4096 }, (_, i) => {
    let x = 0;
    partials.forEach((level, k) => { const n = k + 1, f = freq * n * Math.sqrt(1 + stretch * n * n); if (f < rate / 2) x += level * Math.sin(2 * Math.PI * f * (i / rate) + phase[k]); });
    return 0.2 * x * Math.exp(-i / rate) + noise * (random() - 0.5);
  });
}
const worst = (from: number, to: number, make: (f: number) => Float32Array, rate: number) => {
  let max = 0, at = '';
  for (let m = from; m <= to; m++) for (const off of m % 2 ? [-0.37] : [0, 0.21]) {
    const f = midiHz(m + off), r = detectPitch(make(f), rate);
    const err = r ? Math.abs(cents(r.freq, f)) : Infinity;
    if (err > max) { max = err; at = `${m + off}`; }
  }
  return { max, at };
};

describe.each([44100, 48000])('pitch detection at %i Hz', (rate) => {
  // Many thousand comparisons per note, on a machine that may be busy.
  vi.setConfig({ testTimeout: 60_000 });
  it('is within 1 cent for a pure tone from E2 to C6', () => { expect(worst(40, 84, (f) => string(f, rate, [1]), rate).max).toBeLessThan(1); });
  it('is within 1 cent for a rich string tone from E2 to C6', () => { expect(worst(40, 84, (f) => string(f, rate, [1, 0.7, 0.5, 0.35, 0.2, 0.12]), rate).max).toBeLessThan(1); });
  it('finds the octave when the fundamental is weak, as on a small microphone', () => { expect(worst(40, 64, (f) => string(f, rate, [0.12, 1, 0.8, 0.5, 0.3]), rate).max).toBeLessThan(2); });
  it('is within 3 cents in a noisy room', () => { expect(worst(40, 84, (f) => string(f, rate, [1, 0.5, 0.3], 0.03), rate).max).toBeLessThan(3); });
  it('is within 4 cents for stiff strings, whose partials are sharp', () => { expect(worst(40, 64, (f) => string(f, rate, [1, 0.6, 0.4, 0.2], 0, 0.00006), rate).max).toBeLessThan(4); });
  it('reaches the low E of a bass', () => { expect(worst(28, 43, (f) => string(f, rate, [0.5, 1, 0.6, 0.3]), rate).max).toBeLessThan(2); });
  it('hears nothing in noise or silence', () => {
    const random = seeded(4);
    expect(detectPitch(Float32Array.from({ length: 4096 }, () => random() - 0.5), rate)).toBeNull();
    expect(detectPitch(new Float32Array(4096), rate)).toBeNull();
  });
});

it('names the note and how far off it is', () => {
  expect(toNote(440)).toMatchObject({ midi: 69, cents: 0 });
  expect(toNote(midiHz(40.3))).toMatchObject({ midi: 40 });
  expect(toNote(midiHz(40.3)).cents).toBeCloseTo(30, 6);
});

it('covers every string of every tuning', () => {
  for (const { notes } of Object.values(TUNING_PRESETS)) for (const n of notes) expect(Math.abs(cents(detectPitch(string(midiHz(n), 48000, [1, 0.5]), 48000)!.freq, midiHz(n)))).toBeLessThan(1);
});

describe('the microphone', () => {
  beforeEach(() => { vi.stubGlobal('cancelAnimationFrame', () => {}); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const fakeStream = () => { const track = { stop: vi.fn(), addEventListener: vi.fn() }; return { track, stream: { getTracks: () => [track] } }; };

  it('is given back when the tuner is stopped before permission was granted', async () => {
    const { track, stream } = fakeStream();
    let grant = (_: unknown) => {};
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => new Promise((r) => { grant = r; }) } });
    const t = new Tuner();
    const started = t.start(() => {});
    t.stop();
    grant(stream);
    expect(await started).toBe(false);
    expect(track.stop).toHaveBeenCalled();
  });

  it('is given back when audio cannot start', async () => {
    const { track, stream } = fakeStream();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } });
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('no device'); } });
    await expect(new Tuner().start(() => {})).rejects.toThrow('no device');
    expect(track.stop).toHaveBeenCalled();
  });
});
