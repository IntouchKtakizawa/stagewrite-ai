// The mixing desk and the band of voices on it. The engine owns one for live playback and audio
// export makes one on an offline context, so both share every level, limit and habit.
import type { RenderedNote } from './arrange';
import { startClick, startDrum, startNote, type NoteSpec, type Voice } from './voices';
import type { DrumVoice } from './presets';

export interface ChannelMix { gain: number; pan: number }

/** Seconds by which the two compressors delay everything they pass. */
export const MASTER_LATENCY = 0.012;
const CEILING = 0.97;
const KNEE = 0.8;

/** Straight through up to the knee, then bent so that no input can pass the ceiling. */
function ceilingCurve(range: number): Float32Array<ArrayBuffer> {
  const n = 8193, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * range, a = Math.abs(x);
    out[i] = Math.sign(x) * (a <= KNEE ? a : KNEE + (CEILING - KNEE) * Math.tanh((a - KNEE) / (CEILING - KNEE)));
  }
  return out;
}

/** Output chain: level, gentle glue, limiter, ceiling. Connect `out` to a destination. */
export function buildMaster(ctx: BaseAudioContext, level: number): { input: GainNode; out: AudioNode } {
  const input = ctx.createGain();
  input.gain.value = level;
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -14;
  glue.ratio.value = 3;
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -3;
  limit.knee.value = 0;
  limit.ratio.value = 20;
  limit.attack.value = 0.002;
  limit.release.value = 0.12;
  // A DynamicsCompressor adds make-up gain by itself; take the limiter's back out. The shaper only
  // accepts -1..1, so the signal goes through it scaled down.
  const range = 4;
  const trim = ctx.createGain();
  trim.gain.value = 10 ** (-(0.6 * 3 * (1 - 1 / 20)) / 20) / range;
  const ceiling = ctx.createWaveShaper();
  ceiling.curve = ceilingCurve(range);
  input.connect(glue).connect(limit).connect(trim).connect(ceiling);
  return { input, out: ceiling };
}

interface Live { voice: Voice; channel: string; tag: DrumVoice | 'crash' | null }

