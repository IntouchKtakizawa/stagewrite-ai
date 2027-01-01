// How every sound is made. Works on any audio context, so live playback and audio export are the
// same code and sound the same.
import { isSampled, type DrumVoice, type InstrumentId, type SynthInstrument } from './presets';
import type { Click } from '../music/metre';
import { drumSample, sampleFor } from './samples';
import type { Bendable } from './perform';

export interface NoteSpec {
  instrument: InstrumentId;
  pitch: number;
  /** Context time at which it is heard. */
  time: number;
  /** Seconds. */
  dur: number;
  /** 0..1 */
  vel: number;
  /** Seconds of the note that are already over, when playback starts in the middle of it. */
  offset?: number;
  /** It may be bent. A recording then lasts up to this many times as long. */
  slack?: number;
}

/** One sounding note. */
export interface Voice {
  start: number;
  /** When it has died away completely. */
  end: number;
  /** Fade out from `at`. Never clicks, whatever the envelope is doing. Later calls can only make it earlier. */
  stop(at: number, fade?: number): void;
  /** Let go of the key at `at`: the sound ends as its own release says. Without it, a voice is faded out. */
  release?(at: number): void;
  onended: (() => void) | null;
  /** What pitch bend and vibrato move. Drums have none. */
  bends?: Bendable;
}

export const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/**
 * Wire sources into a voice. The last gain holds a fixed level, so it is free to be faded by stop()
 * without having to know where the envelope has got to.
 */
function makeVoice(ctx: BaseAudioContext, dest: AudioNode, tail: AudioNode, sources: AudioScheduledSourceNode[], start: number, end: number, level: number, bufferOffset?: number): Voice {
  const out = ctx.createGain();
  out.gain.value = level;
  tail.connect(out).connect(dest);
  const voice: Voice = {
    start, end, onended: null,
    stop(at, fade = 0.03) {
      const t = Math.max(at, 0);
      if (t + fade >= voice.end) return;
      voice.end = t + fade;
      out.gain.cancelScheduledValues(0);
      out.gain.setValueAtTime(level, t);
      out.gain.linearRampToValueAtTime(0, t + fade);
      for (const s of sources) try { s.stop(t + fade + 0.005); } catch { /* already finished */ }
    },
  };
  sources.forEach((s, i) => {
    if (i === 0 && bufferOffset !== undefined) (s as AudioBufferSourceNode).start(start, bufferOffset);
    else s.start(start);
    s.stop(end);
  });
  sources[0].onended = () => { out.disconnect(); voice.onended?.(); };
  return voice;
}

interface Envelope { attack: number; decay: number; sustain: number; release: number }

/**
 * Attack, decay to a level, hold, release. Returns the time at which it has faded out. Each stage
 * starts from wherever the last one ended, so short notes do not click.
 */
function adsr(p: AudioParam, t: number, dur: number, e: Envelope, offset = 0): number {
  // Coming in half way: the attack is over, so only fade in fast enough not to click.
  const attack = offset > 0 ? 0.015 : Math.min(e.attack, Math.max(0.003, dur * 0.7));
  const off = t + Math.max(attack, dur);
  const from = offset > 0 ? e.sustain + (1 - e.sustain) * Math.exp(-offset / (e.decay / 3)) : 1;
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(from, t + attack);
  if (e.sustain < 1) p.setTargetAtTime(e.sustain, t + attack, e.decay / 3);
  p.setTargetAtTime(0, off, e.release / 7);
  return off + e.release;
}

/** A struck sound: it dies away by itself (time constant `tau`) and is damped at the end of the note. */
function struck(p: AudioParam, t: number, dur: number, tau: number, release: number, offset = 0, attack = 0.002): number {
  const off = t + Math.max(attack, dur);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(Math.exp(-offset / tau), t + (offset ? 0.008 : attack));
  p.setTargetAtTime(0, t + (offset ? 0.008 : attack), tau);
  p.setTargetAtTime(0, Math.max(off, t + 0.009), release / 7);
  return Math.max(off, t + 0.009) + release;
}

type Build = (k: Kit) => { tail: AudioNode; end: number };

