// The arithmetic behind the pictures of the effect panel: what an equaliser or a compressor does, drawn
// from the same filters and formulas as the sound.
import { Biquad } from '../../audio/fx/dsp';
import { dynamicNow, dynamicReach, dynamicResponse } from '../../audio/fx/kernels/dynamicEq';
import { GRAPHIC_HZ, graphicResponse } from '../../audio/fx/kernels/graphicEq';
import type { Params } from '../../audio/fx/types';

export const F_LOW = 20, F_HIGH = 20000;
/** Place of a frequency across a picture, 0..1, and back. */
export const hzToX = (hz: number) => Math.log(hz / F_LOW) / Math.log(F_HIGH / F_LOW);
export const xToHz = (x: number) => F_LOW * (F_HIGH / F_LOW) ** Math.min(1, Math.max(0, x));

type Response = (p: Params, hz: number, sampleRate: number) => number;

const filters = new Map<number, [Biquad, Biquad, Biquad]>();
/** Gain of the three-band equaliser in dB at a frequency. */
export const eq3Response: Response = (p, hz, rate) => {
  let f = filters.get(rate);
  if (!f) filters.set(rate, (f = [new Biquad(rate), new Biquad(rate), new Biquad(rate)]));
  f[0].set('lowshelf', p.lowHz, Math.SQRT1_2, p.low); f[1].set('peak', p.midHz, 0.8, p.mid); f[2].set('highshelf', p.highHz, Math.SQRT1_2, p.high);
  return f.reduce((db, b) => db + b.response(hz), 0);
};

/** Any kernel file may bring its own response under this name. The eight-band equaliser does, once it is part of the app. */
const kernels = import.meta.glob<Record<string, unknown>>(['../../audio/fx/kernels/*.ts', '!**/*.test.ts'], { eager: true });
const eq8Response = Object.values(kernels).map((m) => m.eq8Response).find((f): f is Response => typeof f === 'function');

/** One point of an equaliser that can be dragged, by the names of the parameters it moves. */
export interface Handle { label: string; /** A number is a frequency that stays where it is. */ hz: string | number; gain?: string; q?: string; on?: string }
export interface EqShape { response: Response; /** Range up and down, in dB. */ range: number; handles: (p: Params) => Handle[]; /** How many bands, where one is shown at a time. */ bands?: number; /** For bands that move: the furthest they go, and where a reading of the meter has them. */ reach?: Response; now?: (p: Params, meter: number, hz: number, sampleRate: number) => number }

/** Types of a band of the eight-band equaliser that have a gain. */
const WITH_GAIN = new Set([1, 2, 4]);
export function eqShape(type: string): EqShape | null {
  if (type === 'eq3') return { response: eq3Response, range: 20, handles: () => [{ label: 'L', hz: 'lowHz', gain: 'low' }, { label: 'M', hz: 'midHz', gain: 'mid' }, { label: 'H', hz: 'highHz', gain: 'high' }] };
  if (type === 'eq8' && eq8Response) return { response: eq8Response, range: 26, bands: 8, handles: (p) => Array.from({ length: 8 }, (_, i) => { const n = i + 1; return { label: String(n), hz: `f${n}`, gain: WITH_GAIN.has(Math.round(p[`t${n}`])) ? `g${n}` : undefined, q: `q${n}`, on: `on${n}` }; }) };
  if (type === 'graphiceq') return { response: graphicResponse, range: 16, handles: () => GRAPHIC_HZ.map((hz, i) => ({ label: hz >= 1000 ? `${hz / 1000}k` : String(Math.floor(hz)), hz, gain: `b${i + 1}` })) };
  if (type === 'dynamiceq') return { response: dynamicResponse, reach: dynamicReach, now: dynamicNow, range: 26, bands: 4, handles: () => Array.from({ length: 4 }, (_, i) => { const n = i + 1; return { label: String(n), hz: `f${n}`, gain: `g${n}`, q: `q${n}`, on: `on${n}` }; }) };
  return null;
}

/** Level that comes out of the compressor for a level that goes in, in dB, before make-up and mix. */
export function compressorOut(p: Params, db: number): number {
  const over = db - p.threshold, slope = 1 - 1 / p.ratio, half = p.knee / 2;
  return db - (over <= -half ? 0 : over >= half ? over * slope : (slope * (over + half) ** 2) / (2 * p.knee));
}

/** The same for every effect that has such a curve, after its gain. Null for the others. */
export function levelCurve(type: string): ((p: Params, db: number) => number) | null {
  if (type === 'compressor') return compressorOut;
  if (type === 'limiter') return (p, db) => Math.min(p.ceiling, db + p.gain);
  // Drawn as it is while it is closed below the threshold. Once open it stays so for a little less.
  if (type === 'gate') return (p, db) => (db >= p.threshold ? db : db - p.range);
  if (type === 'expander') return (p, db) => { const under = p.threshold - db, half = p.knee / 2, slope = p.ratio - 1; return db - Math.min(p.range, under <= -half ? 0 : under >= half ? under * slope : (slope * (under + half) ** 2) / (2 * p.knee)); };
  return null;
}

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
/** A detected pitch as a note and how far it is off, or null when there is none. */
export function pitchOf(midi: number): { name: string; cents: number } | null {
  if (!(midi > 0)) return null;
  const near = Math.round(midi);
  return { name: `${NAMES[near % 12]}${Math.floor(near / 12) - 1}`, cents: Math.round((midi - near) * 100) };
}
