// Reading and rounding the values of effect controls.
import { fromUnit, toUnit, type ParamDef } from '../../audio/fx/types';

/** Rounded as finely as somebody could mean it, so songs do not fill up with 17.99999. */
export function tidy(d: ParamDef, v: number): number {
  const x = Math.min(d.max, Math.max(d.min, v));
  if (d.options) return Math.round(x);
  if (d.step) return Math.min(d.max, Number((d.min + Math.round((x - d.min) / d.step) * d.step).toFixed(6)));
  if (d.unit === 'dB' || d.unit === 'st') return Math.round(x * 10) / 10;
  if (d.unit === '%') return Math.round(x);
  return Number(x.toPrecision(3));
}
/** A step of the arrow keys: a hundredth of the way, or one step where a control has steps. */
export function nudge(d: ParamDef, v: number, by: number): number {
  const by1 = tidy(d, fromUnit(d, toUnit(d, v) + by / 100));
  if (by1 !== tidy(d, v)) return by1;
  const least = d.step ?? (d.options ? 1 : d.unit === 'dB' || d.unit === 'st' ? 0.1 : d.unit === '%' ? 1 : Math.abs(v) / 100 || 0.01);
  return tidy(d, v + Math.sign(by) * least);
}
/** "2.5k", "300 ms", "-18", "4:1". Null when it is no number. */
export function parseValue(d: ParamDef, text: string): number | null {
  const t = text.trim().toLowerCase().replace(/[−–]/g, '-').replace(',', '.'), m = /^([+-]?\d*\.?\d+)\s*([a-z%:]*)/.exec(t);
  if (!m) return null;
  let v = parseFloat(m[1]);
  const unit = m[2];
  if (d.unit === 'Hz' && unit.startsWith('k')) v *= 1000;
  if (d.unit === 'ms' && unit === 's') v *= 1000;
  if (d.unit === 's' && unit === 'ms') v /= 1000;
  return Number.isFinite(v) ? tidy(d, v) : null;
}
