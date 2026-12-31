// MD5, which FLAC files carry so that a decoder can tell whether it got every sample back.

const TURNS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const SINES = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));

/** Takes bytes a piece at a time. */
export class Md5 {
  private state = Int32Array.from([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]);
  private rest = new Uint8Array(64);
  private filled = 0;
  private length = 0;
  private words = new Int32Array(16);

  update(bytes: Uint8Array): this {
    this.length += bytes.length;
    let at = 0;
    if (this.filled) {
      at = Math.min(64 - this.filled, bytes.length);
      this.rest.set(bytes.subarray(0, at), this.filled);
      this.filled += at;
      if (this.filled < 64) return this;
      this.block(this.rest, 0);
      this.filled = 0;
    }
    for (; at + 64 <= bytes.length; at += 64) this.block(bytes, at);
    this.rest.set(bytes.subarray(at), 0);
    this.filled = bytes.length - at;
    return this;
  }

  /** The sixteen bytes of the result. Nothing can be added after this. */
  finish(): Uint8Array<ArrayBuffer> {
    const bits = this.length * 8, end = new Uint8Array((this.filled < 56 ? 64 : 128) - this.filled), v = new DataView(end.buffer);
    end[0] = 0x80;
    v.setUint32(end.length - 8, bits >>> 0, true);
    v.setUint32(end.length - 4, Math.floor(bits / 2 ** 32), true);
    this.update(end);
    const out = new DataView(new ArrayBuffer(16));
    this.state.forEach((x, i) => out.setInt32(i * 4, x, true));
    return new Uint8Array(out.buffer);
  }

  private block(b: Uint8Array, at: number) {
    const w = this.words;
    for (let i = 0; i < 16; i++, at += 4) w[i] = b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24);
    let [a, x, y, z] = this.state;
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      const f = round === 0 ? (x & y) | (~x & z) : round === 1 ? (z & x) | (~z & y) : round === 2 ? x ^ y ^ z : y ^ (x | ~z);
      const word = round === 0 ? i : round === 1 ? (5 * i + 1) & 15 : round === 2 ? (3 * i + 5) & 15 : (7 * i) & 15;
      const sum = (a + f + SINES[i] + w[word]) | 0, turn = TURNS[round * 4 + (i & 3)];
      a = z; z = y; y = x;
      x = (x + ((sum << turn) | (sum >>> (32 - turn)))) | 0;
    }
    this.state[0] += a; this.state[1] += x; this.state[2] += y; this.state[3] += z;
  }
}
