// Moving single notes of a recording. Nothing here touches the page, so it runs in a worker.
import { isNeutral, type TuneNote } from '../../state/daw';
import { listen, pitchCurve, renderNotes, type PitchCurve } from '../fx/kernels/pitch';

/** What the pitch is read from: both sides together, or their difference where they would cancel each other out. */
export function voiceOf(channels: readonly Float32Array[]): Float32Array {
  const [l, r = l] = channels;
  if (l === r) return l;
  const out = new Float32Array(l.length);
  for (let i = 0; i < l.length; i += 128) listen(l.subarray(i, i + 128), r.subarray(i, i + 128), out.subarray(i, i + 128), Math.min(128, l.length - i));
  return out;
}

export const readCurve = (channels: readonly Float32Array[], rate: number, onProgress?: (share: number) => void): PitchCurve => pitchCurve(voiceOf(channels), rate, undefined, undefined, onProgress);

/** Voiced stretches closer together than this are rendered as one, in seconds. */
const NEAR = 0.09;
/** Sound rendered before and after a stretch so that everything has settled. */
const LEAD = 0.15;
/** Where the result takes over from the recording, in seconds before a stretch, and gives way again after it. */
const IN = 0.02, OUT = 0.025, FADE = 0.01;

/** Stretches of voice that hold a moved note, from their first point to their last. */
export function movedRuns(curve: PitchCurve, notes: readonly TuneNote[]): [number, number][] {
  const { points } = curve, moved = notes.filter((n) => !isNeutral(n)).sort((a, b) => a.start - b.start), runs: { a: number; b: number; hit: boolean }[] = [];
  let k = 0;
  for (let i = 0; i < points.length;) {
    if (!points[i].voiced) { i++; continue; }
    let j = i; while (j + 1 < points.length && points[j + 1].voiced) j++;
    while (k < moved.length && moved[k].end <= points[i].time) k++;
    const hit = k < moved.length && moved[k].start <= points[j].time, last = runs.at(-1);
    if (last && points[i].time - points[last.b].time < NEAR) { last.b = j; last.hit ||= hit; } else runs.push({ a: i, b: j, hit });
    i = j + 1;
  }
  return runs.filter((r) => r.hit).map((r) => [r.a, r.b]);
}

/**
 * The recording with its notes moved, formants kept and exactly as long. Only the stretches of voice that hold a moved
 * note are made anew. Everything else is copied, sample for sample.
 */
export function tuneNotes(channels: readonly Float32Array[], curve: PitchCurve, notes: readonly TuneNote[], onProgress?: (share: number) => void): Float32Array<ArrayBuffer>[] {
  const { sampleRate: sr, hop, points } = curve, out = channels.map((c) => Float32Array.from(c)), length = channels[0].length;
  const runs = movedRuns(curve, notes), edits = notes.filter((n) => !isNeutral(n));
  runs.forEach(([a, b], i) => {
    const first = points[a].time, last = points[b].time;
    const from = Math.max(0, Math.floor(((first - LEAD) * sr) / hop) * hop), to = Math.min(length, Math.ceil((last + LEAD) * sr)), shift = from / sr;
    const part = points.filter((p) => p.time >= shift && p.time * sr < to).map((p) => ({ ...p, time: p.time - shift }));
    const mine = edits.filter((n) => n.end > first && n.start <= last).map((n) => ({ start: n.start - shift, end: n.end - shift, shift: n.shift, drift: n.drift, vibrato: n.vibrato }));
    const made = renderNotes(channels.map((c) => c.subarray(from, to)), { ...curve, points: part }, mine);
    const start = Math.round((first - IN) * sr) - from, end = Math.round((last + OUT) * sr) - from, fade = FADE * sr;
    for (let c = 0; c < out.length; c++) for (let k = Math.max(0, start), n = Math.min(to - from, Math.ceil(end + fade)); k < n; k++) {
      const w = Math.min(from + start <= 0 ? 1 : (k - start) / fade, (end + fade - k) / fade, 1);
      if (w > 0) out[c][from + k] = w === 1 ? made[c][k] : out[c][from + k] * (1 - w) + made[c][k] * w;
    }
    onProgress?.((i + 1) / runs.length);
  });
  return out;
}

export type TuneJob = { channels: readonly Float32Array[]; rate: number; curve?: PitchCurve; notes?: readonly TuneNote[] };
export interface TuneAnswer { curve: PitchCurve; channels: Float32Array<ArrayBuffer>[] | null }
/** Find the pitch where it is not known yet, and move the notes if there are any. */
export function perform(job: TuneJob, onProgress?: (share: number) => void): TuneAnswer {
  const curve = job.curve ?? readCurve(job.channels, job.rate, onProgress);
  return { curve, channels: job.notes ? tuneNotes(job.channels, curve, job.notes, onProgress) : null };
}
