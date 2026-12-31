// Effects built from the browser's own nodes, for work it does far faster than a kernel could.
import { fitResponse, ROOMS, roomResponse } from './rooms';
import { cabFx } from './kernels/guitar';
import type { EffectBase, Params } from './types';

export interface NativeParts {
  input: AudioNode;
  output: AudioNode;
  /** Apply values from now on, except to those in `held`, which automation is moving. Must not click. */
  update(p: Params, time: number, held: ReadonlySet<string>): void;
  /** Parameters that map straight onto an AudioParam, value for value, and so can be automated. */
  automatable?: Record<string, AudioParam>;
  dispose?(): void;
}
export interface NativeEffect extends EffectBase {
  /** Asks for a file of the user, such as an impulse response, and says what it is called. */
  asset?: string;
  build(ctx: BaseAudioContext, p: Params, file: AudioBuffer | null): NativeParts;
}

/** A parameter as a node: it can be automated in its own units, and `scale` turns those into what the graph needs. */
function dial(ctx: BaseAudioContext, value: number, to: AudioParam, scale: number): ConstantSourceNode {
  const c = ctx.createConstantSource(), g = ctx.createGain();
  c.offset.value = value; g.gain.value = scale;
  c.connect(g).connect(to); c.start();
  return c;
}

/** Seconds in which one room takes over from another. */
const SWAP = 0.08;

export const convolutionFx: NativeEffect = {
  id: 'convolution', name: 'Convolution reverb', category: 'Reverb and delay', asset: 'Impulse response',
  about: 'Puts the sound in a real place, from a recording of how that place answers. Without a file it uses one of its own rooms.',
  params: [
    { id: 'room', name: 'Room', min: 0, max: ROOMS.length - 1, def: 2, unit: '', options: ROOMS.map((r) => r.name) },
    { id: 'length', name: 'Longest', min: 0.1, max: 12, def: 3, unit: 's', scale: 'log' },
    { id: 'predelay', name: 'Pre-delay', min: 0, max: 250, def: 0, unit: 'ms' },
    { id: 'lowcut', name: 'Low cut', min: 20, max: 1000, def: 80, unit: 'Hz', scale: 'log' },
    { id: 'highcut', name: 'High cut', min: 1000, max: 20000, def: 14000, unit: 'Hz', scale: 'log' },
    { id: 'mix', name: 'Mix', min: 0, max: 100, def: 20, unit: '%' },
  ],
  presets: [
    { name: 'Close drums', params: { room: 0, length: 0.5, mix: 25 } },
    { name: 'Living room', params: { room: 1, length: 0.8, mix: 18 } },
    { name: 'Vocal plate', params: { room: 5, length: 2, predelay: 25, lowcut: 200, mix: 20 } },
    { name: 'Concert hall', params: { room: 3, length: 3, predelay: 18, mix: 24 } },
    { name: 'Cathedral', params: { room: 4, length: 5, predelay: 30, highcut: 9000, mix: 35 } },
    { name: 'For sending to', params: { mix: 100 } },
  ],
  tail: (p) => p.length + p.predelay / 1000,
  build(ctx, p, file) {
    const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), pre = ctx.createDelay(0.5), lo = ctx.createBiquadFilter(), hi = ctx.createBiquadFilter();
    lo.type = 'highpass'; hi.type = 'lowpass';
    // These two types take Q in decibels.
    lo.Q.value = hi.Q.value = -3.01;
    lo.frequency.value = p.lowcut; hi.frequency.value = p.highcut;
    dry.gain.value = 1; wet.gain.value = 0; pre.delayTime.value = 0;
    const mix = dial(ctx, p.mix, wet.gain, 0.01), late = dial(ctx, p.predelay, pre.delayTime, 0.001), less = ctx.createGain();
    less.gain.value = -0.01; mix.connect(less).connect(dry.gain);
    input.connect(dry).connect(output); input.connect(pre); lo.connect(hi).connect(wet).connect(output);

    const place = (room: number, length: number) => {
      const source = file ? Array.from({ length: file.numberOfChannels }, (_, c) => file.getChannelData(c)) : roomResponse(Math.round(room), ctx.sampleRate);
      const data = fitResponse(source, ctx.sampleRate, length), buffer = ctx.createBuffer(data.length, data[0].length, ctx.sampleRate);
      data.forEach((x, c) => buffer.copyToChannel(x, c));
      const node = ctx.createConvolver(), level = ctx.createGain();
      // The browser's own levelling depends on the length and the rate; ours does not.
      node.normalize = false; node.buffer = buffer;
      pre.connect(node).connect(level).connect(lo);
      return { node, level };
    };
    let now = place(p.room, p.length), room = p.room, length = p.length, timer = 0, going: { place: typeof now; timer: number } | null = null;
    const clear = () => { if (!going) return; clearTimeout(going.timer); pre.disconnect(going.place.node); going.place.node.disconnect(); going.place.level.disconnect(); going = null; };
    const swap = () => {
      clear();
      const old = now, t = ctx.currentTime;
      now = place(room, length);
      now.level.gain.setValueAtTime(0, t); now.level.gain.linearRampToValueAtTime(1, t + SWAP);
      old.level.gain.setValueAtTime(1, t); old.level.gain.linearRampToValueAtTime(0, t + SWAP);
      going = { place: old, timer: setTimeout(clear, 1000) as unknown as number };
    };
    return {
      input, output,
      automatable: { mix: mix.offset, predelay: late.offset, lowcut: lo.frequency, highcut: hi.frequency },
      update(q, time, held) {
        for (const [id, param, value] of [['mix', mix.offset, q.mix], ['predelay', late.offset, q.predelay], ['lowcut', lo.frequency, q.lowcut], ['highcut', hi.frequency, q.highcut]] as const) if (!held.has(id)) param.setTargetAtTime(value, time, 0.02);
        if ((file || q.room === room) && q.length === length) return;
        room = q.room; length = q.length;
        // Working out a room takes a moment, so wait until the knob rests.
        clearTimeout(timer);
        timer = setTimeout(swap, 120) as unknown as number;
      },
      dispose() { clearTimeout(timer); clear(); for (const c of [mix, late]) { c.stop(); c.disconnect(); } for (const x of [input, dry, wet, pre, lo, hi, less, now.node, now.level]) x.disconnect(); },
    };
  },
};

export const NATIVE: readonly NativeEffect[] = [convolutionFx, cabFx];