/** Repeatable randomness, so exporting the same song twice gives the same file. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Channel { gain: GainNode; pan: StereoPannerNode; meter?: AnalyserNode }

export class Player {
  readonly ctx: BaseAudioContext;
  readonly master: GainNode;
  readonly out: AudioNode;
  private channels = new Map<string, Channel>();
  private mix: Record<string, ChannelMix> = {};
  private live = new Set<Live>();
  private maxVoices: number;
  private random: () => number;
  private scope = new Float32Array(1024);

  constructor(ctx: BaseAudioContext, opts: { level: number; maxVoices: number; random?: () => number }) {
    this.ctx = ctx;
    this.maxVoices = opts.maxVoices;
    this.random = opts.random ?? Math.random;
    const { input, out } = buildMaster(ctx, opts.level);
    this.master = input;
    this.out = out;
  }

  private channel(id: string): Channel {
    let c = this.channels.get(id);
    if (!c) {
      c = { gain: this.ctx.createGain(), pan: this.ctx.createStereoPanner() };
      // A new channel starts at its level; only later changes glide.
      const m = this.mix[id];
      if (m) { c.gain.gain.value = m.gain; c.pan.pan.value = m.pan; }
      c.gain.connect(c.pan).connect(this.master);
      this.channels.set(id, c);
    }
    return c;
  }

  setMix(mix: Record<string, ChannelMix>) {
    const old = this.mix;
    this.mix = { ...old, ...mix };
    const t = this.ctx.currentTime;
    for (const [id, m] of Object.entries(mix)) {
      const c = this.channels.get(id);
      const was = old[id];
      if (!c || (was && was.gain === m.gain && was.pan === m.pan)) continue;
      c.gain.gain.setTargetAtTime(m.gain, t, 0.015);
      c.pan.pan.setTargetAtTime(m.pan, t, 0.015);
    }
  }

  /** Forget channels of deleted tracks. Call while nothing is sounding. */
  prune(keep: Record<string, ChannelMix>) {
    for (const [id, c] of this.channels) if (!(id in keep)) { c.pan.disconnect(); c.gain.disconnect(); this.channels.delete(id); delete this.mix[id]; }
  }

  /** Peak level of a channel after its fader, 0..1. A meter is only attached once somebody looks. */
  level(id: string): number {
    const c = this.channels.get(id);
    if (!c) return 0;
    if (!c.meter) {
      c.meter = this.ctx.createAnalyser();
      c.meter.fftSize = this.scope.length;
      c.gain.connect(c.meter);
    }
    c.meter.getFloatTimeDomainData(this.scope);
    let peak = 0;
    for (const x of this.scope) { const a = x < 0 ? -x : x; if (a > peak) peak = a; }
    return Math.min(1, peak);
  }

  private add(voice: Voice | null, channel: string, tag: Live['tag'] = null): Voice | null {
    if (!voice) return null;
    const entry: Live = { voice, channel, tag };
    this.live.add(entry);
    voice.onended = () => { this.live.delete(entry); };
    return voice;
  }

  /** Make room at `time`: voices nobody hears go first, then the ones that have sounded longest. */
  private makeRoom(time: number) {
    if (this.live.size < this.maxVoices) return;
    const now = this.ctx.currentTime;
    let count = 0;
    let victim: Live | null = null, best = Infinity;
    for (const l of this.live) {
      const { start, end } = l.voice;
      if (end < now) { this.live.delete(l); continue; }
      if (start > time || end <= time + 0.03) continue;
      count++;
      // Low bass notes and drums carry the song, so they are taken last.
      const score = start + (this.mix[l.channel]?.gain === 0 ? -1e6 : 0) + (l.tag || l.channel === 'bass' ? 1e6 : 0);
      if (score < best) { best = score; victim = l; }
    }
    if (count >= this.maxVoices) victim?.voice.stop(time);
  }

  /** Null when the instrument's sample has not loaded. */
  note(n: NoteSpec, channel: string): Voice | null {
    this.makeRoom(n.time);
    return this.add(startNote(this.ctx, this.channel(channel).gain, n), channel);
  }

  drum(voice: DrumVoice | 'crash', time: number, vel: number) {
    this.makeRoom(time);
    // Closing the hi-hat silences an open one.
    if (voice === 'hat') for (const l of this.live) if (l.tag === 'open' && l.voice.start < time) l.voice.stop(time, 0.04);
    this.add(startDrum(this.ctx, this.channel('drums').gain, voice, time, vel, this.random()), 'drums', voice);
  }

  click(time: number, accent: boolean) {
    this.add(startClick(this.ctx, this.channel('click').gain, time, accent), 'click');
  }

  /**
   * Play a note of an arrangement at `time`. Written notes stay exactly where they were put; with
   * `humanize`, the band is loosened up a little.
   */
  perform(n: RenderedNote, time: number, o: { seconds: number; humanize: boolean; earliest: number; offset?: number }) {
    const band = o.humanize && !o.offset && (n.channel === 'chords' || n.channel === 'bass' || n.channel === 'drums');
    const t = Math.max(o.earliest, time + (o.offset ? 0 : n.delay ?? 0) + (band ? (this.random() - 0.5) * 0.014 : 0));
    const vel = band ? n.vel * (0.85 + this.random() * 0.15) : n.vel;
    if (n.instrument === 'drums') this.drum(n.drum!, t, vel);
    else this.note({ instrument: n.instrument, pitch: n.pitch, time: t, dur: o.seconds, vel, offset: o.offset }, n.channel);
  }

  /** Fade everything out from `at`, including notes that have not started yet. */
  silence(at = this.ctx.currentTime, fade = 0.03) {
    for (const l of this.live) l.voice.stop(at, fade);
    this.live.clear();
  }

  /** Cancel notes due at or after `time`, leaving what already sounds alone. */
  cancelFrom(time: number) {
    for (const l of this.live) if (l.voice.start >= time - 0.0005) { l.voice.stop(Math.max(this.ctx.currentTime, 0), 0.005); this.live.delete(l); }
  }

  get voiceCount() { return this.live.size; }
}
