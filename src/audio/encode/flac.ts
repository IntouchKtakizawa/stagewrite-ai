// FLAC files (RFC 9639): the same samples as a WAV file in about half the space.
//
// Every block of sound is described by a formula that guesses each sample from the ones before it, and
// by what the guess got wrong. Both are whole numbers, so a decoder gets back exactly what went in.
import { encodePcm } from '../wav';
import { Md5 } from './md5';
import { joined, latin, u32be, vorbisComments, type Tags } from './tags';

const BLOCK = 4096;
/** Files for ordinary players use no more than 12 at these sample rates. */
const MAX_ORDER = 12;
/** Bits for the numbers of a formula. */
const PRECISION = 14;
const MAX_SPLITS = 6;
/** What a guess got wrong has to stay within this. */
const LIMIT = 2 ** 30;

/** Writes numbers of any width, highest bit first. */
class Bits {
  bytes = new Uint8Array(1 << 16);
  length = 0;
  private free = 8;
  private byte = 0;
  put(value: number, bits: number) {
    while (bits > 0) {
      const take = Math.min(this.free, bits);
      bits -= take; this.free -= take;
      this.byte |= ((value >>> bits) & ((1 << take) - 1)) << this.free;
      if (!this.free) this.flush();
    }
  }
  zeros(n: number) { for (; n > 24; n -= 24) this.put(0, 24); this.put(0, n); }
  /** Fill the last byte with zeros. */
  align() { if (this.free < 8) this.flush(); }
  private flush() {
    if (this.length === this.bytes.length) { const more = new Uint8Array(this.bytes.length * 2); more.set(this.bytes); this.bytes = more; }
    this.bytes[this.length++] = this.byte;
    this.byte = 0; this.free = 8;
  }
}

const table = (top: number, poly: number, mask: number) => Uint16Array.from({ length: 256 }, (_, i) => { let c = top === 8 ? i : i << 8; for (let k = 0; k < 8; k++) c = c & (1 << (top - 1)) ? (c << 1) ^ poly : c << 1; return c & mask; });
const CRC8 = table(8, 0x07, 0xff), CRC16 = table(16, 0x8005, 0xffff);
const crc8 = (b: Uint8Array, to: number) => { let c = 0; for (let i = 0; i < to; i++) c = CRC8[c ^ b[i]]; return c; };
const crc16 = (b: Uint8Array, to: number) => { let c = 0; for (let i = 0; i < to; i++) c = ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ b[i]]; return c; };

/** How the errors of a block are written: split into 2 ** `splits` parts, each with a width of its own. */
interface Split { splits: number; widths: number[]; wide: boolean; bits: number }
/** One channel of one block. `bits` is never less than what it takes. */
type Plan = { bits: number } & ({ kind: 'constant' } | { kind: 'verbatim' } | { kind: 'fixed' | 'lpc'; order: number; errors: Int32Array; split: Split; shift: number; factors: number[] });

/** An error as a number that is never negative: 0, -1, 1, -2, 2 ... */
const folded = (e: number) => (e < 0 ? -2 * e - 1 : 2 * e);

function bestSplit(errors: Int32Array, order: number): Split {
  const n = errors.length;
  let most = 0;
  while (most < MAX_SPLITS && n % (2 ** (most + 1)) === 0 && n / 2 ** (most + 1) > order) most++;
  let sums = Array.from({ length: 2 ** most }, (_, p) => { const size = n / 2 ** most; let sum = 0; for (let i = Math.max(order, p * size); i < (p + 1) * size; i++) sum += folded(errors[i]); return sum; });
  let best: Split | null = null;
  for (let splits = most; splits >= 0; splits--) {
    const widths: number[] = [];
    let bits = 6, wide = false;
    sums.forEach((sum, p) => {
      const count = n / sums.length - (p ? 0 : order);
      let k = Math.min(30, Math.max(0, Math.floor(Math.log2(sum / count || 1))));
      const cost = (w: number) => count * (w + 1) + sum / 2 ** w;
      if (k < 30 && cost(k + 1) < cost(k)) k++; else if (k > 0 && cost(k - 1) < cost(k)) k--;
      widths.push(k); wide ||= k > 14; bits += cost(k);
    });
    bits += widths.length * (wide ? 5 : 4);
    if (!best || bits < best.bits) best = { splits, widths, wide, bits };
    sums = Array.from({ length: sums.length >> 1 }, (_, i) => sums[i * 2] + sums[i * 2 + 1]);
  }
  return best!;
}

/** The five formulas that need no numbers of their own: the sample before, a line through the last two, and so on. */
function fixedPlan(x: Int32Array, width: number): Plan {
  const n = x.length;
  let best = x, order = 0, least = Infinity, e = x;
  for (let o = 0; o <= 4 && o < n; o++) {
    // Each one is the difference between neighbours in the errors of the last. 25 bits grow to 29 at most.
    if (o) { const before = e; e = new Int32Array(n); for (let i = o; i < n; i++) e[i] = before[i] - before[i - 1]; }
    let sum = 0;
    for (let i = o; i < n; i++) sum += Math.abs(e[i]);
    if (sum < least) { least = sum; best = e; order = o; }
  }
  const split = bestSplit(best, order);
  return { kind: 'fixed', order, errors: best, split, shift: 0, factors: [], bits: 8 + order * width + split.bits };
}

