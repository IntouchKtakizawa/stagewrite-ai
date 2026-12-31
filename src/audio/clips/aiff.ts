// AIFF and AIFF-C, which only Safari can decode. Uncompressed sound of 8 to 32 bits, either byte order, and floats.
export interface Pcm { sampleRate: number; channels: Float32Array<ArrayBuffer>[] }

const ascii = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

/** The 80-bit float AIFF keeps its sample rate in. */
function extended(v: DataView, at: number): number {
  const e = v.getUint16(at) & 0x7fff, hi = v.getUint32(at + 2), lo = v.getUint32(at + 6);
  return e === 0 && hi === 0 ? 0 : (hi * 2 ** 32 + lo) * 2 ** (e - 16383 - 63);
}

export function isAiff(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < 12) return false;
  const v = new DataView(bytes);
  return ascii(v, 0) === 'FORM' && (ascii(v, 8) === 'AIFF' || ascii(v, 8) === 'AIFC');
}

export function decodeAiff(bytes: ArrayBuffer): Pcm {
  const v = new DataView(bytes);
  let count = 0, frames = 0, bits = 0, rate = 0, kind = 'NONE', data = -1, dataLength = 0;
  for (let at = 12; at + 8 <= v.byteLength;) {
    const id = ascii(v, at), size = v.getUint32(at + 4), body = at + 8;
    if (id === 'COMM' && body + 18 <= v.byteLength) {
      count = v.getUint16(body); frames = v.getUint32(body + 2); bits = v.getUint16(body + 6); rate = extended(v, body + 8);
      if (ascii(v, 8) === 'AIFC' && size >= 22) kind = ascii(v, body + 18);
    } else if (id === 'SSND' && body + 8 <= v.byteLength) { data = body + 8 + v.getUint32(body); dataLength = size - 8; }
    at = body + size + (size & 1);
  }
  const float = kind === 'fl32' || kind === 'FL32' ? 32 : kind === 'fl64' || kind === 'FL64' ? 64 : 0;
  const little = kind === 'sowt';
  if (!float && !little && kind !== 'NONE' && kind !== 'twos') throw new Error(`This AIFF file is compressed (${kind.trim()}), which is not supported. Convert it to WAV first.`);
  if (data < 0 || !count || count > 32 || !(rate >= 3000 && rate <= 768000)) throw new Error('This AIFF file is damaged.');
  const width = float ? float / 8 : Math.ceil(bits / 8);
  if (width < 1 || width > 8 || (!float && width > 4)) throw new Error('This AIFF file is damaged.');
  // A cut-off file still gives what is there.
  const n = Math.min(frames, Math.floor(Math.min(dataLength, v.byteLength - data) / (width * count)));
  const channels = Array.from({ length: count }, () => new Float32Array(n));
  const read = float === 32 ? (p: number) => v.getFloat32(p) : float === 64 ? (p: number) => v.getFloat64(p)
    : width === 1 ? (p: number) => v.getInt8(p) / 128
      : width === 2 ? (p: number) => v.getInt16(p, little) / 32768
        : width === 3 ? (p: number) => (little ? (v.getInt8(p + 2) << 16) | v.getUint16(p, true) : (v.getInt8(p) << 16) | v.getUint16(p + 1)) / 8388608
          : (p: number) => v.getInt32(p, little) / 2147483648;
  for (let i = 0, p = data; i < n; i++) for (let c = 0; c < count; c++, p += width) channels[c][i] = read(p);
  return { sampleRate: rate, channels };
}