/** Small helpers bound to one note. */
class Kit {
  sources: AudioScheduledSourceNode[] = [];
  /** Pitches of the oscillators that are heard. */
  detunes: AudioParam[] = [];
  f: number;
  offset: number;
  ctx: BaseAudioContext; n: NoteSpec;
  constructor(ctx: BaseAudioContext, n: NoteSpec) { this.ctx = ctx; this.n = n; this.f = midiToHz(n.pitch); this.offset = n.offset ?? 0; }
  /** Keep a frequency inside what this sample rate can hold. */
  safe(hz: number) { return Math.min(hz, this.ctx.sampleRate * 0.45); }
  osc(type: OscillatorType | PeriodicWave, hz: number, detune = 0) {
    const o = this.ctx.createOscillator();
    if (type instanceof PeriodicWave) o.setPeriodicWave(type); else o.type = type;
    o.frequency.value = this.safe(hz);
    o.detune.value = detune;
    this.sources.push(o);
    this.detunes.push(o.detune);
    return o;
  }
  gain(v: number) { const g = this.ctx.createGain(); g.gain.value = v; return g; }
  filter(type: BiquadFilterType, hz: number, q = 0.7) {
    const b = this.ctx.createBiquadFilter();
    b.type = type; b.frequency.value = this.safe(hz); b.Q.value = q;
    return b;
  }
  pan(v: number) { const p = this.ctx.createStereoPanner(); p.pan.value = v; return p; }
  /** Slow oscillator added to a parameter. With `delay` it fades in, as a player's vibrato does. */
  lfo(hz: number, depth: number, targets: AudioParam[], delay = 0) {
    const g = this.gain(depth);
    if (delay && !this.offset) {
      g.gain.setValueAtTime(0, this.n.time);
      g.gain.setValueAtTime(0, this.n.time + delay);
      g.gain.linearRampToValueAtTime(depth, this.n.time + delay * 2);
    }
    this.osc('sine', hz).connect(g);
    // It is not heard itself, so a bend must not make it faster.
    this.detunes.pop();
    targets.forEach((t) => g.connect(t));
  }
}

const waves = new WeakMap<BaseAudioContext, PeriodicWave>();
/** Drawbars 16', 5 1/3', 8', 4', 2 2/3' and 2' as one waveform, an octave below the played note. */
function organWave(ctx: BaseAudioContext): PeriodicWave {
  let w = waves.get(ctx);
  if (!w) {
    const imag = new Float32Array(17);
    ([[1, 0.6], [2, 1], [3, 0.55], [4, 0.6], [6, 0.18], [8, 0.28], [12, 0.05], [16, 0.09]] as const).forEach(([h, a]) => { imag[h] = a; });
    w = ctx.createPeriodicWave(new Float32Array(17), imag);
    waves.set(ctx, w);
  }
  return w;
}