const windows = new Map<number, Float64Array>();
/** Fades a block in and out, so that its edges do not disturb the formula. */
function windowOf(n: number): Float64Array {
  let w = windows.get(n);
  if (!w) { const edge = n / 4; w = Float64Array.from({ length: n }, (_, i) => { const d = Math.min(i + 0.5, n - i - 0.5); return d < edge ? 0.5 - 0.5 * Math.cos((Math.PI * d) / edge) : 1; }); if (windows.size > 4) windows.clear(); windows.set(n, w); }
  return w;
}

/** A formula fitted to this very block, by the method of Levinson and Durbin. */
function fittedPlan(x: Int32Array, width: number): Plan | null {
  const n = x.length, top = Math.min(MAX_ORDER, n - 1);
  if (n < 64) return null;
  const w = windowOf(n), y = new Float64Array(n), match = new Float64Array(top + 1);
  for (let i = 0; i < n; i++) y[i] = x[i] * w[i];
  for (let lag = 0; lag <= top; lag++) { let sum = 0; for (let i = lag; i < n; i++) sum += y[i] * y[i - lag]; match[lag] = sum; }
  if (!(match[0] > 0)) return null;
  let error = match[0], f: number[] = [], chosen: number[] = [], least = Infinity;
  for (let o = 1; o <= top; o++) {
    let k = match[o];
    for (let i = 0; i < f.length; i++) k -= f[i] * match[o - 1 - i];
    k /= error;
    f = [...f.map((v, i) => v - k * f[f.length - 1 - i]), k];
    error *= 1 - k * k;
    if (!(error > 0)) break;
    // What the errors would take, and what the formula itself does.
    const bits = Math.max(0, 0.5 * Math.log2((0.5 * error) / n)) * (n - o) + o * (width + PRECISION);
    if (bits < least) { least = bits; chosen = f; }
  }
  const order = chosen.length;
  if (!order) return null;
  const largest = Math.max(...chosen.map(Math.abs)), shift = Math.min(15, PRECISION - 2 - Math.floor(Math.log2(largest)));
  if (!Number.isFinite(shift) || shift < 0) return null;
  const limit = 2 ** (PRECISION - 1);
  let carry = 0;
  // What is lost by rounding one factor is added to the next.
  const factors = chosen.map((v) => { const exact = v * 2 ** shift + carry, whole = Math.max(-limit, Math.min(limit - 1, Math.round(exact))); carry = exact - whole; return whole; });
  const errors = new Int32Array(n), scale = 2 ** -shift;
  for (let i = order; i < n; i++) {
    // More than 32 bits are needed on the way, so this is not done with bit operations.
    let sum = 0;
    for (let j = 0; j < order; j++) sum += factors[j] * x[i - 1 - j];
    const e = x[i] - Math.floor(sum * scale);
    if (e >= LIMIT || e <= -LIMIT) return null;
    errors[i] = e;
  }
  const split = bestSplit(errors, order);
  return { kind: 'lpc', order, errors, split, shift, factors, bits: 8 + order * (width + PRECISION) + 9 + split.bits };
}

function planOf(x: Int32Array, width: number): Plan {
  if (x.every((v) => v === x[0])) return { kind: 'constant', bits: 8 + width };
  const fixed = fixedPlan(x, width), fitted = fittedPlan(x, width);
  const best = fitted && fitted.bits < fixed.bits ? fitted : fixed;
  return best.bits < 8 + x.length * width ? best : { kind: 'verbatim', bits: 8 + x.length * width };
}

function write(out: Bits, x: Int32Array, width: number, p: Plan) {
  if (p.kind === 'constant') { out.put(0, 8); out.put(x[0], width); return; }
  if (p.kind === 'verbatim') { out.put(1 << 1, 8); for (const v of x) out.put(v, width); return; }
  const { order, errors, split } = p;
  out.put((p.kind === 'fixed' ? 8 | order : 32 | (order - 1)) << 1, 8);
  for (let i = 0; i < order; i++) out.put(x[i], width);
  if (p.kind === 'lpc') { out.put(PRECISION - 1, 4); out.put(p.shift, 5); for (const f of p.factors) out.put(f, PRECISION); }
  out.put(split.wide ? 1 : 0, 2); out.put(split.splits, 4);
  const size = x.length / 2 ** split.splits;
  split.widths.forEach((k, part) => {
    out.put(k, split.wide ? 5 : 4);
    for (let i = Math.max(order, part * size); i < (part + 1) * size; i++) { const u = folded(errors[i]); out.zeros(u >>> k); out.put(1, 1); out.put(u, k); }
  });
}

