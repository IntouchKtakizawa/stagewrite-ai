// A plucked string: a delay line one period long that feeds back through a filter, after K. Karplus,
// A. Strong, D. Jaffe and J. Smith. Written out in one go for each key, so it costs almost nothing to
// play. No Web Audio in here.
import { Biquad } from '../../fx/dsp';
import { levelTo, noiseFrom } from '../drums';

export interface PluckParams { ring: number; tone: number; pluck: number; pick: number; scrape: number; stiff: number; pickup: number; course: number; octave: number; body: number; bodyMix: number }
/** What of a patch shapes the string itself. */
export const PLUCK_IDS = ['ring', 'tone', 'pluck', 'pick', 'scrape', 'stiff', 'pickup', 'course', 'octave', 'body', 'bodyMix'] as const;

/** Resonances of what the strings are fixed to, as [Hz, narrowness, strength]. Songs keep a body by its place: add at the end only. */
export const BODIES: readonly { name: string; peaks: readonly [number, number, number][] }[] = [
  { name: 'None', peaks: [] },
  { name: 'Classical guitar', peaks: [[98, 9, 0.9], [204, 11, 1], [390, 8, 0.6], [640, 6, 0.4]] },
  { name: 'Steel guitar', peaks: [[112, 8, 0.8], [220, 9, 0.7], [460, 5, 0.5], [2400, 1.6, 0.5], [4200, 1.8, 0.4]] },
  { name: 'Arched top', peaks: [[130, 7, 0.7], [280, 6, 0.9], [560, 5, 0.8], [1150, 3, 0.5]] },
  { name: 'Small box', peaks: [[290, 8, 0.9], [520, 7, 0.9], [980, 5, 0.7], [1900, 4, 0.4]] },
  { name: 'Skin head', peaks: [[330, 5, 1], [720, 4, 1.2], [1350, 4, 1], [2600, 3, 0.6]] },
  { name: 'Harp', peaks: [[150, 5, 0.6], [310, 5, 0.6], [610, 4, 0.4]] },
  { name: 'Upright bass', peaks: [[62, 7, 0.9], [105, 8, 1], [220, 5, 0.7], [490, 4, 0.4]] },
  { name: 'Gourd', peaks: [[180, 6, 0.6], [780, 5, 0.9], [1700, 4, 1], [3300, 4, 0.8]] },
];

const LONGEST = 8;
export const pluckSeconds = (midi: number, ring: number) => Math.min(LONGEST, ring * 2 ** ((60 - midi) / 30) + 0.05);

/** Delay of `a + z^-1` over `1 + a z^-1` at `w` radians per sample, in samples. */
const allpassDelay = (a: number, w: number) => -(Math.atan2(-Math.sin(w), a + Math.cos(w)) - Math.atan2(-a * Math.sin(w), 1 + a * Math.cos(w))) / w;

