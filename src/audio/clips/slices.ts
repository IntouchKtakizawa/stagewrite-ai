// Drums at another time without stretching them. The sound is cut at its markers, each piece is laid out whole at
// its own speed, and what it lacks in length is filled from its own tail. Where to cut depends on the markers alone and
// never on the sound, so that several microphones of one drum kit stay in step to the sample.
import type { Leg } from './buffers';

/** Seconds over which one piece gives way to the next. It ends where the next begins, so an attack is never touched. */
const JOINT = 0.003;
/** An attack begins a little before the place that was found for it. A tail stops this many seconds earlier, or it would be struck twice. */
const GUARD = 0.004;
/** Longest part of a tail that goes round to fill a gap, in seconds. */
const TAIL = 0.06;

/** Which part of the file is heard when, for the pieces between the markers. A gap that is filled has no length in the file. */
export const slicedLegs = (cells: readonly Leg[], reverse: boolean): Leg[] => cells.flatMap(({ from, to, at, end }) => {
  const n = Math.min(to - from, end - at), gap = end - at - n > 1e-6;
  return reverse
    ? [...(gap ? [{ from, to: from, at, end: end - n }] : []), { from: to - n, to, at: end - n, end }]
    : [{ from, to: from + n, at, end: at + n }, ...(gap ? [{ from: to, to, at: at + n, end }] : [])];
});

export function sliceSound(channels: readonly Float32Array[], rate: number, cells: readonly Leg[], reverse = false): Float32Array<ArrayBuffer>[] {
  const long = channels[0].length, total = cells[cells.length - 1].end;
  if (reverse) {
    // Backwards a piece belongs to the marker at its end, so all of it is done the other way round.
    const turned = cells.map((c) => ({ from: long / rate - c.to, to: long / rate - c.from, at: total - c.end, end: total - c.at })).reverse();
    return sliceSound(channels.map((x) => x.slice().reverse()), rate, turned).map((x) => x.reverse());
  }
  const length = Math.max(1, Math.round(total * rate)), out = channels.map(() => new Float32Array(length)), joint = Math.round(JOINT * rate), guard = Math.round(GUARD * rate);
  let before = NaN;
  cells.forEach((c, k) => {
    const a = Math.round(c.from * rate), b = Math.min(long, Math.round(c.to * rate)), p = Math.round(c.at * rate), last = k === cells.length - 1, q = last ? length : Math.min(length, Math.round(c.end * rate));
    const need = q - p, whole = b - a >= need, have = Math.max(0, whole ? need : b - a - (last ? 0 : guard)), shift = p - a;
    // A piece that goes on where the one before it stopped needs no joint.
    const fade = shift === before || !k ? 0 : Math.min(joint, p, a);
    before = whole ? shift : NaN;
    const loop = Math.min(Math.round(TAIL * rate), have >> 1);
    let end = 0, earlier = 0;
    for (const x of channels) for (let i = 0; i < loop; i++) { end += x[a + have - 1 - i] ** 2; earlier += x[a + have - loop - 1 - i] ** 2; }
    // The tail goes on dying away as fast as it did.
    const fall = Math.min(0.95, Math.max(0.2, Math.sqrt(end / (earlier || 1))));
    channels.forEach((x, ch) => {
      const y = out[ch];
      for (let i = 0; i < fade; i++) { const w = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / fade); y[p - fade + i] = y[p - fade + i] * (1 - w) + x[a - fade + i] * w; }
      for (let i = 0; i < have && p + i < length; i++) y[p + i] = x[a + i];
      if (loop < 8) return;
      for (let i = have; i < need; i++) { const j = i - have, t = j % (2 * loop); y[p + i] = x[a + (t < loop ? have - 1 - t : have - 2 * loop + t)] * fall ** (j / loop); }
    });
  });
  return out;
}
