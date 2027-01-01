// Every control of the synthesiser. A preset is a list of values for these, and a song keeps only what
// was changed from the preset.
import type { SynthPatch } from '../../../state/daw';
import type { ParamDef } from '../../fx/types';
import { getPreset, type Preset } from '../presets';
import { MODELS } from './modal';
import { BODIES } from './pluck';
import { WAVES } from './waves';

/** analog: oscillators and waves that are mixed into each other. fm: four operators. string: a plucked string. modal: things that are struck. */
export type Engine = 'analog' | 'fm' | 'string' | 'modal';

export const FM_ALGORITHMS = ['Two pairs', 'Three into one', 'One into three', 'Pair and two', 'Four alone', 'Stack of three', 'Two into one', 'Stack of four'] as const;

type Spec = [id: string, name: string, min: number, max: number, def: number, unit: ParamDef['unit'], more?: Partial<ParamDef>];
const defs = (group: string, list: Spec[]): ParamDef[] => list.map(([id, name, min, max, def, unit, more]) => ({ id, name, min, max, def, unit, group, ...more }));
const LOG = { scale: 'log' } as const;
const choice = (options: readonly string[]) => ({ options, step: 1 });

const FILTER = defs('Filter', [
  ['ftype', 'Filter', 0, 4, 0, '', choice(['Low-pass 24', 'Low-pass 12', 'High-pass', 'Band-pass', 'Notch'])],
  ['cutoff', 'Cutoff', 30, 20000, 20000, 'Hz', LOG], ['reso', 'Resonance', 0, 24, 0, 'dB'], ['fkey', 'Key tracking', 0, 100, 0, '%'], ['fvel', 'Velocity to cutoff', 0, 60, 12, 'st'],
  ['fenv', 'Envelope to cutoff', -60, 84, 0, 'st'], ['fattack', 'Filter attack', 0, 10, 0.002, 's'], ['fdecay', 'Filter decay', 0.01, 10, 0.4, 's', LOG], ['fsustain', 'Filter sustain', 0, 100, 0, '%'], ['frelease', 'Filter release', 0.005, 10, 0.3, 's', LOG],
]);
const AMP = defs('Envelope', [
  ['attack', 'Attack', 0, 10, 0.003, 's'], ['decay', 'Decay', 0.01, 20, 0.5, 's', LOG], ['sustain', 'Sustain', 0, 100, 100, '%'], ['release', 'Release', 0.005, 10, 0.2, 's', LOG],
]);
const MOTION = defs('Movement', [
  ['lfoShape', 'Wave', 0, 3, 0, '', choice(['Sine', 'Triangle', 'Square', 'Saw'])], ['lfoRate', 'Speed', 0.05, 20, 5, 'Hz', LOG], ['lfoDelay', 'Fade in', 0, 5, 0, 's'],
  ['lfoPitch', 'To pitch', 0, 12, 0, 'st', { step: 0.01 }], ['lfoFilter', 'To cutoff', 0, 48, 0, 'st'], ['lfoAmp', 'To level', 0, 100, 0, '%'], ['lfoPan', 'To pan', 0, 100, 0, '%'],
]);
const VOICE = defs('Voice', [
  ['drive', 'Drive', 0, 100, 0, '%'], ['tune', 'Tune', -36, 36, 0, 'st', { step: 0.01 }], ['glide', 'Glide', 0, 2, 0, 's'], ['voices', 'Voices', 1, 32, 16, '', { step: 1 }],
  ['velocity', 'Velocity', 0, 100, 75, '%'], ['spread', 'Keys left to right', 0, 100, 0, '%'], ['pan', 'Pan', -1, 1, 0, ''], ['gain', 'Level', -36, 24, 0, 'dB'],
]);

