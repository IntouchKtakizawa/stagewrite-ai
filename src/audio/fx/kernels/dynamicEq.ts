// An equaliser whose bands move with the sound. Each band listens to its own part of it and turns that
// part, and nothing else, further down or up while it is loud.
import { Biquad, CHUNK, dbToGain, flush, gainToDb, glide, Knob, Smooth } from '../dsp';
import { fillParams, type KernelEffect, type ParamDef, type Params } from '../types';

const BANDS = 4, LOW = 0, BELL = 1, HIGH = 2;
const TYPES = ['Low shelf', 'Bell', 'High shelf'] as const;
const START: readonly [type: number, hz: number][] = [[LOW, 120], [BELL, 400], [BELL, 3000], [HIGH, 7000]];
const bandParams = START.flatMap(([type, hz], i): ParamDef[] => {
  const n = i + 1, group = `Band ${n}`;
  return [
    { id: `on${n}`, name: 'Band', min: 0, max: 1, def: 1, unit: '', options: ['Off', 'On'], group },
    { id: `t${n}`, name: 'Type', min: 0, max: 2, def: type, unit: '', options: TYPES, group },
    { id: `f${n}`, name: 'Frequency', min: 20, max: 20000, def: hz, unit: 'Hz', scale: 'log', group },
    { id: `g${n}`, name: 'Gain', min: -18, max: 18, def: 0, unit: 'dB', group },
    { id: `q${n}`, name: 'Q', min: 0.3, max: 12, def: 1, unit: '', scale: 'log', group },
    { id: `d${n}`, name: 'Move by', min: -18, max: 18, def: 0, unit: 'dB', group },
    { id: `h${n}`, name: 'Threshold', min: -70, max: 0, def: -30, unit: 'dB', group },
    { id: `a${n}`, name: 'Attack', min: 0.5, max: 200, def: 8, unit: 'ms', scale: 'log', group },
    { id: `r${n}`, name: 'Release', min: 10, max: 2000, def: 120, unit: 'ms', scale: 'log', group },
  ];
});
const KEYS = START.map((_, i) => { const n = i + 1; return { on: `on${n}`, t: `t${n}`, f: `f${n}`, g: `g${n}`, q: `q${n}`, d: `d${n}`, h: `h${n}`, a: `a${n}`, r: `r${n}` }; });

/** Above the threshold a band moves by three decibels for every four the sound rises, until it has moved all the way. */
const SLOPE = 0.75, KNEE = 6;
const reach = (over: number, most: number) => Math.min(most, over <= -KNEE / 2 ? 0 : over >= KNEE / 2 ? over * SLOPE : (SLOPE * (over + KNEE / 2) ** 2) / (2 * KNEE));

// ---------- the meter: how far each band has moved, four numbers in one ----------

const STEPS = 1024, FINE = 40;
const pack = (moves: Float64Array) => { let v = 0; for (let i = BANDS - 1; i >= 0; i--) v = v * STEPS + Math.min(STEPS - 1, Math.round(moves[i] * FINE)); return v; };
/** How far a band has moved, in dB, always positive: `Move by` says in which direction. */
export const moveOf = (meter: number, band: number) => (Math.floor(meter / STEPS ** band) % STEPS) / FINE;

// ---------- the part of the sound a band works on ----------

