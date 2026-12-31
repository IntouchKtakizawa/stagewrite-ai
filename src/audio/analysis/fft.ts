// A radix-2 Fourier transform for real input, giving magnitudes. Tables are made once per size.

export interface Fft {
  size: number;
  /** The magnitudes of bins 0 to size / 2, of a frame that is already windowed. The array is reused by the next call. */
  magnitudes: (frame: Float32Array) => Float32Array;
}

export function makeFft(size: number): Fft {
  if (size < 2 || (size & (size - 1))) throw new Error('The size of a transform must be a power of two.');
  const half = size / 2, bits = Math.log2(size);
  const cos = new Float32Array(half), sin = new Float32Array(half), order = new Uint32Array(size);
  for (let i = 0; i < half; i++) { cos[i] = Math.cos((2 * Math.PI * i) / size); sin[i] = Math.sin((2 * Math.PI * i) / size); }
  for (let i = 0; i < size; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); order[i] = r; }
  const re = new Float32Array(size), im = new Float32Array(size), out = new Float32Array(half + 1);
  return {
    size,
    magnitudes(frame) {
      for (let i = 0; i < size; i++) re[i] = frame[order[i]];
      im.fill(0);
      for (let span = 1, step = half; span < size; span *= 2, step /= 2) {
        for (let from = 0; from < size; from += span * 2) {
          for (let i = 0; i < span; i++) {
            const a = from + i, b = a + span, c = cos[i * step], s = sin[i * step];
            const x = re[b] * c + im[b] * s, y = im[b] * c - re[b] * s;
            re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
          }
        }
      }
      for (let i = 0; i <= half; i++) out[i] = Math.hypot(re[i], im[i]);
      return out;
    },
  };
}

export const hann = (size: number) => Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
