// Dynamics beyond the compressor: gate, expander, transient shaper, de-esser and multiband compressor.
// Both sides are always moved together, so the stereo image stays put. Times are those in which
// about 63% of a change is covered.
import { Biquad, CHUNK, Crossover, dbToGain, flush, gainToDb, glide, Knob, Smooth } from '../dsp';
import type { KernelEffect, ParamDef } from '../types';

/** Level of the louder side, held between the peaks of a wave so that low notes do not flutter. */
class Detector {
  value = 0;
  private fall: number;
  constructor(sampleRate: number, seconds = 0.015) { this.fall = glide(seconds, sampleRate); }
  next(l: number, r: number): number { const x = Math.max(Math.abs(l), Math.abs(r)); this.value = x > this.value ? x : flush(this.value - (this.value - x) * this.fall); return this.value; }
}
/** Decibels of reduction for a level that is `over` the threshold, bent softly across the knee. */
const curve = (over: number, slope: number, knee: number) => (over <= -knee / 2 ? 0 : over >= knee / 2 ? over * slope : (slope * (over + knee / 2) ** 2) / (2 * knee));

export const gateFx: KernelEffect = {
  id: 'gate', name: 'Gate', category: 'Dynamics', about: 'Closes when the sound is quieter than the threshold, to keep hum and spill out of the pauses.',
  params: [
    { id: 'threshold', name: 'Threshold', min: -80, max: 0, def: -45, unit: 'dB' },
    { id: 'hysteresis', name: 'Stay open', min: 0, max: 20, def: 4, unit: 'dB' },
    { id: 'range', name: 'Range', min: 0, max: 80, def: 60, unit: 'dB' },
    { id: 'attack', name: 'Attack', min: 0.05, max: 100, def: 0.5, unit: 'ms', scale: 'log' },
    { id: 'hold', name: 'Hold', min: 0, max: 1000, def: 40, unit: 'ms' },
    { id: 'release', name: 'Release', min: 5, max: 2000, def: 100, unit: 'ms', scale: 'log' },
    { id: 'lowcut', name: 'Ignore below', min: 20, max: 2000, def: 20, unit: 'Hz', scale: 'log' },
    { id: 'highcut', name: 'Ignore above', min: 500, max: 20000, def: 20000, unit: 'Hz', scale: 'log' },
  ],
  presets: [
    { name: 'Clean up a vocal', params: { threshold: -48, range: 18, attack: 2, hold: 120, release: 250 } },
    { name: 'Tight drums', params: { threshold: -28, range: 60, attack: 0.1, hold: 30, release: 60 } },
    { name: 'Kick only', params: { threshold: -26, attack: 0.2, hold: 50, release: 80, highcut: 500 } },
    { name: 'Guitar hum', params: { threshold: -55, range: 50, attack: 1, hold: 60, release: 180, lowcut: 90 } },
  ],
  meter: { name: 'Gain reduction', unit: 'dB', min: 0, max: 80 },
  sidechain: true,
  create(sr) {
    const det = new Detector(sr), lo = new Biquad(sr), hi = new Biquad(sr);
    let open = false, left = 0, g = NaN;
    return {
      process(inL, inR, outL, outR, n, p, keyL = inL, keyR = inR) {
        lo.set('highpass', p.lowcut); hi.set('lowpass', Math.min(p.highcut, sr * 0.45));
        const on = dbToGain(p.threshold), off = dbToGain(p.threshold - p.hysteresis), floor = dbToGain(-p.range), at = glide(p.attack / 1000, sr), rel = glide(p.release / 1000, sr), hold = (p.hold / 1000) * sr;
        const low = p.lowcut > 20, high = p.highcut < 20000;
        if (Number.isNaN(g)) g = floor;
        for (let i = 0; i < n; i++) {
          let l = keyL[i], r = keyR[i];
          if (low) { l = lo.left(l); r = lo.right(r); }
          if (high) { l = hi.left(l); r = hi.right(r); }
          const x = det.next(l, r);
          if (x >= on) { open = true; left = hold; } else if (x >= off && open) left = hold; else if (left > 0) left--; else open = false;
          g += ((open ? 1 : floor) - g) * (open ? at : rel);
          outL[i] = inL[i] * g; outR[i] = inR[i] * g;
        }
      },
      meter: () => -gainToDb(g),
    };
  },
};

