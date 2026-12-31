// The scheduler against a fake audio clock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Arrangement } from './arrange';
import { COMMON_TIME, PPQ } from '../music/timing';

/** Accepts any AudioParam call. */
const param = () => new Proxy({ value: 0 } as Record<string, unknown>, { get: (t, k) => (k === 'value' ? t.value : () => {}), set: (t, k, v) => { t[k as string] = v; return true; } });
/** Start times of recorded notes, and where in the recording they began. */
const starts: number[] = [];
const offsets: number[] = [];
const oscillators: number[] = [];
const stops: number[] = [];
class FakeContext {
  currentTime = 0; state = 'running'; outputLatency = 0; sampleRate = 48000; destination = {};
  resumed = 0; onState: () => void = () => {};
  private make(started?: (t: number, offset: number) => void) {
    const params: Record<string, unknown> = {};
    const node: Record<string, unknown> = { connect: (x: unknown) => x, disconnect() {}, stop: (t: number) => stops.push(+t.toFixed(3)), setPeriodicWave() {}, getFloatTimeDomainData() {}, start: (t: number, o = 0) => started?.(+t.toFixed(4), o) };
    for (const k of ['gain', 'pan', 'threshold', 'knee', 'ratio', 'attack', 'release', 'frequency', 'detune', 'Q', 'playbackRate']) params[k] = param();
    return Object.assign(node, params);
  }
  createGain = () => this.make(); createStereoPanner = () => this.make(); createDynamicsCompressor = () => this.make(); createAnalyser = () => this.make();
  createBiquadFilter = () => this.make(); createWaveShaper = () => this.make(); createPeriodicWave = () => ({});
  createBufferSource = () => this.make((t, o) => { starts.push(t); offsets.push(+o.toFixed(3)); });
  createOscillator = () => this.make((t) => { oscillators.push(t); });
  addEventListener = (_: string, f: () => void) => { this.onState = f; };
  decodeAudioData = async () => ({ duration: 30 });
  resume = async () => { this.resumed++; this.state = 'running'; };
}

const arr = (beats: number): Arrangement => ({
  notes: Array.from({ length: beats }, (_, i) => ({ tick: i * PPQ, dur: 100, pitch: 60, vel: 1, channel: 't', instrument: 'piano' as const })),
  segments: [{ sectionIndex: 0, sectionId: 's', pass: 0, start: 0, length: beats * PPQ }], chords: [], total: beats * PPQ, timeSig: COMMON_TIME, metres: [{ tick: 0, ts: COMMON_TIME, bar: 0 }],
});
const opts = { bpm: 120, humanize: false, metronome: false, countIn: false, loop: null, mix: {} };

