// A picture of what a sound is made of: time to the right, pitch upwards, and how strong each is.
import { hann, makeFft } from './fft';

/** The range that is shown, in Hz, evenly spaced in pitch. */
export const LOWEST = 40, HIGHEST = 18000;
/** Decibels from white to black. */
const RANGE = 84;
export interface SpectrumPart { /** Samples to show. */ from: number; to: number; columns: number; rows: number }
/** One byte for each place, column by column from the lowest pitch up. */
export interface Spectrum { columns: number; rows: number; cells: Uint8Array<ArrayBuffer> }

export const rowOf = (hz: number, rows: number) => (Math.log(hz / LOWEST) / Math.log(HIGHEST / LOWEST)) * rows;

export function spectrum(x: Float32Array, rate: number, { from, to, columns, rows }: SpectrumPart): Spectrum {
  const cells = new Uint8Array(columns * rows), step = (to - from) / columns;
  // A long piece of sound tells low notes apart, a short one tells moments apart. Closer in, moments matter more.
  const size = 2 ** Math.max(9, Math.min(12, Math.round(Math.log2(Math.max(512, step * 6))))), fft = makeFft(size), window = hann(size), frame = new Float32Array(size), power = new Float32Array(size / 2 + 1);
  const looks = Math.max(1, Math.min(4, Math.round(step / (size / 2)))), bin = (row: number) => (LOWEST * (HIGHEST / LOWEST) ** (row / rows) * size) / rate;
  for (let c = 0; c < columns; c++) {
    power.fill(0);
    // A column that covers much sound shows the strongest of a few looks at it.
    for (let k = 0; k < looks; k++) {
      const at = Math.round(from + (c + (k + 0.5) / looks) * step) - size / 2;
      for (let i = 0; i < size; i++) frame[i] = (x[at + i] ?? 0) * window[i];
      const mags = fft.magnitudes(frame);
      for (let i = 0; i < power.length; i++) power[i] = Math.max(power[i], mags[i] ?? 0);
    }
    for (let r = 0; r < rows; r++) {
      const lo = bin(r), hi = bin(r + 1);
      let v = 0;
      if (hi - lo < 1) { const mid = Math.min(power.length - 1.001, (lo + hi) / 2), i = Math.floor(mid); v = power[i] + (power[i + 1] - power[i]) * (mid - i); } else for (let i = Math.floor(lo); i <= Math.min(power.length - 1, Math.ceil(hi)); i++) v = Math.max(v, power[i]);
      // A sine at full level comes out as a quarter of the size of the frame.
      cells[c * rows + r] = Math.round(255 * Math.max(0, Math.min(1, 1 + (20 * Math.log10(v / (size / 4) + 1e-9)) / RANGE)));
    }
  }
  return { columns, rows, cells };
}