const SYNTHS: Record<SynthInstrument, { level: number; build: Build }> = {
  // Two FM pairs: a warm body whose brightness follows velocity, and a short metallic tine.
  epiano: {
    level: 0.13,
    build(k) {
      const { time: t, dur, vel } = k.n;
      const env = k.gain(0);
      const tau = 1.5 * 2 ** ((60 - k.n.pitch) / 26);
      const end = struck(env.gain, t, dur, tau, 0.22, k.offset, 0.003);
      const body = k.osc('sine', k.f);
      const m1 = k.osc('sine', k.f, 3);
      const i1 = k.gain(0);
      const bright = k.f * (0.25 + 1.5 * vel * vel) * Math.exp(-k.offset / 0.5);
      i1.gain.setValueAtTime(bright, t);
      i1.gain.setTargetAtTime(k.f * 0.12, t, 0.5);
      m1.connect(i1).connect(body.frequency);
      body.connect(env);
      if (k.offset < 0.2) {
        const tine = k.osc('sine', k.f, 2);
        const m2 = k.osc('sine', Math.min(k.f * 14, 9000));
        const i2 = k.gain(0);
        i2.gain.setValueAtTime(k.f * (0.4 + 2.2 * vel), t);
        i2.gain.setTargetAtTime(0, t, 0.07);
        m2.connect(i2).connect(tine.frequency);
        const g2 = k.gain(0.22);
        tine.connect(g2).connect(env);
      }
      return { tail: env, end };
    },
  },
  organ: {
    level: 0.09,
    build(k) {
      const { time: t, dur } = k.n;
      const env = k.gain(0);
      const end = adsr(env.gain, t, dur, { attack: 0.008, decay: 0.1, sustain: 1, release: 0.07 }, k.offset);
      const main = k.osc(organWave(k.ctx), k.f / 2);
      main.connect(env);
      if (!k.offset) {
        // Second-harmonic percussion at the front of the note.
        const perc = k.osc('sine', k.f * 2);
        const g = k.gain(0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.4, t + 0.003);
        g.gain.setTargetAtTime(0, t + 0.003, 0.09);
        perc.connect(g).connect(env);
      }
      // A turning speaker bends pitch and level together.
      const turn = k.gain(1);
      env.connect(turn);
      k.lfo(5.9, 5, [main.detune]);
      k.lfo(5.9, 0.07, [turn.gain]);
      return { tail: turn, end };
    },
  },
  vibraphone: {
    level: 0.13,
    build(k) {
      const { time: t, dur, vel } = k.n;
      const env = k.gain(0);
      const end = struck(env.gain, t, dur, 1.6 * 2 ** ((65 - k.n.pitch) / 30), 0.45, k.offset);
      k.osc('sine', k.f).connect(env);
      // The bar's second and third modes, two octaves and about 3 1/3 octaves up.
      for (const [ratio, amp, tau] of [[4, 0.1 + 0.2 * vel, 0.3], [10, 0.12 * vel, 0.05]] as const) {
        if (k.offset > tau * 4 || k.f * ratio > 15000) continue;
        const g = k.gain(0);
        g.gain.setValueAtTime(amp * Math.exp(-k.offset / tau), t);
        g.gain.setTargetAtTime(0, t, tau);
        k.osc('sine', k.f * ratio).connect(g).connect(env);
      }
      const motor = k.gain(0.86);
      env.connect(motor);
      k.lfo(5, 0.14, [motor.gain]);
      return { tail: motor, end };
    },
  },
  strings: {
    level: 0.065,
    build(k) {
      const { time: t, dur, vel } = k.n;
      const env = k.gain(0);
      const end = adsr(env.gain, t, dur, { attack: 0.16 - 0.09 * vel, decay: 0.4, sustain: 0.85, release: 0.38 }, k.offset);
      const tone = k.filter('lowpass', Math.max(k.f * 2.5, 1500 + 3600 * vel));
      const oscs = ([[-0.55, -8], [-0.25, 3.5], [0.25, -3], [0.55, 9]] as const).map(([side, cents]) => {
        const o = k.osc('sawtooth', k.f, cents);
        o.connect(k.pan(side)).connect(tone);
        return o;
      });
      k.lfo(5.1, 5, oscs.map((o) => o.detune), 0.25);
      const body = k.filter('highpass', Math.min(k.f * 0.8, 180));
      tone.connect(body).connect(env);
      return { tail: env, end };
    },
  },
  pad: {
    level: 0.06,
    build(k) {
      const { time: t, dur, vel } = k.n;
      const env = k.gain(0);
      const end = adsr(env.gain, t, dur, { attack: 0.32, decay: 0.8, sustain: 0.85, release: 0.95 }, k.offset);
      const open = Math.max(k.f * 2, 600 + 2200 * vel);
      const tone = k.filter('lowpass', k.offset ? open : open * 0.45, 1.2);
      if (!k.offset) tone.frequency.setTargetAtTime(k.safe(open), t, 0.6);
      k.osc('sawtooth', k.f, -9).connect(k.pan(-0.6)).connect(tone);
      k.osc('sawtooth', k.f, 8).connect(k.pan(0.6)).connect(tone);
      const low = k.gain(0.9);
      k.osc('triangle', k.f, 1).connect(low).connect(tone);
      const air = k.gain(0.25);
      k.osc('triangle', k.f * 2, -4).connect(air).connect(tone);
      tone.connect(env);
      return { tail: env, end };
    },
  },
  lead: {
    level: 0.11,
    build(k) {
      const { time: t, dur, vel } = k.n;
      const env = k.gain(0);
      const end = adsr(env.gain, t, dur, { attack: 0.008, decay: 0.3, sustain: 0.75, release: 0.12 }, k.offset);
      const rest = k.f * 3 + 1200 * vel;
      const tone = k.filter('lowpass', rest, 2.5);
      if (!k.offset) {
        tone.frequency.setValueAtTime(k.safe(rest + 5000 * vel), t);
        tone.frequency.setTargetAtTime(k.safe(rest), t, 0.12);
      }
      const a = k.osc('sawtooth', k.f, -5), b = k.osc('sawtooth', k.f, 6), sub = k.osc('square', k.f / 2);
      a.connect(tone); b.connect(tone);
      sub.connect(k.gain(0.3)).connect(tone);
      k.lfo(5.4, 11, [a.detune, b.detune], 0.28);
      tone.connect(env);
      return { tail: env, end };
    },
  },
  synthbass: {
    level: 0.14,
    build(k) {
      const { time: t, dur, vel } = k.n;
      const env = k.gain(0);
      const end = adsr(env.gain, t, dur, { attack: 0.004, decay: 0.35, sustain: 0.7, release: 0.07 }, k.offset);
      const rest = Math.max(180, k.f * 2.2);
      const tone = k.filter('lowpass', rest, 4);
      if (!k.offset) {
        tone.frequency.setValueAtTime(rest + 2600 * vel * vel, t);
        tone.frequency.setTargetAtTime(rest, t, 0.09);
      }
      k.osc('sawtooth', k.f).connect(k.gain(0.6)).connect(tone);
      k.osc('square', k.f, -6).connect(k.gain(0.35)).connect(tone);
      const sub = k.osc('sine', k.f);
      sub.connect(k.gain(0.6)).connect(env);
      tone.connect(env);
      return { tail: env, end };
    },
  },
};

