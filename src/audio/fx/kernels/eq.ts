// The eight-band equaliser and the sweeping filter.
import { Biquad, CHUNK, dbToGain, flush, gainToDb, glide, Knob, Phase, sine, Smooth, type FilterKind } from '../dsp';
import { fillParams, type KernelEffect, type ParamDef, type Params } from '../types';

const BANDS = 8;
const TYPES = ['Low cut', 'Low shelf', 'Bell', 'Notch', 'High shelf', 'High cut'] as const;
const KINDS: readonly FilterKind[] = ['highpass', 'lowshelf', 'peak', 'notch', 'highshelf', 'lowpass'];
/** Shelves and bells do nothing at 0 dB. The other types always do. */
const hasGain = (type: number) => type === 1 || type === 2 || type === 4;

/** Where the bands start: a cut at both ends, waiting to be switched on, and six bands across the middle. */
const START: readonly [type: number, hz: number, on: number][] = [[0, 30, 0], [1, 100, 1], [2, 250, 1], [2, 600, 1], [2, 1500, 1], [2, 3500, 1], [4, 9000, 1], [5, 18000, 0]];
const bandParams = START.flatMap(([type, hz, on], i): ParamDef[] => {
  const n = i + 1, group = `Band ${n}`;
  return [
    { id: `on${n}`, name: 'Band', min: 0, max: 1, def: on, unit: '', options: ['Off', 'On'], group },
    { id: `t${n}`, name: 'Type', min: 0, max: 5, def: type, unit: '', options: TYPES, group },
    { id: `f${n}`, name: 'Frequency', min: 20, max: 20000, def: hz, unit: 'Hz', scale: 'log', group },
    { id: `g${n}`, name: 'Gain', min: -24, max: 24, def: 0, unit: 'dB', group },
    { id: `q${n}`, name: 'Q', min: 0.1, max: 18, def: type === 2 ? 1 : Math.SQRT1_2, unit: '', scale: 'log', group },
  ];
});
const KEYS = START.map((_, i) => ({ on: `on${i + 1}`, t: `t${i + 1}`, f: `f${i + 1}`, g: `g${i + 1}`, q: `q${i + 1}` }));

/** Both the sound and the curve on the screen come from here, so they cannot differ. */
const setBand = (b: Biquad, type: number, hz: number, q: number, db: number) => b.set(KINDS[type], hz, q, hasGain(type) ? db : 0);
const bandOn = (p: Params, k: (typeof KEYS)[number]) => p[k.on] >= 0.5 && (!hasGain(Math.round(p[k.t])) || p[k.g] !== 0);
/** Seconds a resonance needs to fade by 60 dB. */
const ringing = (hz: number, q: number) => Math.min(4, (2.2 * q) / hz);

const curves = new Map<number, Biquad[]>();
/** Gain of the equaliser at a frequency, in dB. Values that are missing have their default. */
export function eq8Response(params: Params, hz: number, sampleRate: number): number {
  const p = fillParams(eq8Fx.params, params);
  let bands = curves.get(sampleRate);
  if (!bands) curves.set(sampleRate, (bands = KEYS.map(() => new Biquad(sampleRate))));
  let db = p.out;
  for (let i = 0; i < BANDS; i++) { const k = KEYS[i]; if (bandOn(p, k)) { setBand(bands[i], Math.round(p[k.t]), p[k.f], p[k.q], p[k.g]); db += bands[i].response(Math.min(hz, sampleRate / 2)); } }
  return db;
}

