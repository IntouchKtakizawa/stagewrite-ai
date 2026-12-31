// Effects that move: chorus, flanger, phaser, tremolo and vibrato. Every sweep starts from the same
// place when the effect is made, so an export is the same each time.
import { DelayLine, flush, Phase, sine, Smooth } from '../dsp';
import type { KernelEffect } from '../types';

const mixParam = (def: number) => ({ id: 'mix', name: 'Mix', min: 0, max: 100, def, unit: '%' as const });

const VOICES = 4;
export const chorusFx: KernelEffect = {
  id: 'chorus', name: 'Chorus', category: 'Modulation', about: 'Several copies drifting in time and pitch, for width and body.',
  params: [
    { id: 'rate', name: 'Rate', min: 0.05, max: 8, def: 0.6, unit: 'Hz', scale: 'log' },
    { id: 'depth', name: 'Depth', min: 0, max: 8, def: 2.2, unit: 'ms' },
    { id: 'delay', name: 'Delay', min: 2, max: 35, def: 12, unit: 'ms' },
    { id: 'voices', name: 'Voices', min: 1, max: VOICES, def: 2, unit: '', step: 1 },
    { id: 'width', name: 'Width', min: 0, max: 100, def: 100, unit: '%' },
    mixParam(45),
  ],
  presets: [
    { name: 'Eighties clean guitar', params: { rate: 0.9, depth: 2.6, delay: 8, voices: 2, mix: 50 } },
    { name: 'Wide keys', params: { rate: 0.35, depth: 3.5, delay: 16, voices: 4, mix: 50 } },
    { name: 'Subtle thickener', params: { rate: 0.4, depth: 1.2, delay: 14, voices: 3, mix: 28 } },
    { name: 'Seasick', params: { rate: 3.2, depth: 3, delay: 10, voices: 1, mix: 60 } },
  ],
  tail: () => 0.05,
  create(sr) {
    const l = new DelayLine(0.05 * sr), r = new DelayLine(0.05 * sr), lfo = new Phase(sr), depth = new Smooth(sr, 0.03), delay = new Smooth(sr, 0.08), width = new Smooth(sr), wet = new Smooth(sr);
    const on = Array.from({ length: VOICES }, () => new Smooth(sr, 0.03));
    return {
      process(inL, inR, outL, outR, n, p) {
        const count = Math.round(p.voices);
        for (let i = 0; i < n; i++) {
          l.write(inL[i]); r.write(inR[i]);
          const ph = lfo.next(p.rate), d = (depth.next(p.depth) / 1000) * sr, base = (delay.next(p.delay) / 1000) * sr, w = width.next(p.width / 100), m = wet.next(p.mix / 100);
          let a = 0, b = 0, power = 0;
          for (let v = 0; v < VOICES; v++) {
            const g = on[v].next(v < count ? 1 : 0);
            if (g === 0) continue;
            power += g * g;
            // Voices sit at different places in the sweep and a little apart in time; the right side is a quarter further on.
            const at = ph + v / VOICES, mid = base * (1 + v * 0.17) + d;
            a += l.curve(Math.max(1, mid + d * sine(at))) * g; b += r.curve(Math.max(1, mid + d * sine(at + 0.25 * w))) * g;
          }
          const level = power > 0 ? 1 / Math.sqrt(power) : 0;
          outL[i] = inL[i] * (1 - m) + a * level * m; outR[i] = inR[i] * (1 - m) + b * level * m;
        }
      },
    };
  },
};