/** Turns whole numbers into FLAC, a piece at a time. */
class Encoder {
  private md5 = new Md5();
  private frame = 0;
  private samples = 0;
  private smallest = Infinity;
  private largest = 0;
  private rate: number;
  private channels: number;
  private bits: 16 | 24;
  constructor(rate: number, channels: number, bits: 16 | 24) { this.rate = rate; this.channels = channels; this.bits = bits; }

  /** One block of samples as they stand in a WAV file. Every block but the last holds 4096 of each channel. */
  block(pcm: Uint8Array): Uint8Array<ArrayBuffer> {
    const { bits, channels } = this, bytes = bits / 8, n = pcm.length / bytes / channels;
    this.md5.update(pcm);
    const x = Array.from({ length: channels }, () => new Int32Array(n));
    for (let i = 0, at = 0; i < n; i++) for (let c = 0; c < channels; c++, at += bytes) x[c][i] = bytes === 2 ? ((pcm[at] | (pcm[at + 1] << 8)) << 16) >> 16 : ((pcm[at] | (pcm[at + 1] << 8) | (pcm[at + 2] << 16)) << 8) >> 8;
    // Both sides of a stereo sound are usually alike, so their middle and their difference often take less.
    let kind = channels - 1, parts = x.map((v) => ({ x: v, width: bits as number, plan: planOf(v, bits) }));
    if (channels === 2) {
      const [l, r] = x, mid = new Int32Array(n), side = new Int32Array(n);
      for (let i = 0; i < n; i++) { mid[i] = (l[i] + r[i]) >> 1; side[i] = l[i] - r[i]; }
      const [left, right] = parts, m = { x: mid, width: bits, plan: planOf(mid, bits) }, s = { x: side, width: bits + 1, plan: planOf(side, bits + 1) };
      let least = left.plan.bits + right.plan.bits;
      for (const [code, a, b] of [[8, left, s], [9, s, right], [10, m, s]] as const) if (a.plan.bits + b.plan.bits < least) { least = a.plan.bits + b.plan.bits; kind = code; parts = [a, b]; }
    }
    const out = new Bits();
    out.put(0x3ffe, 14); out.put(0, 2);
    out.put(n === BLOCK ? 12 : 7, 4); out.put(this.rate === 44100 ? 9 : this.rate === 48000 ? 10 : 0, 4);
    out.put(kind, 4); out.put(bits === 16 ? 4 : 6, 3); out.put(0, 1);
    this.number(out, this.frame++);
    if (n !== BLOCK) out.put(n - 1, 16);
    out.put(crc8(out.bytes, out.length), 8);
    for (const p of parts) write(out, p.x, p.width, p.plan);
    out.align();
    out.put(crc16(out.bytes, out.length), 16);
    this.samples += n;
    this.smallest = Math.min(this.smallest, out.length); this.largest = Math.max(this.largest, out.length);
    return out.bytes.slice(0, out.length);
  }

  /** Which block this is, in the way UTF-8 writes a character. */
  private number(out: Bits, n: number) {
    if (n < 0x80) { out.put(n, 8); return; }
    let more = 1;
    while (n >= 2 ** (more * 5 + 6)) more++;
    out.put((0xff00 >> (more + 1)) & 0xff | (n >>> (more * 6)), 8);
    for (let i = more - 1; i >= 0; i--) out.put(0x80 | ((n >>> (i * 6)) & 63), 8);
  }

  /** What stands before the blocks. It says how long they are and what they add up to, so it is made last. */
  head(tags: Tags): Uint8Array<ArrayBuffer> {
    const info = new Bits();
    info.put(BLOCK, 16); info.put(BLOCK, 16); info.put(this.smallest, 24); info.put(this.largest, 24);
    info.put(this.rate, 20); info.put(this.channels - 1, 3); info.put(this.bits - 1, 5);
    info.put(Math.floor(this.samples / 2 ** 32), 4); info.put(this.samples >>> 0, 32);
    const comments = vorbisComments(tags);
    return joined([latin('fLaC'), u32be(34), info.bytes.subarray(0, info.length), this.md5.finish(), u32be(0x84000000 + comments.length), comments]);
  }
}

export interface FlacOptions { rate: number; bits: 16 | 24; tags?: Tags; gain?: number; random?: () => number; onStep?: (done: number) => void }

/** One or two channels as a FLAC file, with the same rounding and dither as a WAV file of these bits. */
export function encodeFlac(channels: readonly Float32Array[], { rate, bits, tags = {}, gain = 1, random = Math.random, onStep }: FlacOptions): Blob {
  const frames = channels[0].length, encoder = new Encoder(rate, channels.length, bits), blocks: BlobPart[] = [];
  for (let from = 0; from < frames; from += BLOCK) {
    blocks.push(encoder.block(encodePcm(channels, from, Math.min(frames, from + BLOCK), bits, random, gain)));
    if (from % (BLOCK * 32) === 0) onStep?.(from / frames);
  }
  onStep?.(1);
  return new Blob([encoder.head(tags), ...blocks], { type: 'audio/flac' });
}
