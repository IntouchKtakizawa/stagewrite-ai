// The ten-band graphic equaliser: fixed frequencies an octave apart.
import { Biquad, CHUNK, dbToGain, Knob, Smooth } from '../dsp';
import { fillParams, type KernelEffect, type Params } from '../types';

export const GRAPHIC_HZ = [31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
const BANDS = GRAPHIC_HZ.length, KEYS = GRAPHIC_HZ.map((_, i) => `b${i + 1}`), RANGE = 12;
/** About an octave wide. */
const Q = 1.41;
const label = (hz: number) => (hz >= 1000 ? `${hz / 1000} kHz` : `${Math.floor(hz)} Hz`);

/**
 * Neighbouring bands add up, so ten bells set to what the sliders say would give twice as much in the middle of a
 * boost. This finds the gains with which the whole gives, at each frequency, what its slider says.
 */
class Solver {
  readonly bands: Biquad[];
  readonly gains = new Float64Array(BANDS);
  private off = new Float64Array(BANDS);
  private inverse: Float64Array[];
  constructor(sampleRate: number) {
    this.bands = GRAPHIC_HZ.map(() => new Biquad(sampleRate));
    this.bands.forEach((b, j) => b.set('peak', GRAPHIC_HZ[j], Q, 6));
    // Gauss-Jordan on what one decibel of each band does at each frequency.
    const m = GRAPHIC_HZ.map((hz, i) => Float64Array.from({ length: BANDS * 2 }, (_, j) => (j < BANDS ? this.bands[j].response(hz) / 6 : j - BANDS === i ? 1 : 0)));
    for (let c = 0; c < BANDS; c++) {
      const d = m[c][c]; for (let k = 0; k < BANDS * 2; k++) m[c][k] /= d;
      for (let r = 0; r < BANDS; r++) if (r !== c) { const f = m[r][c]; for (let k = 0; k < BANDS * 2; k++) m[r][k] -= f * m[c][k]; }
    }
    this.inverse = m.map((row) => row.slice(BANDS));
  }
  solve(p: Params) {
    const { gains, off, bands, inverse } = this;
    gains.fill(0);
    let any = false;
    for (let i = 0; i < BANDS; i++) if (p[KEYS[i]] !== 0) any = true;
    if (!any) return;
    // The first round is exact for small gains; the others take up the bend of the large ones.
    for (let round = 0; round < 4; round++) {
      for (let j = 0; j < BANDS; j++) bands[j].set('peak', GRAPHIC_HZ[j], Q, gains[j]);
      for (let i = 0; i < BANDS; i++) { let db = 0; for (let j = 0; j < BANDS; j++) db += bands[j].response(GRAPHIC_HZ[i]); off[i] = p[KEYS[i]] - db; }
      for (let j = 0; j < BANDS; j++) { let s = 0; for (let i = 0; i < BANDS; i++) s += inverse[j][i] * off[i]; gains[j] = Math.min(30, Math.max(-30, gains[j] + s)); }
    }
  }
}

const solvers = new Map<number, { solver: Solver; of: string }>();
/** Gain of the equaliser at a frequency, in dB. */
export function graphicResponse(params: Params, hz: number, sampleRate: number): number {
  const p = fillParams(graphicFx.params, params), of = KEYS.map((k) => p[k]).join();
  let s = solvers.get(sampleRate);
  if (!s) solvers.set(sampleRate, (s = { solver: new Solver(sampleRate), of: '' }));
  const { solver } = s;
  if (s.of !== of) { solver.solve(p); solver.bands.forEach((b, j) => b.set('peak', GRAPHIC_HZ[j], Q, solver.gains[j])); s.of = of; }
  return solver.bands.reduce((db, b) => db + b.response(Math.min(hz, sampleRate / 2)), p.out);
}

const preset = (name: string, ...db: number[]) => ({ name, params: Object.fromEntries(db.map((v, i) => [KEYS[i], v])) });

export const graphicFx: KernelEffect = {
  id: 'graphiceq', name: 'Graphic EQ', category: 'EQ and filters', about: 'Ten fixed bands, one octave apart. What a band says is what you get there, whatever its neighbours do.',
  params: [
    ...GRAPHIC_HZ.map((hz, i) => ({ id: KEYS[i], name: label(hz), min: -RANGE, max: RANGE, def: 0, unit: 'dB' as const, group: 'Bands' })),
    { id: 'out', name: 'Output', min: -24, max: 24, def: 0, unit: 'dB' },
  ],
  presets: [
    preset('Smile', 4, 4, 2, 0, -2, -2, 0, 2, 4, 4),
    preset('Vocal in front', -8, -6, -2, -2, 0, 2, 3, 3, 1, 0),
    preset('Less mud', 0, 0, -1, -4, -3, 0, 0, 1, 1, 0),
    preset('Bass', 3, 5, 3, -2, -2, 0, 2, 1, -2, -4),
    preset('Bright guitar', -8, -5, -2, -1, 0, 1, 3, 4, 3, 1),
    preset('Small speaker', -12, -12, -8, -2, 2, 4, 3, 0, -6, -12),
  ],
  // The lowest band rings longest: about a quarter of a second at its sharpest.
  tail: (p) => (KEYS.some((k) => p[k] !== 0) ? 0.35 : 0),
  create(sr) {
    const solver = new Solver(sr), out = new Smooth(sr), asked = new Float64Array(BANDS);
    const bands = GRAPHIC_HZ.map((hz) => ({ hz, b: new Biquad(sr), db: new Knob(sr), idle: true }));
    return {
      process(inL, inR, outL, outR, n, p) {
        let moved = false;
        for (let i = 0; i < BANDS; i++) { const v = p[KEYS[i]]; if (v !== asked[i]) { asked[i] = v; moved = true; } }
        if (moved) solver.solve(p);
        for (let i = 0; i < n; i++) { const g = out.next(dbToGain(p.out)); outL[i] = inL[i] * g; outR[i] = inR[i] * g; }
        for (let k = 0; k < BANDS; k++) {
          const s = bands[k];
          for (let i0 = 0; i0 < n; i0 += CHUNK) {
            const db = s.db.next(solver.gains[k]), still = db === 0;
            if (still && s.idle) continue;
            if (s.idle) s.b.reset();
            s.idle = still;
            s.b.set('peak', s.hz, Q, db);
            for (let i = i0; i < Math.min(n, i0 + CHUNK); i++) { outL[i] = s.b.left(outL[i]); outR[i] = s.b.right(outR[i]); }
          }
        }
      },
    };
  },
};