export const flangerFx: KernelEffect = {
  id: 'flanger', name: 'Flanger', category: 'Modulation', about: 'A very short moving echo that cuts a comb of notches through the sound, like a jet passing.',
  params: [
    { id: 'rate', name: 'Rate', min: 0.02, max: 8, def: 0.25, unit: 'Hz', scale: 'log' },
    { id: 'delay', name: 'Shortest delay', min: 0.1, max: 10, def: 0.6, unit: 'ms', scale: 'log' },
    { id: 'depth', name: 'Depth', min: 0, max: 10, def: 3, unit: 'ms' },
    { id: 'feedback', name: 'Feedback', min: -95, max: 95, def: 45, unit: '%' },
    { id: 'width', name: 'Width', min: 0, max: 100, def: 50, unit: '%' },
    mixParam(50),
  ],
  presets: [
    { name: 'Jet', params: { rate: 0.12, delay: 0.3, depth: 5, feedback: 72 } },
    { name: 'Hollow', params: { rate: 0.3, feedback: -65 } },
    { name: 'Fast shimmer', params: { rate: 2.4, delay: 1, depth: 1, feedback: 20, mix: 40 } },
  ],
  tail: (p) => 0.02 + ((p.delay + p.depth) / 1000) * (Math.log(0.001) / Math.log(Math.max(0.01, Math.abs(p.feedback) / 100))),
  create(sr) {
    const l = new DelayLine(0.022 * sr), r = new DelayLine(0.022 * sr), lfo = new Phase(sr), depth = new Smooth(sr, 0.03), delay = new Smooth(sr, 0.05), fb = new Smooth(sr), width = new Smooth(sr), wet = new Smooth(sr);
    return {
      process(inL, inR, outL, outR, n, p) {
        for (let i = 0; i < n; i++) {
          const ph = lfo.next(p.rate), d = (depth.next(p.depth) / 2000) * sr, base = (delay.next(p.delay) / 1000) * sr - 1 + d, f = fb.next(p.feedback / 100), m = wet.next(p.mix / 100);
          const a = l.curve(Math.max(1, base - d * Math.cos(2 * Math.PI * ph))), b = r.curve(Math.max(1, base - d * Math.cos(2 * Math.PI * (ph + 0.5 * width.next(p.width / 100)))));
          l.write(inL[i] + a * f); r.write(inR[i] + b * f);
          outL[i] = inL[i] * (1 - m) + a * m; outR[i] = inR[i] * (1 - m) + b * m;
        }
      },
    };
  },
};

const STAGES = 12;
export const phaserFx: KernelEffect = {
  id: 'phaser', name: 'Phaser', category: 'Modulation', about: 'Soft notches that sweep up and down.',
  params: [
    { id: 'rate', name: 'Rate', min: 0.02, max: 10, def: 0.4, unit: 'Hz', scale: 'log' },
    { id: 'centre', name: 'Centre', min: 100, max: 5000, def: 800, unit: 'Hz', scale: 'log' },
    { id: 'depth', name: 'Depth', min: 0, max: 36, def: 20, unit: 'st' },
    { id: 'stages', name: 'Notches', min: 0, max: 3, def: 1, unit: '', options: ['1', '2', '3', '6'] },
    { id: 'feedback', name: 'Feedback', min: 0, max: 90, def: 30, unit: '%' },
    { id: 'width', name: 'Width', min: 0, max: 100, def: 40, unit: '%' },
    mixParam(50),
  ],
  presets: [
    { name: 'Classic four-stage', params: { rate: 0.5, stages: 1, feedback: 20, width: 0 } },
    { name: 'Deep electric piano', params: { rate: 0.25, stages: 2, depth: 26, feedback: 45 } },
    { name: 'Rich pad', params: { rate: 0.08, stages: 3, depth: 28, feedback: 55, width: 80 } },
    { name: 'Quick swirl', params: { rate: 3.5, stages: 1, depth: 14, feedback: 10 } },
  ],
  tail: (p) => 0.1 + p.feedback / 300,
  create(sr) {
    const s = new Float64Array(STAGES * 2), last = new Float64Array(2), a = new Float64Array(2), move = new Float64Array(2), lfo = new Phase(sr), fb = new Smooth(sr), wet = new Smooth(sr), centre = new Smooth(sr / 16, 0.03), depth = new Smooth(sr / 16, 0.03);
    const count = [2, 4, 6, 12], top = sr * 0.45;
    let stages = -1, blend = 1, fresh = true;
    return {
      process(inL, inR, outL, outR, n, p) {
        const want = count[Math.round(p.stages)];
        if (stages < 0) stages = want;
        for (let i0 = 0; i0 < n; i0 += 16) {
          const to = Math.min(n, i0 + 16), ph = lfo.next(p.rate, to - i0), c = centre.next(Math.log2(p.centre)), d = depth.next(p.depth) / 12;
          for (let ch = 0; ch < 2; ch++) {
            const t = Math.tan((Math.PI * Math.min(top, 2 ** (c + d * sine(ph + (ch * p.width) / 200)))) / sr), goal = (t - 1) / (t + 1);
            if (fresh) a[ch] = goal;
            move[ch] = (goal - a[ch]) / (to - i0);
          }
          fresh = false;
          for (let i = i0; i < to; i++) {
            const f = fb.next(p.feedback / 100);
            // Another number of stages is another sound; go there through the dry signal.
            blend = stages === want ? Math.min(1, blend + 0.004) : Math.max(0, blend - 0.004);
            if (stages !== want && blend === 0) { stages = want; s.fill(0); last.fill(0); }
            const m = wet.next(p.mix / 100) * blend;
            for (let ch = 0; ch < 2; ch++) {
              a[ch] += move[ch];
              const dry = ch ? inR[i] : inL[i], g = a[ch];
              let x = dry + last[ch] * f;
              for (let k = ch * STAGES, end = k + stages; k < end; k++) { const y = g * x + s[k]; s[k] = flush(x - g * y); x = y; }
              last[ch] = x;
              const y = dry * (1 - m) + x * m;
              if (ch) outR[i] = y; else outL[i] = y;
            }
          }
        }
      },
    };
  },
};