/**
 * The recordings were made at very different levels, so each gets its own gain. Together with the
 * levels in SYNTHS this puts all instruments at a similar loudness, so changing a track's sound
 * does not upset the mix.
 */
const SAMPLE_LEVEL: Partial<Record<InstrumentId, number>> = {
  piano: 2.4, bass: 2.2, 'guitar-clean': 1.7, 'guitar-nylon': 1.7, 'guitar-jazz': 1.4, 'guitar-overdrive': 0.8, 'guitar-distortion': 0.8, ukulele: 0.6,
};

const RELEASE: Partial<Record<InstrumentId, number>> = { bass: 0.09, piano: 0.28 };

/** Start one note. Null when there is nothing to hear: no recording is ready, or it has already died away. */
export function startNote(ctx: BaseAudioContext, dest: AudioNode, n: NoteSpec): Voice | null {
  const { instrument, pitch, time, dur, vel } = n;
  const offset = n.offset ?? 0;
  if (!isSampled(instrument)) {
    const { level, build } = SYNTHS[instrument];
    const k = new Kit(ctx, n);
    const { tail, end } = build(k);
    return Object.assign(makeVoice(ctx, dest, tail, k.sources, time, end, level * vel), { bends: { detunes: k.detunes, speeds: [] } });
  }
  const found = sampleFor(instrument, pitch, ctx);
  if (!found) return null;
  const rate = 2 ** ((pitch - found.root) / 12);
  if (offset * rate >= found.buffer.duration - 0.05) return null;
  const src = ctx.createBufferSource();
  src.buffer = found.buffer;
  src.playbackRate.value = rate;
  const env = ctx.createGain();
  const end = adsr(env.gain, time, dur, { attack: 0.004, decay: 1, sustain: 1, release: RELEASE[instrument] ?? 0.35 }, offset);
  // A quietly played note is duller as well as softer. The recordings hold only one loudness.
  let head: AudioNode = src;
  if (vel < 0.9) {
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.5;
    tone.frequency.value = Math.min(ctx.sampleRate * 0.45, Math.max(midiToHz(pitch) * 3, 1100 * 2 ** (vel * 4.6)));
    head = src.connect(tone);
  }
  head.connect(env);
  return Object.assign(makeVoice(ctx, dest, env, [src], time, end, vel * (SAMPLE_LEVEL[instrument] ?? 0.55), offset * rate), { bends: { detunes: [], speeds: [{ param: src.playbackRate, rate }] } });
}

/** `pick` (0..1) chooses between recordings of the same drum. */
export function startDrum(ctx: BaseAudioContext, dest: AudioNode, voice: DrumVoice | 'crash', time: number, vel: number, pick: number): Voice | null {
  const buffer = drumSample(voice, pick, ctx);
  if (!buffer) return null;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const level = vel * (voice === 'hat' ? 0.45 : voice === 'ride' || voice === 'crash' ? 0.4 : 0.85);
  return makeVoice(ctx, dest, src, [src], time, time + buffer.duration + 0.01, level);
}

export function startClick(ctx: BaseAudioContext, dest: AudioNode, time: number, level: Click): Voice {
  const osc = ctx.createOscillator();
  osc.frequency.value = level === 'bar' ? 1760 : 1175;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, time);
  env.gain.linearRampToValueAtTime(1, time + 0.002);
  env.gain.setTargetAtTime(0, time + 0.002, 0.012);
  osc.connect(env);
  return makeVoice(ctx, dest, env, [osc], time, time + 0.09, level === 'small' ? 0.28 : 0.8);
}