/** Everything below (or above) a frequency, 6 dB an octave, one for each side. */
class Slope {
  private g = 0; private hz = 0; private l = 0; private r = 0; private sr: number;
  constructor(sr: number) { this.sr = sr; }
  set(hz: number) { if (hz === this.hz) return; this.hz = hz; const t = Math.tan(Math.PI * Math.min(0.49, hz / this.sr)); this.g = t / (1 + t); }
  left(x: number) { const v = (x - this.l) * this.g, y = v + this.l; this.l = flush(y + v); return y; }
  right(x: number) { const v = (x - this.r) * this.g, y = v + this.r; this.r = flush(y + v); return y; }
  reset() { this.l = this.r = 0; }
}
class Part {
  private bell: Biquad; private slope: Slope; private type = BELL;
  constructor(sr: number) { this.bell = new Biquad(sr); this.slope = new Slope(sr); }
  set(type: number, hz: number, q: number) { this.type = type; if (type === BELL) this.bell.set('bandpass', hz, q); else this.slope.set(hz); }
  left(x: number) { return this.type === BELL ? this.bell.left(x) : this.type === LOW ? this.slope.left(x) : x - this.slope.left(x); }
  right(x: number) { return this.type === BELL ? this.bell.right(x) : this.type === LOW ? this.slope.right(x) : x - this.slope.right(x); }
  reset() { this.bell.reset(); this.slope.reset(); }
}

/** Gain at a frequency in dB, with every band moved as far as `moved` says. */
function response(p: Params, hz: number, sampleRate: number, moved: (band: number) => number): number {
  let db = p.out;
  const at = Math.tan(Math.PI * Math.min(0.4999, hz / sampleRate));
  for (let i = 0; i < BANDS; i++) {
    const k = KEYS[i];
    if (p[k.on] < 0.5) continue;
    const more = dbToGain(p[k.g] + Math.sign(p[k.d]) * moved(i)) - 1, type = Math.round(p[k.t]);
    if (!more) continue;
    // The sound plus some more, or less, of the band's own part of it, whose size and turn are these.
    const w = at / Math.tan(Math.PI * Math.min(0.49, p[k.f] / sampleRate));
    let re: number, im: number;
    if (type === BELL) { const a = 1 - w * w, b = w / p[k.q], size = a * a + b * b; re = (b * b) / size; im = (a * b) / size; }
    else { const size = 1 + w * w; re = (type === LOW ? 1 : w * w) / size; im = (type === LOW ? -w : w) / size; }
    db += gainToDb(Math.hypot(1 + more * re, more * im));
  }
  return db;
}
/** The curve while nothing moves, the furthest it can go, and where a reading of the meter has it. */
export const dynamicResponse = (params: Params, hz: number, sampleRate: number) => response(fillParams(dynamicFx.params, params), hz, sampleRate, () => 0);
export const dynamicReach = (params: Params, hz: number, sampleRate: number) => { const p = fillParams(dynamicFx.params, params); return response(p, hz, sampleRate, (i) => Math.abs(p[KEYS[i].d])); };
export const dynamicNow = (params: Params, meter: number, hz: number, sampleRate: number) => response(fillParams(dynamicFx.params, params), hz, sampleRate, (i) => moveOf(meter, i));

/** Samples between two looks at the level. */
const LOOK = 16;