export const expanderFx: KernelEffect = {
  id: 'expander', name: 'Expander', category: 'Dynamics', about: 'Makes quiet parts quieter. Gentler than a gate.',
  params: [
    { id: 'threshold', name: 'Threshold', min: -80, max: 0, def: -40, unit: 'dB' },
    { id: 'ratio', name: 'Ratio', min: 1, max: 10, def: 2, unit: ':1', scale: 'log' },
    { id: 'range', name: 'Range', min: 0, max: 60, def: 24, unit: 'dB' },
    { id: 'knee', name: 'Knee', min: 0, max: 24, def: 6, unit: 'dB' },
    { id: 'attack', name: 'Attack', min: 0.1, max: 200, def: 3, unit: 'ms', scale: 'log' },
    { id: 'release', name: 'Release', min: 5, max: 2000, def: 150, unit: 'ms', scale: 'log' },
  ],
  presets: [
    { name: 'Quieter room', params: { threshold: -42, ratio: 1.8, range: 12, release: 300 } },
    { name: 'More life in a loop', params: { threshold: -18, ratio: 1.6, range: 12, attack: 1, release: 80 } },
    { name: 'Breaths', params: { threshold: -36, ratio: 3, range: 14, attack: 2, release: 120 } },
  ],
  meter: { name: 'Gain reduction', unit: 'dB', min: 0, max: 60 },
  sidechain: true,
  create(sr) {
    const det = new Detector(sr);
    let gr = NaN;
    return {
      process(inL, inR, outL, outR, n, p, keyL = inL, keyR = inR) {
        const slope = p.ratio - 1, at = glide(p.attack / 1000, sr), rel = glide(p.release / 1000, sr);
        for (let i = 0; i < n; i++) {
          const want = Math.min(p.range, curve(p.threshold - gainToDb(det.next(keyL[i], keyR[i])), slope, p.knee));
          // Opening up is the attack: that is when the sound arrives.
          if (Number.isNaN(gr)) gr = want; else gr = flush(gr + (want - gr) * (want < gr ? at : rel));
          const g = dbToGain(-gr);
          outL[i] = inL[i] * g; outR[i] = inR[i] * g;
        }
      },
      meter: () => gr,
    };
  },
};

/** Below this there is only noise, and shaping it would bring it up. */
const QUIET = 3e-4;
export const transientFx: KernelEffect = {
  id: 'transient', name: 'Transient shaper', category: 'Dynamics', about: 'Sharpens or softens the start of every hit, and lengthens or shortens what follows, however loud it is.',
  params: [
    { id: 'attack', name: 'Attack', min: -100, max: 100, def: 0, unit: '%' },
    { id: 'sustain', name: 'Sustain', min: -100, max: 100, def: 0, unit: '%' },
    { id: 'gain', name: 'Output', min: -24, max: 24, def: 0, unit: 'dB' },
  ],
  presets: [
    { name: 'Snappier drums', params: { attack: 55, sustain: -20 } },
    { name: 'Dry room', params: { sustain: -65 } },
    { name: 'Bigger room', params: { attack: -10, sustain: 55 } },
    { name: 'Softer pick', params: { attack: -55 } },
  ],
  meter: { name: 'Gain', unit: 'dB', min: -18, max: 18 },
  create(sr) {
    // Envelopes that differ in one thing only. Where they part, a hit begins or dies away.
    const fastUp = glide(0.0005, sr), slowUp = glide(0.02, sr), down = glide(0.06, sr), longDown = glide(0.6, sr), soft = glide(0.001, sr), quickly = glide(0.0001, sr), hold = new Detector(sr, 0.01), out = new Smooth(sr);
    let quick = 0, slow = 0, long = 0, db = 0;
    return {
      process(inL, inR, outL, outR, n, p) {
        for (let i = 0; i < n; i++) {
          const x = hold.next(inL[i], inR[i]);
          quick = flush(quick + (x - quick) * (x > quick ? fastUp : down)); slow = flush(slow + (x - slow) * (x > slow ? slowUp : down)); long = flush(long + (x - long) * (x > long ? fastUp : longDown));
          // The ripple of the wave itself keeps them about a decibel apart, which means nothing.
          const start = Math.max(0, gainToDb((quick + QUIET) / (slow + QUIET)) - 1), rest = Math.max(0, gainToDb((long + QUIET) / (Math.max(quick, x) + QUIET)) - 1);
          const want = Math.max(-18, Math.min(18, (p.attack / 100) * Math.min(18, start * 1.2) + (p.sustain / 100) * Math.min(18, rest)));
          // Down at once: what lengthened the last hit must be gone before the next one.
          db = flush(db + (want - db) * (want < db ? quickly : soft));
          const g = dbToGain(db) * out.next(dbToGain(p.gain));
          outL[i] = inL[i] * g; outR[i] = inR[i] * g;
        }
      },
      meter: () => db,
    };
  },
};

