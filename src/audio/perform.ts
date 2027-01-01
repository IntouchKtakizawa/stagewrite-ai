// What pedals and wheels do to the sound of a channel. Everything that a channel plays leans on the same few
// signals, so notes that sound already follow a wheel as well as new ones. The sustain pedal is not here: it
// makes notes longer (see controls.ts).
import { CONTROL } from '../state/schema';
import { BEND_RANGE, lastAt, lineValue, restOf, type ControlLine } from './controls';
import type { Voice } from './voices';

/** Cents of vibrato to each side with the wheel or the pressure all the way up. */
const VIBRATO = 50;
const VIBRATO_HZ = 5.5;
/** Seconds in which a step has gone two thirds of the way: too quick to hear, slow enough not to click. */
const EASE = 0.002;
/** Range of the curve that turns cents into speed. */
const REACH = 4800;

let curve: Float32Array<ArrayBuffer> | null = null;
/** Cents over `REACH` in, how much faster than normal out. Not every browser can detune a recording, so its speed is moved. */
const speedCurve = () => (curve ??= Float32Array.from({ length: 8193 }, (_, i) => 2 ** (((i / 4096 - 1) * REACH) / 1200) - 1) as Float32Array<ArrayBuffer>);

/** What a voice offers to be bent. */
export interface Bendable { detunes: AudioParam[]; /** Speeds of recordings, with the speed each has at rest. */ speeds: { param: AudioParam; rate: number }[] }

export class Performer {
  private ctx: BaseAudioContext;
  private bend: ConstantSourceNode;
  private vibrato: OscillatorNode;
  private wheel: GainNode;
  private pressure: GainNode;
  private cents: GainNode;
  private speed: WaveShaperNode;
  /** Added to a level of 1. */
  private loud: ConstantSourceNode;
  private levels = new Map<AudioNode, GainNode>();
  private values = new Map<number, number>();
  private range = BEND_RANGE;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.cents = ctx.createGain();
    this.bend = ctx.createConstantSource(); this.bend.offset.value = 0;
    this.loud = ctx.createConstantSource(); this.loud.offset.value = 0;
    this.vibrato = ctx.createOscillator(); this.vibrato.frequency.value = VIBRATO_HZ;
    this.wheel = ctx.createGain(); this.wheel.gain.value = 0;
    this.pressure = ctx.createGain(); this.pressure.gain.value = 0;
    this.bend.connect(this.cents);
    this.vibrato.connect(this.wheel).connect(this.cents);
    this.vibrato.connect(this.pressure).connect(this.cents);
    const share = ctx.createGain();
    share.gain.value = 1 / REACH;
    this.speed = ctx.createWaveShaper(); this.speed.curve = speedCurve();
    this.cents.connect(share).connect(this.speed);
    for (const s of [this.bend, this.loud, this.vibrato]) s.start();
  }

  /** How many times as long as at rest a recording may last when it is bent all the way down. */
  get slack(): number { return 2 ** ((this.range + VIBRATO / 50) / 12); }

  setRange(semitones: number) {
    if (semitones === this.range) return;
    this.range = semitones;
    const v = this.values.get(CONTROL.bend);
    if (v !== undefined) this.set(CONTROL.bend, v, this.ctx.currentTime);
  }

  /** The place in front of `dest` where the voices go in. Always the same one, because voices know their channel by it. */
  into(dest: AudioNode): AudioNode {
    let g = this.levels.get(dest);
    if (!g) {
      this.levels.set(dest, g = this.ctx.createGain());
      this.loud.connect(g.gain);
      g.connect(dest);
    }
    return g;
  }

  /** Let a voice follow the wheels. Returns what lets go of it. */
  lead(b: Bendable): () => void {
    const joints: [AudioNode, GainNode][] = [], join = (from: AudioNode, by: number, to: AudioParam[]) => {
      const g = this.ctx.createGain();
      g.gain.value = by;
      from.connect(g);
      to.forEach((p) => g.connect(p));
      joints.push([from, g]);
    };
    if (b.detunes.length) join(this.cents, 1, b.detunes);
    for (const s of b.speeds) join(this.speed, s.rate, [s.param]);
    return () => joints.forEach(([from, g]) => { try { from.disconnect(g); } catch { /* the channel is gone already */ } });
  }

  private param(control: number): { param: AudioParam; value: (v: number) => number } | null {
    switch (control) {
      case CONTROL.bend: return { param: this.bend.offset, value: (v) => (v - 0.5) * 200 * this.range };
      case CONTROL.modulation: return { param: this.wheel.gain, value: (v) => v * VIBRATO };
      case CONTROL.pressure: return { param: this.pressure.gain, value: (v) => v * VIBRATO };
      case CONTROL.expression: return { param: this.loud.offset, value: (v) => v * v - 1 };
      default: return null;
    }
  }

  /** Move a control now or at a time to come. */
  set(control: number, value: number, time: number) {
    const p = this.param(control);
    this.values.set(control, value);
    p?.param.setTargetAtTime(p.value(value), Math.max(0, time), EASE);
  }

  /** Put every control where its line is at `tick`, from `time` on. */
  prime(lines: readonly ControlLine[], tick: number, time: number) {
    // One whose line was taken away goes back to rest.
    for (const control of new Set([...this.values.keys(), ...lines.map((l) => l.control)])) {
      const p = this.param(control), l = lines.find((x) => x.control === control), v = l ? lineValue(l, tick) : restOf(control);
      this.values.set(control, v);
      if (!p) continue;
      p.param.cancelScheduledValues(time);
      p.param.setValueAtTime(p.value(v), time);
    }
  }
  /** Follow the lines after `from`, up to and including `to`. */
  follow(lines: readonly ControlLine[], from: number, to: number, timeOf: (tick: number) => number) {
    for (const l of lines) for (let i = lastAt(l.points, from) + 1; i < l.points.length && l.points[i].tick <= to; i++) this.set(l.control, l.points[i].value, timeOf(l.points[i].tick));
  }

  dispose() {
    for (const s of [this.bend, this.loud, this.vibrato]) { s.stop(); s.disconnect(); }
    for (const g of this.levels.values()) g.disconnect();
    this.levels.clear();
  }
}

/** Connects a new voice, and lets go of it when it has ended. */
export function leadVoice(p: Performer, v: Voice) {
  if (!v.bends) return;
  const leave = p.lead(v.bends), { onended } = v;
  v.onended = () => { leave(); onended?.(); };
}