export const eq8Fx: KernelEffect = {
  id: 'eq8', name: 'Eight-band EQ', category: 'EQ and filters', about: 'Precise tone shaping. Every band can be a cut, a shelf, a bell or a notch.',
  params: [...bandParams, { id: 'out', name: 'Output', min: -24, max: 24, def: 0, unit: 'dB' }],
  presets: [
    { name: 'Clear vocal', params: { on1: 1, f1: 90, g3: -3, f3: 280, q3: 1.2, g6: 2.5, f6: 4000, q6: 0.8, g7: 2.5, f7: 11000 } },
    { name: 'Tight bass', params: { on1: 1, f1: 35, g2: 2.5, f2: 80, g3: -4, f3: 300, g5: 2, f5: 1400 } },
    { name: 'Kick', params: { on1: 1, f1: 28, g2: 4, f2: 65, g3: -6, f3: 350, q3: 1.4, g6: 4, f6: 3800 } },
    { name: 'Acoustic guitar', params: { on1: 1, f1: 80, g3: -3, f3: 200, g7: 3, f7: 9500 } },
    { name: 'Make room for the voice', params: { g5: -3, f5: 2200, q5: 0.7 } },
    { name: 'Mains hum', params: { t2: 3, f2: 50, q2: 12, t3: 3, f3: 100, q3: 14, t4: 3, f4: 150, q4: 16 } },
    { name: 'Telephone', params: { on1: 1, f1: 400, on8: 1, f8: 3200, g5: 6, f5: 1600 } },
  ],
  tail: (p) => Math.max(0, ...KEYS.map((k) => (bandOn(p, k) ? ringing(p[k.f], p[k.q]) : 0))),
  create(sr) {
    const bands = KEYS.map((k) => ({ k, b: new Biquad(sr), type: -1, wet: 0, idle: true, hz: new Knob(sr, true), db: new Knob(sr), q: new Knob(sr, true, 0.06) }));
    const out = new Smooth(sr), fade = 1 / (0.01 * sr);
    let fresh = true;
    return {
      process(inL, inR, outL, outR, n, p) {
        for (let i = 0; i < n; i++) { const g = out.next(dbToGain(p.out)); outL[i] = inL[i] * g; outR[i] = inR[i] * g; }
        for (const s of bands) {
          const { k, b } = s, type = Math.round(p[k.t]), on = p[k.on] >= 0.5;
          if (fresh) { s.type = type; s.wet = on ? 1 : 0; }
          for (let i0 = 0; i0 < n; i0 += CHUNK) {
            // Changing the type would jump, so the band fades out first and comes back as the new one.
            if (s.wet === 0 && s.type !== type) { s.type = type; b.reset(); s.hz.jump(); s.db.jump(); s.q.jump(); }
            const to = on && s.type === type ? 1 : 0;
            const hz = s.hz.next(p[k.f]), db = s.db.next(p[k.g]), q = s.q.next(p[k.q]);
            // A shelf or a bell at 0 dB passes everything unchanged and leaves nothing behind in the filter.
            const still = (s.wet === 0 && to === 0) || (hasGain(s.type) && db === 0);
            if (still && s.idle) { s.wet = to; continue; }
            if (s.wet === 0) b.reset();
            s.idle = still;
            setBand(b, s.type, hz, q, db);
            for (let i = i0; i < Math.min(n, i0 + CHUNK); i++) {
              if (s.wet !== to) s.wet = to ? Math.min(1, s.wet + fade) : Math.max(0, s.wet - fade);
              const l = b.left(outL[i]), r = b.right(outR[i]), w = s.wet;
              outL[i] = w === 1 ? l : outL[i] + (l - outL[i]) * w; outR[i] = w === 1 ? r : outR[i] + (r - outR[i]) * w;
            }
          }
        }
        fresh = false;
      },
    };
  },
};

const Q_LOW = Math.SQRT1_2, Q_HIGH = 16;
const qOf = (res: number) => Q_LOW * (Q_HIGH / Q_LOW) ** (res / 100);