describe('engine', () => {
  let engine: typeof import('./engine').engine, ctx: FakeContext;
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.02) { ctx.currentTime += 0.02; vi.advanceTimersByTime(20); } };
  beforeEach(async () => {
    vi.useFakeTimers();
    starts.length = offsets.length = oscillators.length = stops.length = 0;
    vi.stubGlobal('AudioContext', class { constructor() { ctx = new FakeContext(); return ctx; } });
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('PeriodicWave', class {});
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
  it('picks up held notes when a frozen channel plays them again, and drops them when it is frozen', async () => {
    const live = { ...arr(16), notes: [0, 8].map((b) => ({ tick: b * PPQ, dur: 8 * PPQ, pitch: 60, vel: 1, channel: 't', instrument: 'piano' as const })) }, frozen = { ...live, notes: [], clips: [], frozen: ['t'] };
    await engine.start(live, opts, 0); engine.stop();
    starts.length = offsets.length = 0;
    await engine.start(frozen, opts, 0);
    run(1); expect(starts).toEqual([]);
    engine.update({}, live); await vi.advanceTimersByTimeAsync(0);
    expect(starts).toHaveLength(1); expect(offsets[0]).toBeCloseTo(1, 0);
    run(4); expect(starts).toHaveLength(2);
    stops.length = 0; const now = ctx.currentTime;
    engine.update({}, { ...frozen, clips: [] }); await vi.advanceTimersByTimeAsync(0);
    expect(stops.some((t) => t >= now && t < now + 0.2)).toBe(true);
    // Nothing is left to be stopped twice, and a restart begins afresh.
    engine.stop(); starts.length = 0; await engine.start(live, opts, 0); run(0.2); expect(starts).toHaveLength(1);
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
  it.each(['strings', 'piano'] as const)('holds a live %s note until its key is released', async (instrument) => {
    engine.ensure();
    await engine.preload(instrument);
    const release = engine.hold(instrument, 60, 0.8);
    expect(oscillators.length + starts.length).toBeGreaterThan(0);
    // Nothing is due to end soon by itself, other than a short transient.
    expect(Math.max(...stops)).toBeGreaterThan(10);
    ctx.currentTime = 2;
    stops.length = 0;
    release();
    expect(stops.length).toBeGreaterThan(0);
    expect(Math.max(...stops)).toBeLessThan(2.3);
  });
  it('honours Stop while sounds are loading', async () => {
    const started = engine.start(arr(4), opts, 0);
    engine.stop();
    expect((await started).started).toBe(false);
    expect(engine.playing).toBe(false);
  });
  it('starts a held note part-way when playback begins inside it, and skips finished ones', async () => {
    const held: Arrangement = { ...arr(8), notes: [
      { tick: 0, dur: 4 * PPQ, pitch: 60, vel: 1, channel: 't', instrument: 'piano' },
      { tick: 0, dur: PPQ / 2, pitch: 64, vel: 1, channel: 't', instrument: 'piano' },
      { tick: 0, dur: 4 * PPQ, pitch: 0, vel: 1, channel: 'drums', instrument: 'drums', drum: 'crash' },
      { tick: 0, dur: 4 * PPQ, pitch: 60, vel: 1, channel: 't', instrument: 'strings' },
    ] };
    await engine.start(held, opts, PPQ);
    expect(offsets).toEqual([0.5]);
    expect(oscillators.length).toBeGreaterThan(0);
  });
  it('comes round the loop into a note that is still held there', async () => {
    const held: Arrangement = { ...arr(8), notes: [{ tick: 0, dur: 8 * PPQ, pitch: 60, vel: 1, channel: 't', instrument: 'piano' }] };
    await engine.start(held, { ...opts, loop: { start: 2 * PPQ, end: 4 * PPQ } }, 0);
    run(4);
    expect(offsets.slice(0, 3)).toEqual([0, 1, 1]);
  });
  it('stops when the song is cut short behind the playhead', async () => {
    await engine.start(arr(16), opts, 0);
    run(3);
    engine.update({}, arr(4));
    run(0.4);
    expect(engine.playing).toBe(false);
    expect(engine.tick).toBe(0);
  });
  it('goes back into the loop when the song is cut short behind the playhead', async () => {
    const loop = (beats: number) => ({ ...opts, loop: { start: 0, end: beats * PPQ } });
    await engine.start(arr(16), loop(16), 0);
    run(3);
    engine.update(loop(4), arr(4));
    run(0.5);
    expect(engine.playing).toBe(true);
    expect(engine.tick).toBeLessThan(4 * PPQ);
  });
  it('stays in a loop whose end is pulled in behind the playhead', async () => {
    await engine.start(arr(16), { ...opts, loop: { start: 0, end: 8 * PPQ } }, 0);
    run(3);
    engine.update({ loop: { start: 0, end: 4 * PPQ } });
    run(6);
    expect(engine.playing).toBe(true);
    expect(engine.tick).toBeLessThan(4 * PPQ);
  });
  it('plays on when the song gets longer just before the end', async () => {
    await engine.start(arr(4), opts, 0);
    run(1.95);
    engine.update({}, arr(8));
    run(1);
    expect(engine.playing).toBe(true);
    run(2);
    expect(starts).toHaveLength(8);
  });
  it('skips what it missed when the page was frozen, instead of playing it all at once', async () => {
    await engine.start(arr(32), opts, 0);
    run(1);
    const before = starts.length;
    ctx.currentTime += 5;
    vi.advanceTimersByTime(25);
    expect(starts.length - before).toBeLessThanOrEqual(1);
    run(1);
    expect(starts.length - before).toBeLessThanOrEqual(4);
  });
  it('asks for the audio back after a phone call and carries on from the same place', async () => {
    await engine.start(arr(16), opts, 0);
    run(1);
    const at = engine.tick;
    ctx.state = 'interrupted';
    ctx.onState();
    expect(ctx.resumed).toBe(1);
    expect(engine.tick).toBe(at);
    run(0.5);
    expect(engine.tick).toBeGreaterThan(at);
  });
  it('plays on with a neighbouring recording when a sound file is missing', async () => {
    vi.stubGlobal('fetch', async (url: string) => (url.includes('C4') ? { ok: false, status: 404 } : { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
    const near: Arrangement = { ...arr(4), notes: [60, 72].map((pitch, i) => ({ tick: i * PPQ, dur: 100, pitch, vel: 1, channel: 't', instrument: 'piano' as const })) };
    expect((await engine.start(near, opts, 0)).failed).toBe(1);
    run(1);
    expect(starts).toHaveLength(2);
  });
  it('applies a seek made while sounds were loading', async () => {
    const started = engine.start(arr(8), opts, 0);
    engine.seek(4 * PPQ);
    await started;
    expect(engine.tick).toBeGreaterThanOrEqual(4 * PPQ);
  });
  it('leaves written notes exactly in time when the band is humanised', async () => {
    await engine.start(arr(8), { ...opts, humanize: true }, 0);
    run(4);
    expect(gaps().every((g) => g === 0.5)).toBe(true);
  });
});
