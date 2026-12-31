// Things that are struck: bars, bells, bowls, skins and the strings of keyboard instruments. Each is a
// set of tones that die away at their own speed. Written out once for each key. No Web Audio in here.
import { Biquad } from '../../fx/dsp';
import { noiseFrom } from '../drums';
import { finish } from './pluck';

export interface ModalParams { model: number; ring: number; bright: number; mallet: number; strike: number; warble: number }
export const MODAL_IDS = ['model', 'ring', 'bright', 'mallet', 'strike', 'warble'] as const;

/** A tone of the material: pitch as a multiple of the note, strength, and how long it rings against the first. */
type Mode = readonly [ratio: number, amp: number, ring: number];
interface Model {
  name: string;
  /** Seconds for middle C to fall by 60 dB. */
  seconds: number;
  /** Octaves that halve it. */
  octaves: number;
  modes: readonly Mode[] | ((hz: number, midi: number) => Mode[]);
  /** Two or three tones for each mode this far apart, in semitones, as strings of a piano are. */
  apart?: number;
  /** Colour of the strike noise, in Hz. */
  noise: number;
}

/** Partials of a stiff string struck or plucked at `at` of its length. `slope` is how fast they get weaker. */
const strings = (o: { stiff: number; at: number; slope: number; fade: number; top?: number }) => (hz: number, midi: number): Mode[] => {
  const b = o.stiff * 2 ** ((midi - 60) / 11), out: Mode[] = [];
  const first = Math.sqrt(1 + b);
  for (let k = 1; k <= 48; k++) {
    // Measured from the first partial, so that stiffness does not put the note out of tune.
    const ratio = (k * Math.sqrt(1 + b * k * k)) / first;
    if (ratio * hz > (o.top ?? 14000)) break;
    out.push([ratio, (Math.abs(Math.sin(Math.PI * k * o.at)) + 0.04) / k ** o.slope, 1 / (1 + o.fade * (k - 1) * Math.sqrt(hz / 262))]);
  }
  return out;
};

/** Songs keep a material by its place in this list: add new ones at the end only. */
export const MODELS: readonly Model[] = [
  { name: 'Marimba', seconds: 1.5, octaves: 1.4, noise: 900, modes: [[1, 1, 1], [3.93, 0.28, 0.32], [9.24, 0.1, 0.12]] },
  { name: 'Vibraphone', seconds: 6, octaves: 2.4, noise: 1600, modes: [[1, 1, 1], [3.99, 0.26, 0.45], [10.1, 0.12, 0.12]] },
  { name: 'Xylophone', seconds: 0.75, octaves: 1.6, noise: 2600, modes: [[1, 1, 1], [3.01, 0.55, 0.5], [6.15, 0.3, 0.3], [10.4, 0.14, 0.16]] },
  { name: 'Glockenspiel', seconds: 5, octaves: 2, noise: 5200, modes: [[1, 1, 1], [2.71, 0.4, 0.6], [5.15, 0.32, 0.35], [8.43, 0.16, 0.2]] },
  { name: 'Tubular bell', seconds: 7, octaves: 3, noise: 2400, modes: [[1, 0.55, 1], [2.0, 1, 0.9], [2.99, 0.75, 0.75], [4.17, 0.5, 0.55], [5.43, 0.38, 0.4], [6.79, 0.25, 0.3], [8.21, 0.16, 0.2]] },
  { name: 'Church bell', seconds: 9, octaves: 3, noise: 1900, modes: [[0.5, 0.45, 1.4], [1, 1, 1], [1.19, 0.7, 0.8], [1.5, 0.3, 0.6], [2, 0.8, 0.6], [2.52, 0.3, 0.35], [2.67, 0.25, 0.3], [3.01, 0.35, 0.3], [4.17, 0.25, 0.2], [5.43, 0.16, 0.14]] },
  { name: 'Thumb piano', seconds: 1.3, octaves: 1.8, noise: 3000, modes: [[1, 1, 1], [2.02, 0.08, 0.7], [6.27, 0.2, 0.2], [11.9, 0.1, 0.1]] },
  { name: 'Steel pan', seconds: 1.3, octaves: 2, noise: 1400, modes: [[1, 1, 1], [2.003, 0.75, 0.85], [3.01, 0.32, 0.6], [4.02, 0.28, 0.45], [5.05, 0.12, 0.3], [6.1, 0.1, 0.25]] },
  { name: 'Glass', seconds: 3.4, octaves: 2, noise: 6000, modes: [[1, 1, 1], [2.32, 0.42, 0.7], [4.25, 0.22, 0.45], [6.63, 0.12, 0.3], [9.38, 0.07, 0.2]] },
  { name: 'Singing bowl', seconds: 11, octaves: 3, noise: 700, apart: 0.06, modes: [[1, 1, 1], [2.71, 0.6, 0.6], [5.02, 0.32, 0.34], [7.9, 0.14, 0.18]] },
  { name: 'Kettledrum', seconds: 1.7, octaves: 2, noise: 420, modes: [[1, 1, 1], [1.504, 0.7, 0.75], [1.98, 0.45, 0.6], [2.44, 0.3, 0.45], [2.9, 0.2, 0.35], [0.62, 0.3, 0.12]] },
  { name: 'Music box', seconds: 2.6, octaves: 2, noise: 4200, modes: [[1, 1, 1], [2.0, 0.12, 0.7], [5.95, 0.34, 0.45], [6.27, 0.2, 0.35], [15.2, 0.1, 0.12]] },
  { name: 'Toy piano', seconds: 1.5, octaves: 2, noise: 2000, modes: [[1, 1, 1], [2.76, 0.5, 0.6], [5.4, 0.45, 0.4], [8.93, 0.2, 0.25], [1.98, 0.14, 0.5]] },
  { name: 'Bronze plate', seconds: 4.5, octaves: 2.5, noise: 2600, apart: 0.09, modes: [[1, 1, 1], [2.36, 0.4, 0.5], [2.76, 0.3, 0.6], [4.6, 0.25, 0.35], [5.4, 0.2, 0.3]] },
  { name: 'Upright strings', seconds: 9, octaves: 2, noise: 500, apart: 0.012, modes: strings({ stiff: 0.0005, at: 0.125, slope: 1.15, fade: 0.17, top: 9000 }) },
  { name: 'Grand strings', seconds: 14, octaves: 2, noise: 420, apart: 0.007, modes: strings({ stiff: 0.0003, at: 0.12, slope: 0.85, fade: 0.12 }) },
  { name: 'Harpsichord strings', seconds: 6, octaves: 2.4, noise: 4800, modes: strings({ stiff: 0.00006, at: 0.14, slope: 0.35, fade: 0.05 }) },
  { name: 'Tangent strings', seconds: 3.2, octaves: 2.4, noise: 2200, modes: strings({ stiff: 0.0001, at: 0.22, slope: 0.55, fade: 0.11, top: 9000 }) },
  { name: 'Dulcimer', seconds: 5, octaves: 2, noise: 2400, apart: 0.05, modes: strings({ stiff: 0.0004, at: 0.31, slope: 0.7, fade: 0.14, top: 12000 }) },
  { name: 'Tines', seconds: 5, octaves: 2, noise: 1500, modes: [[1, 1, 1], [2, 0.16, 0.5], [3, 0.05, 0.4], [6.27, 0.2, 0.09], [17.55, 0.08, 0.03]] },
  { name: 'Hollow log', seconds: 0.5, octaves: 2, noise: 700, modes: [[1, 1, 1], [1.52, 0.3, 0.6], [2.58, 0.4, 0.4], [4.1, 0.16, 0.25]] },
  { name: 'Large gong', seconds: 12, octaves: 4, noise: 900, apart: 0.12, modes: [[1, 1, 1], [1.47, 0.6, 0.9], [2.09, 0.7, 0.75], [2.56, 0.5, 0.65], [3.13, 0.5, 0.5], [3.78, 0.4, 0.42], [4.51, 0.35, 0.34], [5.6, 0.3, 0.25], [6.9, 0.25, 0.2]] },
];

