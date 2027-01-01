// The other strings of a piano that hum along while the dampers are up. One room of strings for each channel, never
// one for each note: every note that is held by the pedal is sent through it.
const rooms = new WeakMap<AudioNode, AudioNode>();
const replies = new Map<number, AudioBuffer>();

/** What 88 open strings answer to a click: their lower partials, each dying away at its own pace. Calculated, and not a recording. */
function* working(rate: number): Generator<void, AudioBuffer> {
  const n = Math.round(rate * 1.6);
  const b = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: rate });
  const sides = [b.getChannelData(0), b.getChannelData(1)];
  let power = 0;
  for (let key = 21; key <= 88; key++) {
    const f0 = 440 * 2 ** ((key - 69) / 12), side = (key - 54) / 68;
    for (let k = 1; k <= 5; k++) {
      // Strings are stiff, so their partials are a little wide.
      const f = f0 * k * Math.sqrt(1 + 0.0004 * k * k), fall = 3.2 / (1.1 * (f0 / 262) ** -0.35), loud = 1 / (k * (1 + f / 2600));
      if (f > rate * 0.4) break;
      const w = (2 * Math.PI * f) / rate, c = 2 * Math.cos(w), decay = Math.exp(-fall / rate), l = loud * Math.sqrt(0.5 - side * 0.45), r = loud * Math.sqrt(0.5 + side * 0.45);
      // A sine by recurrence: this runs over a few million samples.
      const phase = ((key * 7919 + k * 104729) % 1000) / 1000 * 2 * Math.PI;
      let a = Math.sin(phase - w), s = Math.sin(phase), e = 1;
      for (let i = 0; i < n; i++) { sides[0][i] += s * e * l; sides[1][i] += s * e * r; const next = c * s - a; a = s; s = next; e *= decay; }
    }
    if (key % 4 === 0) yield;
  }
  const late = Math.round(rate * 0.012);
  for (const x of sides) for (let i = 0; i < n; i++) { x[i] *= Math.min(1, i / late) * Math.min(1, (n - i) / (rate * 0.2)); power += x[i] * x[i]; }
  const level = 1 / Math.sqrt(power / 2);
  for (const x of sides) for (let i = 0; i < n; i++) x[i] *= level;
  replies.set(rate, b);
  return b;
}
function replyOf(rate: number): AudioBuffer {
  const have = replies.get(rate);
  if (have) return have;
  const work = working(rate);
  for (;;) { const step = work.next(); if (step.done) return step.value; }
}
const warming = new Map<number, Promise<void>>();
/** Work it out before it is needed, a little at a time, so that neither the first notes nor the page have to wait for it. */
export function warmResonance(rate: number): Promise<void> {
  if (replies.has(rate)) return Promise.resolve();
  let p = warming.get(rate);
  if (!p) warming.set(rate, p = (async () => {
    const work = working(rate);
    while (!replies.has(rate) && !work.next().done) await new Promise((go) => setTimeout(go));
  })().finally(() => warming.delete(rate)));
  return p;
}
export function resonanceFor(ctx: BaseAudioContext, dest: AudioNode): AudioNode {
  let room = rooms.get(dest);
  if (!room) {
    const c = ctx.createConvolver();
    c.normalize = false;
    c.buffer = replyOf(ctx.sampleRate);
    c.connect(dest);
    rooms.set(dest, room = c);
  }
  return room;
}
/** Seconds it goes on after the last note. */
export const RESONANCE_TAIL = 1.6;