export const dynamicFx: KernelEffect = {
  id: 'dynamiceq', name: 'Dynamic EQ', category: 'EQ and filters', about: 'Four bands that turn their own part of the sound down or up only while it is loud. The dashed line shows how far they can go.',
  params: [...bandParams, { id: 'out', name: 'Output', min: -24, max: 24, def: 0, unit: 'dB' }],
  presets: [
    { name: 'Even out a voice', params: { f1: 160, d1: -4, h1: -32, f2: 350, q2: 1.2, d2: -5, h2: -30, f3: 3200, q3: 1.4, d3: -5, h3: -36, f4: 7500, d4: -5, h4: -40 } },
    { name: 'Harshness', params: { f3: 3200, q3: 1.5, d3: -8, h3: -38, a3: 3, r3: 80 } },
    { name: 'Boomy notes', params: { t1: 1, f1: 110, q1: 1.5, d1: -8, h1: -28, a1: 15, r1: 180 } },
    { name: 'Room for the kick', params: { f1: 90, d1: -9, h1: -36, a1: 2, r1: 140 } },
    { name: 'Room for the voice', params: { f3: 2500, q3: 0.7, d3: -5, h3: -40, a3: 10, r3: 250 } },
    { name: 'More snap', params: { f3: 4000, q3: 0.8, d3: 5, h3: -30, a3: 0.5, r3: 60 } },
  ],
  sidechain: true,
  tail: (p) => Math.max(0, ...KEYS.map((k) => (p[k.on] >= 0.5 && (p[k.g] !== 0 || p[k.d] !== 0) ? Math.min(3, (2.4 * Math.max(0.5, p[k.q])) / p[k.f]) + 0.02 : 0))),
  create(sr) {
    const bands = KEYS.map((k) => ({ k, part: new Part(sr), ear: new Part(sr), type: -1, wet: 0, hz: new Knob(sr, true), q: new Knob(sr, true, 0.06), db: new Knob(sr), level: 0, move: 0, gain: 1, idle: true }));
    const out = new Smooth(sr), moves = new Float64Array(BANDS), fade = LOOK / (0.01 * sr), fall = glide(0.015, sr);
    let fresh = true;
    return {
      process(inL, inR, outL, outR, n, p, keyL, keyR) {
        for (let i = 0; i < n; i++) { const g = out.next(dbToGain(p.out)); outL[i] = inL[i] * g; outR[i] = inR[i] * g; }
        for (let b = 0; b < BANDS; b++) {
          const s = bands[b], { k, part, ear } = s, type = Math.round(p[k.t]), on = p[k.on] >= 0.5, most = Math.abs(p[k.d]), way = p[k.d] < 0 ? -1 : 1;
          if (fresh) { s.type = type; s.wet = on ? 1 : 0; }
          const attack = glide(p[k.a] / 1000, sr / LOOK), release = glide(p[k.r] / 1000, sr / LOOK);
          for (let i0 = 0; i0 < n; i0 += CHUNK) {
            // Another type is another sound, so the band first comes to rest.
            if (s.wet === 0 && s.type !== type) { s.type = type; part.reset(); ear.reset(); s.hz.jump(); s.q.jump(); }
            const hz = s.hz.next(p[k.f]), q = s.q.next(p[k.q]), db = s.db.next(p[k.g]), end = Math.min(n, i0 + CHUNK);
            const still = (s.wet === 0 && !on) || (db === 0 && most === 0 && s.move === 0 && s.gain === 1);
            if (still && s.idle) { s.wet = on && s.type === type ? 1 : 0; continue; }
            if (s.idle) { part.reset(); ear.reset(); s.level = 0; }
            s.idle = still;
            part.set(s.type, hz, q); ear.set(s.type, hz, q);
            for (let i1 = i0; i1 < end; i1 += LOOK) {
              const to = Math.min(end, i1 + LOOK), wet = on && s.type === type ? 1 : 0;
              if (s.wet !== wet) s.wet = wet ? Math.min(1, s.wet + fade) : Math.max(0, s.wet - fade);
              const want = most ? way * reach(gainToDb(s.level) - p[k.h], most) : 0;
              s.move = flush(s.move + (want - s.move) * (Math.abs(want) > Math.abs(s.move) ? attack : release));
              if (!want && Math.abs(s.move) < 1e-4) s.move = 0;
              const goal = dbToGain((db + s.move) * s.wet);
              if (fresh && i1 === 0) s.gain = goal;
              const slope = (goal - s.gain) / (to - i1);
              for (let i = i1; i < to; i++) {
                const l = part.left(outL[i]), r = part.right(outR[i]), hearL = keyL ? ear.left(keyL[i]) : l, hearR = keyR ? ear.right(keyR[i]) : r;
                const x = Math.max(Math.abs(hearL), Math.abs(hearR));
                s.level = x > s.level ? x : flush(s.level - (s.level - x) * fall);
                s.gain += slope;
                outL[i] += (s.gain - 1) * l; outR[i] += (s.gain - 1) * r;
              }
              s.gain = goal;
            }
          }
          moves[b] = Math.abs(s.move) * s.wet;
        }
        fresh = false;
      },
      meter: () => pack(moves),
    };
  },
};
