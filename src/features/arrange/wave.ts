import { peakRange } from '../../audio/clips/peaks';
import { shapedSeconds, warpLegs } from '../../audio/clips/buffers';
import { clipLevel } from '../../audio/clips/play';
import type { TempoMap } from '../../music/tempo';
import type { Peaks } from '../../state/assets';
import type { AudioClip } from '../../state/daw';

/** Turns a second of a clip's processed sound into a share of its file. Reversing happens before stretching. */
export function shareOf(c: AudioClip, fileSeconds: number): (second: number) => number {
  const legs = warpLegs(fileSeconds, c), last = legs[legs.length - 1];
  return (s) => {
    const leg = legs.find((l) => s < l.end) ?? last;
    const src = Math.min(fileSeconds, Math.max(0, leg.from + ((s - leg.at) / Math.max(1e-9, leg.end - leg.at)) * (leg.to - leg.from)));
    return (c.reverse ? fileSeconds - src : src) / fileSeconds;
  };
}

/** Loudest point of the part of the file that a clip plays, before its own gain. */
export function clipPeak(c: AudioClip, peaks: Peaks, fileSeconds: number): number {
  const share = shareOf(c, fileSeconds), a = share(c.offset), b = share(c.offset + (c.loopLength || c.length));
  return Math.max(...peaks.channels.map((_, ch) => { const [lo, hi] = peakRange(peaks, ch, Math.min(a, b), Math.max(a, b)); return Math.max(-lo, hi); }));
}

/**
 * Outline of the part of a clip between two pixels, 0..100 high, with x in pixels from the clip's left edge.
 * Follows the tempo map, looping, reversing, stretching and warping, so what is drawn is what is heard.
 */
export function clipWave(c: AudioClip, peaks: Peaks, fileSeconds: number, tempo: TempoMap, ppt: number, fromPx: number, toPx: number): string {
  if (toPx <= fromPx || !fileSeconds) return '';
  const share = shareOf(c, fileSeconds), shaped = shapedSeconds(fileSeconds, c);
  const step = 1, n = Math.ceil((toPx - fromPx) / step);
  const top: string[] = [], low: string[] = [];
  let before = tempo.between(c.start, c.start + fromPx / ppt);
  for (let i = 0; i < n; i++) {
    const x = fromPx + i * step;
    const after = tempo.between(c.start, c.start + (x + step) / ppt);
    let a = before, b = after;
    before = after;
    if (a >= c.length) break;
    if (c.loopLength) { const r = Math.floor(a / c.loopLength) * c.loopLength; a -= r; b = Math.min(b - r, c.loopLength); }
    a += c.offset; b += c.offset;
    let lo = 0, hi = 0;
    if (a < shaped && b > 0) {
      const s = share(Math.max(0, a)), e = share(Math.min(shaped, b));
      for (let ch = 0; ch < peaks.channels.length; ch++) { const [l, h] = peakRange(peaks, ch, Math.min(s, e), Math.max(s, e)); lo = Math.min(lo, l); hi = Math.max(hi, h); }
    }
    const at = tempo.between(c.start, c.start + x / ppt);
    const g = clipLevel(c, at);
    const h = (v: number) => (50 - Math.max(-1, Math.min(1, v * g)) * 48).toFixed(1);
    top.push(`${x} ${h(Math.max(hi, 0.008))}`); low.push(`${x} ${h(Math.min(lo, -0.008))}`);
  }
  return top.length ? `M${top.join('L')}L${low.reverse().join('L')}Z` : '';
}