export const deesserFx: KernelEffect = {
  id: 'deesser', name: 'De-esser', category: 'Dynamics', about: 'Turns down sharp s and t sounds in a voice, and only while they last.',
  params: [
    { id: 'freq', name: 'Frequency', min: 2000, max: 12000, def: 5500, unit: 'Hz', scale: 'log' },
    { id: 'threshold', name: 'Threshold', min: -60, max: 0, def: -30, unit: 'dB' },
    { id: 'ratio', name: 'Ratio', min: 1, max: 20, def: 5, unit: ':1', scale: 'log' },
    { id: 'range', name: 'Most reduction', min: 0, max: 24, def: 10, unit: 'dB' },
    { id: 'mode', name: 'Turn down', min: 0, max: 1, def: 0, unit: '', options: ['Only the highs', 'The whole sound'] },
    { id: 'listen', name: 'Listen', min: 0, max: 1, def: 0, unit: '', options: ['Result', 'What is detected'] },
  ],
  presets: [
    { name: 'Low voice', params: { freq: 4500 } },
    { name: 'High voice', params: { freq: 6500 } },
    { name: 'Gentle', params: { ratio: 2.5, range: 5 } },
    { name: 'Harsh cymbals', params: { freq: 7000, threshold: -34, ratio: 3, range: 8 } },
  ],
  meter: { name: 'Gain reduction', unit: 'dB', min: 0, max: 24 },
  create(sr) {
    const cross = new Crossover(sr), det = new Detector(sr, 0.004), at = glide(0.0008, sr), rel = glide(0.05, sr), whole = new Smooth(sr), listen = new Smooth(sr), freq = new Knob(sr, true);
    let gr = 0;
    return {
      process(inL, inR, outL, outR, n, p) {
        const slope = 1 - 1 / p.ratio;
        for (let i = 0; i < n; i++) {
          if (i % CHUNK === 0) cross.set(freq.next(p.freq));
          cross.split(inL[i], inR[i]);
          const want = Math.min(p.range, curve(gainToDb(det.next(cross.highL, cross.highR)) - p.threshold, slope, 4));
          gr = flush(gr + (want - gr) * (want > gr ? at : rel));
          const g = dbToGain(-gr), low = (1 + (g - 1) * whole.next(p.mode)) * (1 - listen.next(p.listen));
          outL[i] = cross.lowL * low + cross.highL * g; outR[i] = cross.lowR * low + cross.highR * g;
        }
      },
      meter: () => gr,
    };
  },
};

const PARTS = [['low', 'Low'], ['mid', 'Mid'], ['high', 'High']] as const;
const partParams = PARTS.flatMap(([id, name], i): ParamDef[] => [
  { id: `${id}Threshold`, name: 'Threshold', min: -60, max: 0, def: -24, unit: 'dB', group: name },
  { id: `${id}Ratio`, name: 'Ratio', min: 1, max: 20, def: 2.5, unit: ':1', scale: 'log', group: name },
  { id: `${id}Attack`, name: 'Attack', min: 0.1, max: 200, def: [25, 12, 5][i], unit: 'ms', scale: 'log', group: name },
  { id: `${id}Release`, name: 'Release', min: 5, max: 2000, def: [180, 120, 80][i], unit: 'ms', scale: 'log', group: name },
  { id: `${id}Gain`, name: 'Gain', min: -24, max: 24, def: 0, unit: 'dB', group: name },
]);
const PART_KEYS = PARTS.map(([id]) => ({ threshold: `${id}Threshold`, ratio: `${id}Ratio`, attack: `${id}Attack`, release: `${id}Release`, gain: `${id}Gain` }));

