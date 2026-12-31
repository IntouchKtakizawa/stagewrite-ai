// Time-stretching and pitch-shifting with Signalsmith Stretch (MIT), run faster than real time.
import SignalsmithStretch from 'signalsmith-stretch';
import type { Leg } from './buffers';

export async function stretchBuffer(b: AudioBuffer, legs: readonly Leg[], semitones: number): Promise<AudioBuffer> {
  const seconds = legs[legs.length - 1].end;
  const ctx = new OfflineAudioContext(b.numberOfChannels, Math.max(1, Math.round(seconds * b.sampleRate)), b.sampleRate);
  const node = await SignalsmithStretch(ctx, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [b.numberOfChannels] });
  await node.addBuffers(Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).slice()));
  const play = (l: Leg, outputTime: number) => node.schedule({ active: true, outputTime, output: l.at, input: l.from, rate: (l.to - l.from) / (l.end - l.at), semitones });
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
  return ctx.startRendering();
}