const LONGEST = 7;
export function renderModal(midi: number, p: ModalParams, rate: number): Float32Array<ArrayBuffer> {
  const m = MODELS[Math.min(MODELS.length - 1, Math.max(0, Math.round(p.model)))], hz = 440 * 2 ** ((midi - 69) / 12);
  const seconds = Math.min(40, m.seconds * (p.ring / 100) * 2 ** ((60 - midi) / 12 / m.octaves));
  const x = new Float32Array(Math.ceil(Math.min(LONGEST, seconds * 1.4 + 0.08) * rate));
  const modes = typeof m.modes === 'function' ? m.modes(hz, midi) : m.modes;
  const tilt = ((p.bright - 50) / 50) * 1.1, soft = 350 * 2 ** (p.mallet / 17), apart = Math.max(m.apart ?? 0, p.warble);
  const random = noiseFrom(`${midi}`);
  for (const [ratio, strength, ring] of modes) {
    const f = hz * ratio;
    if (f > rate * 0.45) continue;
    // A soft mallet stays on the bar for longer than a high tone takes to swing, and so damps it.
    const amp = strength * Math.max(1, ratio) ** tilt * (0.02 + 0.98 / (1 + (f / Math.max(soft, hz * 1.2)) ** 2)), long = seconds * ring;
    for (const [side, share] of apart ? ([[-0.5, 0.56], [0.5, 0.44]] as const) : ([[0, 1]] as const)) {
      const w = (2 * Math.PI * f * 2 ** ((side * apart) / 12)) / rate, k = Math.exp(-6.9078 / (long * (side > 0 ? 1.25 : 1) * rate));
      // A swinging tone by two multiplications a sample.
      const a = 2 * k * Math.cos(w), b = -k * k, start = random() * 0.2;
      let y1 = Math.sin(start), y2 = Math.sin(start - w) / k;
      const g = amp * share, n = Math.min(x.length, Math.ceil(long * Math.max(0, (84 + 20 * Math.log10(g)) / 60) * rate));
      for (let i = 0; i < n; i++) { x[i] += y1 * g; const y = a * y1 + b * y2; y2 = y1; y1 = y; }
    }
  }
  if (p.strike) {
    const f = new Biquad(rate), k = Math.exp(-1 / (0.006 * rate)), n = Math.min(x.length, Math.round(0.05 * rate));
    f.set('bandpass', Math.min(rate * 0.4, m.noise * 2 ** ((p.mallet - 50) / 40)), 0.8);
    let env = (p.strike / 100) * 1.6;
    for (let i = 0; i < n; i++) { x[i] += f.left(random()) * env; env *= k; }
  }
  finish(x, rate, seconds * 1.4 > LONGEST ? 2 : 0.08);
  return x;
}