const ANALOG = defs('Oscillators', [
  ['osc1', 'Wave 1', 0, WAVES.length - 1, 2, '', choice(WAVES.map((w) => w.name))], ['osc2', 'Wave 2', 0, WAVES.length - 1, 2, '', choice(WAVES.map((w) => w.name))], ['mix', 'Mix 1 to 2', 0, 100, 0, '%'],
  ['semi2', 'Pitch 2', -24, 24, 0, 'st', { step: 1 }], ['fine2', 'Fine 2', -1, 1, 0, 'st', { step: 0.01 }],
  ['unison', 'Unison', 1, 7, 1, '', { step: 1 }], ['detune', 'Unison detune', 0, 1, 0.1, 'st', { step: 0.005 }], ['width', 'Unison width', 0, 100, 60, '%'],
  ['sub', 'Sub', 0, 100, 0, '%'], ['noise', 'Noise', 0, 100, 0, '%'], ['pitchEnv', 'Pitch sweep', -48, 48, 0, 'st'], ['pitchTime', 'Sweep time', 0.002, 4, 0.05, 's', LOG],
  ['morph', 'Envelope to mix', -100, 100, 0, '%'], ['lfoMix', 'Movement to mix', 0, 100, 0, '%'],
]);
const FM = [...defs('Operators', [
  ['algo', 'Routing', 0, FM_ALGORITHMS.length - 1, 0, '', choice(FM_ALGORITHMS)], ['bright', 'Brightness', 0, 200, 100, '%'], ['fmvel', 'Velocity to brightness', 0, 100, 60, '%'], ['detune', 'Detune 3 and 4', 0, 1, 0, 'st', { step: 0.005 }],
]), ...[1, 2, 3, 4].flatMap((n) => defs(`Operator ${n}`, [
  [`ratio${n}`, 'Ratio', 0.25, 20, 1, '', { step: 0.001 }], [`level${n}`, 'Level', 0, 100, n === 1 ? 100 : 0, '%'], [`decay${n}`, 'Decay', 0.01, 30, 4, 's', LOG], [`hold${n}`, 'Hold', 0, 100, 0, '%'],
]))];
const STRING = [...defs('String', [
  ['ring', 'Ring', 0.05, 20, 4, 's', LOG], ['tone', 'Brightness', 0, 100, 60, '%'], ['pluck', 'Pluck position', 2, 50, 18, '%'], ['pick', 'Pick hardness', 0, 100, 55, '%'], ['scrape', 'Pick noise', 0, 100, 15, '%'], ['stiff', 'Stiffness', 0, 100, 0, '%'],
]), ...defs('Instrument', [
  ['pickup', 'Pickup position', 0, 50, 0, '%'], ['course', 'Second string', 0, 0.5, 0, 'st', { step: 0.005 }], ['octave', 'Octave string', 0, 100, 0, '%'], ['body', 'Body', 0, BODIES.length - 1, 0, '', choice(BODIES.map((b) => b.name))], ['bodyMix', 'Body amount', 0, 100, 50, '%'],
])];
const MODAL = defs('Struck', [
  ['model', 'Material', 0, MODELS.length - 1, 0, '', choice(MODELS.map((m) => m.name))], ['ring', 'Ring', 10, 400, 100, '%', LOG], ['bright', 'Brightness', 0, 100, 50, '%'], ['mallet', 'Mallet hardness', 0, 100, 60, '%'], ['strike', 'Strike noise', 0, 100, 15, '%'], ['warble', 'Warble', 0, 0.5, 0, 'st', { step: 0.005 }],
]);

export const ENGINE_PARAMS: Record<Engine, readonly ParamDef[]> = {
  analog: [...ANALOG, ...FILTER, ...AMP, ...MOTION, ...VOICE],
  fm: [...FM, ...FILTER, ...AMP, ...MOTION, ...VOICE],
  string: [...STRING, ...FILTER, ...AMP, ...MOTION, ...VOICE],
  modal: [...MODAL, ...FILTER, ...AMP, ...MOTION, ...VOICE],
};

const defsOf = new WeakMap<Preset, ParamDef[]>();
/** The controls of a patch. Their defaults are the values of its preset, so a control that was not touched shows what is heard. */
export function synthParams(patch: SynthPatch): ParamDef[] {
  const preset = getPreset(patch.preset);
  let defs = defsOf.get(preset);
  if (!defs) defsOf.set(preset, (defs = ENGINE_PARAMS[preset.engine].map((d) => (d.id in preset.params ? { ...d, def: preset.params[d.id] } : d))));
  return defs;
}