export const multibandFx: KernelEffect = {
  id: 'multiband', name: 'Multiband compressor', category: 'Dynamics', about: 'Compresses lows, mids and highs separately. Doing nothing, the three add up to the sound that came in.',
  params: [
    { id: 'lowCross', name: 'Low to mid', min: 40, max: 1000, def: 180, unit: 'Hz', scale: 'log' },
    { id: 'highCross', name: 'Mid to high', min: 1200, max: 14000, def: 3500, unit: 'Hz', scale: 'log' },
    ...partParams,
    { id: 'listen', name: 'Listen', min: 0, max: 3, def: 0, unit: '', options: ['All', 'Low', 'Mid', 'High'] },
    { id: 'mix', name: 'Mix', min: 0, max: 100, def: 100, unit: '%' },
  ],
  presets: [
    { name: 'Gentle master', params: { lowThreshold: -22, lowRatio: 1.8, midThreshold: -22, midRatio: 1.6, highThreshold: -26, highRatio: 1.6, lowGain: 1, midGain: 0.5, highGain: 1 } },
    { name: 'Steady bass', params: { lowThreshold: -30, lowRatio: 5, lowGain: 5, midRatio: 1, highRatio: 1 } },
    { name: 'Tame harshness', params: { highCross: 3000, lowRatio: 1, midRatio: 1, highThreshold: -32, highRatio: 4 } },
    { name: 'Loud and dense', params: { lowThreshold: -32, lowRatio: 4, lowGain: 7, midThreshold: -32, midRatio: 4, midGain: 7, highThreshold: -34, highRatio: 4, highGain: 8 } },
  ],
  meter: { name: 'Most gain reduction', unit: 'dB', min: 0, max: 24 },
  create(sr) {
    const first = new Crossover(sr), second = new Crossover(sr), match = new Biquad(sr), gr = new Float64Array(3), g = new Float64Array(3), at = new Float64Array(3), rel = new Float64Array(3), slope = new Float64Array(3), over = new Float64Array(3);
    const gains = PART_KEYS.map(() => new Smooth(sr)), heard = PART_KEYS.map(() => new Smooth(sr)), wet = new Smooth(sr), lowHz = new Knob(sr, true), highHz = new Knob(sr, true);
    const reduce = (k: number, l: number, r: number, gain: number, m: number, listen: number) => {
      const want = curve(gainToDb(Math.max(Math.abs(l), Math.abs(r))) - over[k], slope[k], 6);
      gr[k] = flush(gr[k] + (want - gr[k]) * (want > gr[k] ? at[k] : rel[k]));
      g[k] = (dbToGain(-gr[k]) * gains[k].next(gain) * m + 1 - m) * heard[k].next(listen === 0 || listen === k + 1 ? 1 : 0);
    };
    return {
      process(inL, inR, outL, outR, n, p) {
        const listen = Math.round(p.listen);
        for (let k = 0; k < 3; k++) { const key = PART_KEYS[k]; over[k] = p[key.threshold]; slope[k] = 1 - 1 / p[key.ratio]; at[k] = glide(p[key.attack] / 1000, sr); rel[k] = glide(p[key.release] / 1000, sr); }
        const g0 = dbToGain(p.lowGain), g1 = dbToGain(p.midGain), g2 = dbToGain(p.highGain);
        for (let i = 0; i < n; i++) {
          // The lows skip the second split, so they are turned in phase as if they had gone through it.
          if (i % CHUNK === 0) { const hz = highHz.next(p.highCross); first.set(lowHz.next(p.lowCross)); second.set(hz); match.set('allpass', hz); }
          first.split(inL[i], inR[i]); second.split(first.highL, first.highR);
          const l = match.left(first.lowL), r = match.right(first.lowR), m = wet.next(p.mix / 100);
          reduce(0, l, r, g0, m, listen); reduce(1, second.lowL, second.lowR, g1, m, listen); reduce(2, second.highL, second.highR, g2, m, listen);
          outL[i] = l * g[0] + second.lowL * g[1] + second.highL * g[2]; outR[i] = r * g[0] + second.lowR * g[1] + second.highR * g[2];
        }
      },
      meter: () => Math.max(gr[0], gr[1], gr[2]),
    };
  },
};