export const filterFx: KernelEffect = {
  id: 'filter', name: 'Filter', category: 'EQ and filters', about: 'A resonant filter that can follow the level of the sound or sweep by itself.',
  params: [
    { id: 'type', name: 'Type', min: 0, max: 3, def: 0, unit: '', options: ['Low-pass', 'High-pass', 'Band-pass', 'Notch'] },
    { id: 'slope', name: 'Slope', min: 0, max: 1, def: 1, unit: '', options: ['12 dB per octave', '24 dB per octave'] },
    { id: 'cutoff', name: 'Cutoff', min: 20, max: 20000, def: 1200, unit: 'Hz', scale: 'log' },
    { id: 'res', name: 'Resonance', min: 0, max: 100, def: 20, unit: '%' },
    { id: 'env', name: 'Follow level', min: -60, max: 60, def: 0, unit: 'st', group: 'Follow' },
    { id: 'attack', name: 'Attack', min: 0.5, max: 200, def: 5, unit: 'ms', scale: 'log', group: 'Follow' },
    { id: 'release', name: 'Release', min: 10, max: 2000, def: 180, unit: 'ms', scale: 'log', group: 'Follow' },
    { id: 'lfo', name: 'Sweep', min: 0, max: 48, def: 0, unit: 'st', group: 'Sweep' },
    { id: 'rate', name: 'Sweep rate', min: 0.02, max: 20, def: 0.5, unit: 'Hz', scale: 'log', group: 'Sweep' },
    { id: 'mix', name: 'Mix', min: 0, max: 100, def: 100, unit: '%' },
  ],
  presets: [
    { name: 'Auto-wah', params: { type: 2, slope: 0, cutoff: 320, res: 45, env: 42, attack: 8, release: 160 } },
    { name: 'Slow sweep', params: { cutoff: 900, res: 45, lfo: 24, rate: 0.08 } },
    { name: 'Wobble', params: { cutoff: 400, res: 50, lfo: 26, rate: 4 } },
    { name: 'Next door', params: { cutoff: 380, res: 0 } },
    { name: 'Thin', params: { type: 1, cutoff: 700, res: 10 } },
  ],
  meter: { name: 'Cutoff', unit: 'Hz', min: 20, max: 20000 },
  tail: (p) => ringing(p.cutoff, qOf(p.res) * 2),
  create(sr) {
    // Trapezoidal state-variable filter: unlike the usual form it stays stable and quiet while it is swept.
    const s = new Float64Array(8), cut = new Knob(sr, true, 0.01), envTo = new Knob(sr, false, 0.02), lfoTo = new Knob(sr, false, 0.02), k1 = new Smooth(sr), k2 = new Smooth(sr), wet = new Smooth(sr), lfo = new Phase(sr), top = sr * 0.45;
    let level = 0, now = 1000, g = NaN, type = -1, slope = -1, blend = 1;
    let low = 0, band = 0, high = 0;
    const pole = (x: number, at: number, k: number, a1: number, gg: number) => {
      const v3 = x - s[at + 1], v1 = a1 * (s[at] + gg * v3), v2 = s[at + 1] + gg * v1;
      s[at] = flush(2 * v1 - s[at]); s[at + 1] = flush(2 * v2 - s[at + 1]);
      low = v2; band = v1 * k; high = x - v1 * k - v2;
    };
    const pick = (t: number) => (t === 0 ? low : t === 1 ? high : t === 2 ? band : low + high);
    return {
      process(inL, inR, outL, outR, n, p) {
        const at = glide(p.attack / 1000, sr), rel = glide(p.release / 1000, sr), q = qOf(p.res), wantType = Math.round(p.type), wantSlope = Math.round(p.slope);
        if (type < 0) { type = wantType; slope = wantSlope; }
        for (let i0 = 0; i0 < n; i0 += CHUNK) {
          const to = Math.min(n, i0 + CHUNK), c = cut.next(p.cutoff), env = envTo.next(p.env), sweep = lfoTo.next(p.lfo);
          // 48 dB below full scale is where following starts, so quiet playing does not sweep.
          const follow = Math.min(1, Math.max(0, gainToDb(level) / 48 + 1));
          now = Math.min(top, Math.max(20, c * 2 ** ((env * follow + sweep * sine(lfo.next(p.rate, to - i0))) / 12)));
          const goal = Math.tan((Math.PI * now) / sr);
          if (Number.isNaN(g)) g = goal;
          const move = (goal - g) / (to - i0);
          for (let i = i0; i < to; i++) {
            const e = Math.max(Math.abs(inL[i]), Math.abs(inR[i]));
            level = flush(level + (e - level) * (e > level ? at : rel));
            g += move;
            // Another type or slope is another sound, so go through the dry signal to get there.
            const same = type === wantType && slope === wantSlope;
            blend = same ? Math.min(1, blend + 0.004) : Math.max(0, blend - 0.004);
            if (!same && blend === 0) { type = wantType; slope = wantSlope; s.fill(0); }
            const steep = slope === 1 && type !== 2 && type !== 3;
            const ka = k1.next(1 / (steep ? 0.5412 : q)), kb = k2.next(1 / (steep ? 1.8478 * q : q)), a1 = 1 / (1 + g * (g + ka)), m = wet.next(p.mix / 100) * blend;
            pole(inL[i], 0, ka, a1, g); let l = pick(type);
            pole(inR[i], 2, ka, a1, g); let r = pick(type);
            if (slope === 1) { const a2 = 1 / (1 + g * (g + kb)); pole(l, 4, kb, a2, g); l = pick(type); pole(r, 6, kb, a2, g); r = pick(type); }
            outL[i] = inL[i] + (l - inL[i]) * m; outR[i] = inR[i] + (r - inR[i]) * m;
          }
        }
      },
      meter: () => now,
    };
  },
};
