// Where frequencies go on the axis, and one level for every point across it.
const LOW = 20, HIGH = 20000;
/** The quietest level that is drawn, in dB. */
export const BOTTOM = -80;
export const AXIS = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
/** 0..1 from 20 Hz to 20 kHz, every octave as wide as the next. */
export const xOf = (hz: number) => Math.log(hz / LOW) / Math.log(HIGH / LOW);
export const hzOf = (x: number) => LOW * (HIGH / LOW) ** x;

/** Level at each of `width` points. High up, where a point holds many readings, the loudest counts; low down it goes smoothly from one to the next. */
export function spectrumLine(bins: Float32Array, hertz: number, width: number): Float32Array {
  const out = new Float32Array(width), at = (i: number) => Math.max(BOTTOM, bins[Math.min(bins.length - 1, Math.max(0, i))]);
  for (let x = 0; x < width; x++) {
    const a = hzOf(x / width) / hertz, b = hzOf((x + 1) / width) / hertz;
    if (Math.floor(b) > Math.ceil(a)) { let top = BOTTOM; for (let i = Math.ceil(a); i <= Math.floor(b); i++) top = Math.max(top, at(i)); out[x] = top; } else { const m = (a + b) / 2, i = Math.floor(m); out[x] = at(i) + (at(i + 1) - at(i)) * (m - i); }
  }
  return out;
}
