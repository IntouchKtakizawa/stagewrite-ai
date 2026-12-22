// The scheduler against a fake audio clock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Arrangement } from './arrange';
import { COMMON_TIME, PPQ } from '../music/timing';

const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
const starts: number[] = [];
class FakeContext {
  currentTime = 0; state = 'running'; outputLatency = 0; destination = {};
  node = () => { const n: Record<string, unknown> = { gain: param(), pan: param(), threshold: param(), ratio: param(), frequency: param(), playbackRate: param(), stop() {}, start: (t: number) => { starts.push(+t.toFixed(4)); } }; n.connect = (x: unknown) => x; return n; };
  createGain = this.node; createStereoPanner = this.node; createDynamicsCompressor = this.node; createAnalyser = this.node; createBufferSource = this.node; createOscillator = this.node;
  decodeAudioData = async () => ({}); resume = async () => {};
}

const arr = (beats: number): Arrangement => ({
  notes: Array.from({ length: beats }, (_, i) => ({ tick: i * PPQ, dur: 100, pitch: 60, vel: 1, channel: 't', instrument: 'piano' as const })),
  segments: [{ sectionIndex: 0, sectionId: 's', pass: 0, start: 0, length: beats * PPQ }], chords: [], total: beats * PPQ, timeSig: COMMON_TIME,
});
const opts = { bpm: 120, humanize: false, metronome: false, countIn: false, loop: null, mix: {} };

describe('engine', () => {
  let engine: typeof import('./engine').engine, ctx: FakeContext;
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.02) { ctx.currentTime += 0.02; vi.advanceTimersByTime(20); } };
  beforeEach(async () => {
    vi.useFakeTimers();
    starts.length = 0;
    vi.stubGlobal('AudioContext', class { constructor() { ctx = new FakeContext(); return ctx; } });
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 16));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
    vi.resetModules();
    ({ engine } = await import('./engine'));
  });
  afterEach(() => { engine.stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });
  const gaps = () => starts.slice(1).map((t, i) => +(t - starts[i]).toFixed(3));

  it('plays every note once, evenly, then stops at the end and rewinds', async () => {
    await engine.start(arr(8), opts, 0);
    run(5);
    expect(starts).toHaveLength(8);
    expect(gaps().every((g) => g === 0.5)).toBe(true);
    expect(engine.playing).toBe(false);
    expect(engine.tick).toBe(0);
  });
  it('loops without a gap', async () => {
    await engine.start(arr(8), { ...opts, loop: { start: PPQ, end: 3 * PPQ } }, PPQ);
    run(3);
    expect(starts.length).toBeGreaterThanOrEqual(6);
    expect(gaps().every((g) => g === 0.5)).toBe(true);
  });
  it('changes tempo without a jump in the playhead', async () => {
    await engine.start(arr(16), opts, 0);
    run(1);
    const before = engine.tick;
    engine.update({ bpm: 60 });
    expect(Math.abs(engine.tick - before)).toBeLessThan(1);
    run(3);
    expect(gaps()[0]).toBe(0.5);
    expect(gaps().at(-1)).toBe(1);
  });
  it('seeks while playing and keeps its place when stopped', async () => {
    await engine.start(arr(16), opts, 0);
    run(0.5);
    engine.seek(8 * PPQ);
    run(0.5);
    engine.stop();
    expect(engine.tick).toBeGreaterThan(8 * PPQ);
    expect(engine.tick).toBeLessThan(9 * PPQ);
  });
  it('honours Stop while sounds are loading', async () => {
    const started = engine.start(arr(4), opts, 0);
    engine.stop();
    expect((await started).started).toBe(false);
    expect(engine.playing).toBe(false);
  });
});
