// What an effect is. An effect is a small piece of arithmetic (a kernel) with a list of its
// parameters. The kernel knows nothing of Web Audio: tests run it on plain arrays, and
// fx/worklet.ts runs the same code in the audio thread, live and in export.

export type Unit = 'dB' | 'Hz' | '%' | 'ms' | 's' | 'st' | 'ct' | ':1' | '';

export interface ParamDef {
  /** Letters and digits only: automation and saved songs name it. Never rename one. */
  id: string;
  name: string;
  min: number;
  max: number;
  def: number;
  unit: Unit;
  /** log: equal steps of the knob multiply the value. For frequencies and times; min must be above 0. */
  scale?: 'log';
  step?: number;
  /** Names of the values 0, 1, 2… for a choice instead of a number. */
  options?: readonly string[];
  /** Controls with the same group are drawn together. */
  group?: string;
  /** Learned from the sound and not set by hand: it has no knob and no line of automation, and loading other settings keeps it. */
  hidden?: true;
}

export type Params = Readonly<Record<string, number>>;

/** Always stereo in and out. `n` is at most 128. In and out are never the same arrays. Must not allocate memory. */
export interface Kernel {
  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, n: number, p: Params, /** What an effect with a `sidechain` listens to instead of its own input. */ keyL?: Float32Array, keyR?: Float32Array): void;
  /** What it is doing now, for display: gain reduction in dB, or the detected pitch, as the effect defines. */
  meter?(): number;
}

export type FxCategory = 'EQ and filters' | 'Dynamics' | 'Reverb and delay' | 'Modulation' | 'Saturation' | 'Pitch and voice' | 'Guitar and bass' | 'Utility' | 'Metering';

export interface EffectBase {
  /** Saved in songs. Letters and digits only; never rename one. */
  id: string;
  name: string;
  category: FxCategory;
  about: string;
  params: readonly ParamDef[];
  presets?: readonly { name: string; params: Record<string, number> }[];
  /** It can be moved by the sound of another channel. */
  sidechain?: true;
  /** What the meter shows. */
  meter?: { name: string; unit: Unit; min: number; max: number };
  /** Samples by which the output is late, whatever the parameters. The desk lines everything else up with it. */
  latency?(sampleRate: number): number;
  /** Seconds it goes on sounding after its input stops. */
  tail?(p: Params): number;
}

/** `light` asks for less exact work, with the same latency. Only playback does, and only when it is chosen in the settings. */
export interface KernelEffect extends EffectBase { create(sampleRate: number, light?: boolean): Kernel }

/** Every parameter with its default filled in and limits applied. */
export function fillParams(defs: readonly ParamDef[], given: Params = {}): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of defs) { const v = given[d.id]; out[d.id] = Number.isFinite(v) ? Math.min(d.max, Math.max(d.min, v)) : d.def; }
  return out;
}

/** 0..1 across the range of a parameter, as its knob and its automation are drawn. */
export function toUnit(d: ParamDef, v: number): number {
  const x = Math.min(d.max, Math.max(d.min, v));
  return d.scale === 'log' ? Math.log(x / d.min) / Math.log(d.max / d.min) : (x - d.min) / (d.max - d.min);
}
export function fromUnit(d: ParamDef, u: number): number {
  const x = Math.min(1, Math.max(0, u));
  const v = d.scale === 'log' ? d.min * (d.max / d.min) ** x : d.min + x * (d.max - d.min);
  return d.options ? Math.round(v) : v;
}

export function formatParam(d: ParamDef, v: number): string {
  if (d.options) return d.options[Math.round(v - d.min)] ?? '';
  if (d.unit === 'Hz') return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} kHz` : `${v.toFixed(v < 100 ? 1 : 0)} Hz`;
  if (d.unit === '%') return `${Math.round(v)}%`;
  if (d.unit === ':1') return `${v.toFixed(1)}:1`;
  const text = Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(d.unit === 's' || d.unit === '' ? 2 : 1);
  return `${d.unit === 'dB' && v > 0 ? '+' : ''}${text}${d.unit && ` ${d.unit}`}`;
}