/** One string, added to `out`. */
function pluckString(out: Float32Array, rate: number, hz: number, seconds: number, p: PluckParams, seed: string, amp: number, delay: number) {
  const w = (2 * Math.PI * hz) / rate, period = rate / hz;
  // The loop loses its top with every round. Low strings make fewer rounds, so they need more of it to age alike.
  const s = Math.min(0.5, Math.max(0.002, 0.5 * ((100 - p.tone) / 100) ** 1.6 * Math.min(1, Math.sqrt(period / 180))));
  const reH = 1 - s + s * Math.cos(w), imH = -s * Math.sin(w), lag = Math.atan2(-imH, reH) / w, loss = Math.hypot(reH, imH);
  let links = 4, a = -0.7 * (p.stiff / 100);
  let rest = period - lag - (a ? links * allpassDelay(a, w) : 0);
  if (rest < 3) { links = 0; a = 0; rest = period - lag; }
  if (!a) links = 0;
  const whole = Math.max(1, Math.floor(rest - 0.3)), part = rest - whole;
  const c = Math.sin(((1 - part) * w) / 2) / Math.sin(((1 + part) * w) / 2);
  const g = Math.min(0.99997, 10 ** ((-3 * period) / (rate * seconds)) / loss);

  // The pluck: a push at one place and its reflection from the bridge, as sharp as the pick is hard.
  const line = new Float64Array(whole), noise = noiseFrom(seed), at = Math.max(1, Math.round((p.pluck / 100) * whole));
  const soft = Math.exp((-2 * Math.PI * Math.min(rate * 0.45, 500 * 2 ** (p.pick / 19))) / rate), rough = (p.scrape / 100) * 0.35;
  let l1 = 0, l2 = 0, mean = 0;
  for (let i = -whole; i < whole; i++) {
    const k = (i + whole) % whole, x = (k === 0 ? 1 : 0) - (k === at % whole ? 1 : 0) + noise() * rough;
    l1 = x + (l1 - x) * soft; l2 = l1 + (l2 - l1) * soft;
    if (i >= 0) { line[i] = l2; mean += l2; }
  }
  mean /= whole;
  for (let i = 0; i < whole; i++) line[i] -= mean;

  const n = Math.min(out.length, Math.ceil((seconds + delay) * rate)), from = Math.round(delay * rate);
  const xs = new Float64Array(4), ys = new Float64Array(4);
  let i = 0, xf = 0, yf = 0, hx = 0;
  for (let t = from; t < n; t++) {
    const x = line[i];
    out[t] += x * amp;
    let y = c * x + xf - c * yf; xf = x; yf = y;
    const h = (1 - s) * y + s * hx; hx = y; y = h;
    for (let k = 0; k < links; k++) { const z = a * y + xs[k] - a * ys[k]; xs[k] = y; ys[k] = z; y = z; }
    y *= g;
    line[i] = y > -1e-15 && y < 1e-15 ? 0 : y;
    if (++i === whole) i = 0;
  }
}

/** A plucked note at `midi`. The same values always give the same samples. */
export function renderPluck(midi: number, p: PluckParams, rate: number): Float32Array<ArrayBuffer> {
  const hz = 440 * 2 ** ((midi - 69) / 12), seconds = pluckSeconds(midi, p.ring), n = Math.ceil(seconds * rate);
  let x = new Float32Array(n);
  pluckString(x, rate, hz, seconds, p, `a${midi}`, 1, 0);
  if (p.course) pluckString(x, rate, hz * 2 ** (p.course / 12), seconds, { ...p, pluck: Math.min(50, p.pluck * 1.12) }, `b${midi}`, 0.85, 0.004);
  if (p.octave && hz * 2 < rate * 0.4) pluckString(x, rate, hz * 2 ** (1 + (p.course || 0.03) / 24), seconds * 0.7, { ...p, tone: Math.min(100, p.tone + 8) }, `c${midi}`, p.octave / 100, 0.007);
  if (p.pickup) {
    // A pickup hears the string at one place, where some of its waves stand still.
    const d = ((p.pickup / 100) * rate) / hz, k = Math.floor(d), f = d - k, y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = x[i] - (i > k ? x[i - k] * (1 - f) + x[i - k - 1] * f : 0) * 0.92;
    x = y;
  }
  const { peaks } = BODIES[Math.min(BODIES.length - 1, Math.max(0, Math.round(p.body)))];
  if (peaks.length && p.bodyMix) {
    const m = p.bodyMix / 100, filters = peaks.map(([f, q, g]) => { const b = new Biquad(rate); b.set('bandpass', f, q); return { b, g: g * m * 2.2 }; }), dry = 1 - m * 0.45;
    for (let i = 0; i < n; i++) { const v = x[i]; let y = v * dry; for (const f of filters) y += f.b.left(v) * f.g; x[i] = y; }
  }
  finish(x, rate, p.ring * 2 ** ((60 - midi) / 30) > LONGEST ? 1.5 : 0.08);
  return x;
}

/** Take out what is too low to hear, fade the end and bring all keys to one loudness. */
export function finish(x: Float32Array, rate: number, fade: number) {
  const hp = new Biquad(rate);
  hp.set('highpass', 24);
  for (let i = 0; i < x.length; i++) x[i] = hp.left(x[i]);
  const tail = Math.min(x.length, Math.round(fade * rate));
  for (let i = 0; i < tail; i++) x[x.length - 1 - i] *= i / tail;
  levelTo(x, rate, -14, 0.12, 1.4);
}
