// Time-stretching and pitch-shifting with Signalsmith Stretch (MIT), run faster than real time.
import SignalsmithStretch from 'signalsmith-stretch';
import moduleUrl from './stretchWorklet.ts?worker&url';
import type { Leg } from './buffers';

// The library would otherwise run its audio code from a blob, which the Content-Security-Policy in public/_headers forbids.
SignalsmithStretch.moduleUrl = moduleUrl;

/** Where the audio thread cannot start the module, it says nothing at all. */
const ready = <T>(p: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('Time-stretching could not start in this browser.')), 20000); })]).finally(() => clearTimeout(timer));
};

export interface Manner { /** Length of the pieces it works on, in milliseconds. The library's own choice, for a full mix, when missing. */ block?: number; /** Semitones to move the formants by. They follow the pitch when missing. */ formants?: number }
/** Measured with tests/audio/stretch.spec.ts: shorter pieces keep attacks sharper. */
export const VOICE_BLOCK = 60, DRUM_BLOCK = 40;
/** Left to find the pitch by itself, the library now and then takes a wrong one and loses the notes. Any fixed one keeps them, and this one kept the formants nearest over low and high voices. */
const FORMANT_BASE = 150;

/** Seconds it plays before the first leg. It needs sound, or silence, before it can place an attack: one that begins with the file was lost. */
const RUN_UP = 0.2;

export async function stretchBuffer(b: AudioBuffer, wanted: readonly Leg[], semitones: number, { block, formants }: Manner = {}): Promise<AudioBuffer> {
  const first = wanted[0], rate = (first.to - first.from) / (first.end - first.at), pad = Math.round(RUN_UP * rate * b.sampleRate), extra = Math.round(RUN_UP * b.sampleRate);
  const lead = pad / b.sampleRate, late = extra / b.sampleRate;
  const legs = wanted.map((l, i) => ({ from: l.from + (i ? lead : 0), to: l.to + lead, at: l.at + (i ? late : 0), end: l.end + late }));
  const seconds = legs[legs.length - 1].end;
  const ctx = new OfflineAudioContext(b.numberOfChannels, Math.max(1, Math.round(seconds * b.sampleRate)), b.sampleRate);
  const node = await ready(SignalsmithStretch(ctx, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [b.numberOfChannels] }));
  if (block) await node.configure({ blockMs: block, intervalMs: block / 4 });
  await node.addBuffers(Array.from({ length: b.numberOfChannels }, (_, c) => { const x = new Float32Array(pad + b.length); x.set(b.getChannelData(c), pad); return x; }));
  const play = (l: Leg, outputTime: number) => node.schedule({ active: true, outputTime, output: l.at, input: l.from, rate: (l.to - l.from) / (l.end - l.at), semitones, ...(formants === undefined ? {} : { formantCompensation: true, formantBaseHz: FORMANT_BASE, formantSemitones: formants }) });
  await play(legs[0], 0);
  // The library keeps one leg waiting at most: queueing another drops the ones before it. So the render
  // pauses when a leg begins, which is ahead of its sound by the output half of the latency, and queues the next.
  const quantum = 128 / b.sampleRate, ahead = await node.latency() / 2;
  const queue = new Map<number, Leg[]>();
  for (let i = 1; i < legs.length; i++) {
    const at = Math.max(1, Math.floor((legs[i - 1].at - ahead) / quantum) + 2);
    queue.set(at, [...queue.get(at) ?? [], legs[i]]);
  }
  for (const [at, next] of queue) if (at * quantum < seconds) void ctx.suspend(at * quantum).then(async () => {
    try { for (const l of next) await play(l, l.at - 0.0005); } finally { await ctx.resume(); }
  });
  node.connect(ctx.destination);
  const y = await ctx.startRendering(), out = new AudioBuffer({ numberOfChannels: y.numberOfChannels, length: Math.max(1, y.length - extra), sampleRate: y.sampleRate });
  for (let c = 0; c < y.numberOfChannels; c++) out.copyToChannel(y.getChannelData(c).subarray(extra), c);
  return out;
}
