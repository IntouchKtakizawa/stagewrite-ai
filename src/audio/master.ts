// The output chain of songs from StageWrite 3, which has to stay exactly as it was.

export interface ChannelMix {
  gain: number;
  pan: number;
  /** Muted, or not among what is soloed: nothing leaves it, not even sends before the fader. */
  silent?: boolean;
  /** It is not heard, but its sound moves an effect of a channel that is. */
  key?: true;
  /** Buses it still goes to while it is not heard, because they move an effect. */
  only?: readonly string[];
  /** false: heard only through its sends, because a bus it feeds is soloed. */
  dry?: boolean;
}

/** Seconds by which the two compressors delay everything they pass. */
export const MASTER_LATENCY = 0.012;
/**
 * Seconds of silence an export plays into the output chain first. The browser's compressor wakes up some
 * 8 dB too quiet and needs about 0.2 s to settle, which made a drum on the first beat of a file far too weak.
 */
export const WARM_UP = 0.25;
export const warmUp = (ctx: BaseAudioContext): number => ('startRendering' in ctx ? WARM_UP : 0);
const CEILING = 0.97;
const KNEE = 0.8;

/** Straight through up to the knee, then bent so that no input can pass the ceiling. */
function ceilingCurve(range: number): Float32Array<ArrayBuffer> {
  const n = 8193, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * range, a = Math.abs(x);
    out[i] = Math.sign(x) * (a <= KNEE ? a : KNEE + (CEILING - KNEE) * Math.tanh((a - KNEE) / (CEILING - KNEE)));
  }
  return out;
}

/** Output chain: level, gentle glue, limiter, ceiling. Connect `out` to a destination. */
export function buildMaster(ctx: BaseAudioContext, level: number): { input: GainNode; out: AudioNode } {
  const input = ctx.createGain();
  input.gain.value = level;
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -14;
  glue.ratio.value = 3;
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -3;
  limit.knee.value = 0;
  limit.ratio.value = 20;
  limit.attack.value = 0.002;
  limit.release.value = 0.12;
  // A DynamicsCompressor adds make-up gain by itself; take the limiter's back out. The shaper only
  // accepts -1..1, so the signal goes through it scaled down.
  const range = 4;
  const trim = ctx.createGain();
  trim.gain.value = 10 ** (-(0.6 * 3 * (1 - 1 / 20)) / 20) / range;
  const ceiling = ctx.createWaveShaper();
  ceiling.curve = ceilingCurve(range);
  const wait = warmUp(ctx);
  if (wait) {
    // Two channels throughout. Else the browser empties it when the last voice ends and the input turns mono.
    const late = new DelayNode(ctx, { maxDelayTime: wait, delayTime: wait, channelCount: 2, channelCountMode: 'explicit' });
    input.connect(late).connect(glue);
  } else input.connect(glue);
  glue.connect(limit).connect(trim).connect(ceiling);
  return { input, out: ceiling };
}
