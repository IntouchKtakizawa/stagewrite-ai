// Draws the waveform of a sound, or a part of it, on a canvas. The work depends on the width of the picture and not on the
// length of the sound: far out, peaks are read from ever coarser copies; close in, the samples themselves are drawn.
import type { Peaks } from '../../state/assets';

export interface Wave {
  peaks: Peaks;
  /** Samples in the sound at the rate the peaks were made from. */
  samples: number;
  /** The decoded sound, at any rate. Only needed when fewer samples than one peak fall on a pixel. */
  buffer?: Pick<AudioBuffer, 'length' | 'numberOfChannels' | 'getChannelData'> | null;
}

export interface WaveView {
  /** The part to draw, as shares of the sound. Places outside 0..1 are left empty. */
  from: number;
  to: number;
  x?: number;
  y?: number;
  width: number;
  height: number;
  colour: string;
  gain?: number;
  /** One line for the sound, or one for each channel. */
  split?: boolean;
  /** Draw backwards. */
  reverse?: boolean;
}

/** Every coarser copy has one peak for this many of the finer one. */
const STEP = 4;
const levels = new WeakMap<Peaks, Int8Array[][]>();

function coarser(ch: Int8Array): Int8Array {
  const n = Math.ceil(ch.length / 2 / STEP), out = new Int8Array(n * 2);
  for (let i = 0; i < n; i++) {
    let lo = 127, hi = -127;
    for (let k = i * STEP; k < Math.min(ch.length / 2, (i + 1) * STEP); k++) { if (ch[k * 2] < lo) lo = ch[k * 2]; if (ch[k * 2 + 1] > hi) hi = ch[k * 2 + 1]; }
    out[i * 2] = lo; out[i * 2 + 1] = hi;
  }
  return out;
}

/** The peaks at a level: 0 as stored, each further one four times coarser. */
function levelOf(p: Peaks, level: number): Int8Array[] {
  let list = levels.get(p);
  if (!list) levels.set(p, list = [p.channels]);
  while (list.length <= level) list.push(list.at(-1)!.map(coarser));
  return list[level];
}

/** Whether a view this close needs the decoded sound to be sharp. */
export const needsSamples = (w: Pick<Wave, 'peaks' | 'samples'>, from: number, to: number, pixels: number) => ((to - from) * w.samples) / Math.max(1, pixels) < w.peaks.per;

/** The lowest and highest values of one channel in every column of a view, -1..1. NaN where there is no sound. */
export function columns(w: Wave, channel: number, from: number, to: number, count: number): Float32Array {
  const out = new Float32Array(count * 2).fill(NaN), step = (to - from) / count;
  if (!(step > 0) || !w.samples) return out;
  const close = w.buffer && needsSamples(w, from, to, count) ? w.buffer.getChannelData(Math.min(channel, w.buffer.numberOfChannels - 1)) : null;
  const perColumn = (step * w.samples) / w.peaks.per, level = close ? 0 : Math.max(0, Math.floor(Math.log(Math.max(1, perColumn)) / Math.log(STEP)));
  const set = close ? null : levelOf(w.peaks, level), ch = close ?? set![Math.min(channel, set!.length - 1)];
  if (!ch) return out;
  const n = close ? close.length : ch.length / 2, whole = close ? n : w.samples / (w.peaks.per * STEP ** level);
  for (let i = 0; i < count; i++) {
    const a = from + i * step, b = a + step;
    if (b <= 0 || a >= 1) continue;
    const lo = Math.max(0, Math.min(n - 1, Math.floor(a * whole))), hi = Math.min(n, Math.max(lo + 1, Math.ceil(b * whole)));
    let min = Infinity, max = -Infinity;
    if (close) for (let k = lo; k < hi; k++) { const v = close[k]; if (v < min) min = v; if (v > max) max = v; }
    else { for (let k = lo; k < hi; k++) { if (ch[k * 2] < min) min = ch[k * 2]; if (ch[k * 2 + 1] > max) max = ch[k * 2 + 1]; } min /= 127; max /= 127; }
    out[i * 2] = min; out[i * 2 + 1] = max;
  }
  return out;
}

export function drawWave(ctx: CanvasRenderingContext2D, w: Wave, v: WaveView) {
  const { from, to, x = 0, y = 0, width, height, colour, gain = 1 } = v;
  const count = Math.max(1, Math.round(width * (ctx.getTransform?.().a ?? 1))), px = width / count;
  const channels = w.peaks.channels.length, rows = v.split && channels > 1 ? 2 : 1;
  ctx.fillStyle = colour;
  ctx.strokeStyle = colour;
  for (let r = 0; r < rows; r++) {
    const high = height / rows, mid = y + high * (r + 0.5), scale = (high / 2 - 1) * gain, top = y + high * r, low = top + high;
    const at = (value: number) => Math.max(top, Math.min(low, mid - value * scale));
    // Closer than two pixels a sample there is a line from sample to sample, as the wave runs.
    if (w.buffer && ((to - from) * w.buffer.length) / width < 0.5) {
      const ch = w.buffer.getChannelData(Math.min(r, w.buffer.numberOfChannels - 1)), n = ch.length;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, top, width, high);
      ctx.clip();
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      let pen = false;
      for (let i = Math.max(0, Math.floor(from * n) - 1); i <= Math.min(n - 1, Math.ceil(to * n) + 1); i++) {
        const share = (i / n - from) / (to - from), px2 = x + (v.reverse ? 1 - share : share) * width;
        if (pen) ctx.lineTo(px2, at(ch[i])); else ctx.moveTo(px2, at(ch[i]));
        pen = true;
      }
      ctx.stroke();
      ctx.restore();
      continue;
    }
    const a = columns(w, r, from, to, count), b = rows === 1 && channels > 1 ? columns(w, 1, from, to, count) : null;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      let lo = a[i * 2], hi = a[i * 2 + 1];
      if (Number.isNaN(lo)) continue;
      if (b) { lo = Math.min(lo, b[i * 2]); hi = Math.max(hi, b[i * 2 + 1]); }
      const up = at(hi), down = Math.max(at(lo), up + px);
      ctx.rect(x + (v.reverse ? count - 1 - i : i) * px, up, px, down - up);
    }
    ctx.fill();
  }
}