export const tremoloFx: KernelEffect = {
  id: 'tremolo', name: 'Tremolo and auto-pan', category: 'Modulation', about: 'The level goes up and down. With both sides apart, the sound moves between left and right.',
  params: [
    { id: 'rate', name: 'Rate', min: 0.05, max: 20, def: 5, unit: 'Hz', scale: 'log' },
    { id: 'depth', name: 'Depth', min: 0, max: 100, def: 55, unit: '%' },
    { id: 'shape', name: 'Shape', min: 0, max: 100, def: 0, unit: '%' },
    { id: 'pan', name: 'Sides apart', min: 0, max: 100, def: 0, unit: '%' },
  ],
  presets: [
    { name: 'Old amp', params: { rate: 5.5, depth: 50 } },
    { name: 'Eighths at 120', params: { rate: 4, depth: 85, shape: 70 } },
    { name: 'Auto-pan', params: { rate: 0.4, depth: 80, pan: 100 } },
    { name: 'Chopper', params: { rate: 8, depth: 100, shape: 100 } },
  ],
  create(sr) {
    const lfo = new Phase(sr), depth = new Smooth(sr), shape = new Smooth(sr), apart = new Smooth(sr);
    return {
      process(inL, inR, outL, outR, n, p) {
        for (let i = 0; i < n; i++) {
          // Squeezing the sine towards a square keeps its corners round, so even the hardest chop does not click.
          const ph = lfo.next(p.rate), k = 1 + (shape.next(p.shape / 100) ** 2) * 11, top = k / Math.sqrt(1 + k * k), d = depth.next(p.depth / 100), a = apart.next(p.pan / 200);
          const x = k * Math.cos(2 * Math.PI * ph), y = k * Math.cos(2 * Math.PI * (ph + a));
          outL[i] = inL[i] * (1 - d * (0.5 - (0.5 * x) / Math.sqrt(1 + x * x) / top)); outR[i] = inR[i] * (1 - d * (0.5 - (0.5 * y) / Math.sqrt(1 + y * y) / top));
        }
      },
    };
  },
};

/** The pitch bends around this delay, which is the same whatever the settings, so the rest of the song can wait for it. */
const VIBRATO_CENTRE = 0.0105;
export const vibratoFx: KernelEffect = {
  id: 'vibrato', name: 'Vibrato', category: 'Modulation', about: 'The pitch goes up and down.',
  params: [
    { id: 'rate', name: 'Rate', min: 1, max: 12, def: 5.2, unit: 'Hz', scale: 'log' },
    { id: 'depth', name: 'Depth', min: 0, max: 1, def: 0.25, unit: 'st' },
    { id: 'width', name: 'Sides apart', min: 0, max: 100, def: 0, unit: '%' },
  ],
  presets: [
    { name: 'Singer', params: { rate: 5.4, depth: 0.35 } },
    { name: 'Strings', params: { rate: 6, depth: 0.15, width: 30 } },
    { name: 'Warped', params: { rate: 1.2, depth: 0.5, width: 20 } },
  ],
  latency: (sr) => Math.round(VIBRATO_CENTRE * sr),
  create(sr) {
    const late = Math.round(VIBRATO_CENTRE * sr), l = new DelayLine(late * 2 + 4), r = new DelayLine(late * 2 + 4), lfo = new Phase(sr), swing = new Smooth(sr, 0.05), apart = new Smooth(sr);
    return {
      process(inL, inR, outL, outR, n, p) {
        // How far the delay must swing for the pitch to bend this much at this speed.
        const far = ((2 ** (p.depth / 12) - 1) / (2 * Math.PI * p.rate)) * sr;
        for (let i = 0; i < n; i++) {
          l.write(inL[i]); r.write(inR[i]);
          const ph = lfo.next(p.rate), d = swing.next(far);
          outL[i] = l.curve(late + d * sine(ph)); outR[i] = r.curve(late + d * sine(ph + apart.next(p.width / 200)));
        }
      },
    };
  },
};
