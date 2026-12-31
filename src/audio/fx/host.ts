// Puts effects into an audio graph, live or offline.
import type { Insert } from '../../state/daw';
import { readyAsset } from '../clips/buffers';
import { KERNELS } from './kernels';
import { NATIVE, type NativeEffect } from './native';
import { fillParams, type KernelEffect } from './types';
import workletUrl from './worklet.ts?worker&url';

export interface FxNode {
  input: AudioNode;
  output: AudioNode;
  /** Seconds. */
  latency: number;
  /** Apply the values, except for parameters in `held`, which automation is moving. */
  apply(i: Insert, held: ReadonlySet<string>): void;
  param(id: string): AudioParam | null;
  /** Readings of the effect's meter, about thirty a second. */
  watch(fn: (value: number) => void): () => void;
  dispose(): void;
}
/** Makes nodes for effects from elsewhere, such as hosted plugins. Null when it does not know the type or is not ready. */
export type FxHost = (ctx: BaseAudioContext, i: Insert, failed: (message: string) => void) => FxNode | null;
const hosts: { prefix: string; host: FxHost; prepare?: (ctx: BaseAudioContext, inserts: readonly Insert[]) => Promise<void> }[] = [];
export const addFxHost = (prefix: string, host: FxHost, prepare?: (ctx: BaseAudioContext, inserts: readonly Insert[]) => Promise<void>) => { hosts.push({ prefix, host, prepare }); };

const kernels = new Map<string, KernelEffect>(KERNELS.map((k) => [k.id, k]));
const natives = new Map<string, NativeEffect>(NATIVE.map((k) => [k.id, k]));
const loading = new WeakMap<BaseAudioContext, Promise<void>>();
const loaded = new WeakSet<BaseAudioContext>();

/** Load what these effects need. Songs without effects never load any of it. */
export async function prepareFx(ctx: BaseAudioContext, inserts: readonly Insert[]): Promise<void> {
  const jobs: Promise<void>[] = [];
  if (inserts.some((i) => kernels.has(i.type)) && !loaded.has(ctx)) {
    let p = loading.get(ctx);
    if (!p) {
      p = ctx.audioWorklet.addModule(workletUrl).then(() => { loaded.add(ctx); });
      p.catch(() => loading.delete(ctx));
      loading.set(ctx, p);
    }
    jobs.push(p);
  }
  for (const h of hosts) { const mine = inserts.filter((i) => i.type.startsWith(h.prefix)); if (mine.length && h.prepare) jobs.push(h.prepare(ctx, mine)); }
  await Promise.all(jobs);
}
export const fxReady = (ctx: BaseAudioContext, inserts: readonly Insert[]) => loaded.has(ctx) || !inserts.some((i) => kernels.has(i.type));

/** Null for an effect this version does not have; the sound then goes straight past its place. */
export function makeFx(ctx: BaseAudioContext, i: Insert, failed: (message: string) => void): FxNode | null {
  const k = kernels.get(i.type);
  if (k) return loaded.has(ctx) ? kernelNode(ctx, k, i, failed) : null;
  const n = natives.get(i.type);
  if (n) return nativeNode(ctx, n, i);
  return hosts.find((h) => i.type.startsWith(h.prefix))?.host(ctx, i, failed) ?? null;
}

function kernelNode(ctx: BaseAudioContext, fx: KernelEffect, i: Insert, failed: (message: string) => void): FxNode {
  // Values go in with the node, so the first block of an export already has them.
  const start = fillParams(fx.params, i.params);
  const node = new AudioWorkletNode(ctx, `sw-${fx.id}`, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', parameterData: { ...start, on: i.on ? 1 : 0 } });
  const params = node.parameters as unknown as Map<string, AudioParam>;
  const now = new Map(Object.entries(start));
  const watchers = new Set<(v: number) => void>();
  let on = i.on;
  node.port.onmessage = (e: MessageEvent<number | { error: string }>) => { if (typeof e.data === 'number') { const v = e.data; watchers.forEach((w) => w(v)); } else failed(e.data.error); };
  node.onprocessorerror = () => failed('The effect stopped working');
  const heldBefore = new Set<string>();
  return {
    input: node, output: node, latency: Math.round(fx.latency?.(ctx.sampleRate) ?? 0) / ctx.sampleRate,
    apply(next, held) {
      const values = fillParams(fx.params, next.params);
      for (const d of fx.params) {
        const p = params.get(d.id)!;
        if (held.has(d.id)) { heldBefore.add(d.id); continue; }
        if (heldBefore.delete(d.id)) { p.cancelScheduledValues(0); now.delete(d.id); }
        if (now.get(d.id) !== values[d.id]) { p.value = values[d.id]; now.set(d.id, values[d.id]); }
      }
      if (next.on !== on) { on = next.on; params.get('on')!.value = on ? 1 : 0; }
    },
    param: (id) => (id === 'on' ? null : params.get(id) ?? null),
    watch(fn) { watchers.add(fn); if (watchers.size === 1) node.port.postMessage('watch'); return () => { watchers.delete(fn); if (!watchers.size) node.port.postMessage('unwatch'); }; },
    dispose() { node.port.postMessage('close'); node.port.onmessage = null; node.disconnect(); },
  };
}

function nativeNode(ctx: BaseAudioContext, fx: NativeEffect, i: Insert): FxNode {
  const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
  input.channelCount = 2; input.channelCountMode = 'explicit';
  const latency = Math.round(fx.latency?.(ctx.sampleRate) ?? 0) / ctx.sampleRate;
  const parts = fx.build(ctx, fillParams(fx.params, i.params), i.asset ? readyAsset(i.asset, ctx.sampleRate) ?? null : null);
  dry.gain.value = i.on ? 0 : 1; wet.gain.value = i.on ? 1 : 0;
  if (latency) { const d = ctx.createDelay(1); d.delayTime.value = latency; input.connect(d).connect(dry); } else input.connect(dry);
  input.connect(parts.input); parts.output.connect(wet).connect(output); dry.connect(output);
  let on = i.on, last = i.params;
  return {
    input, output, latency,
    apply(next, held) {
      if (next.on !== on) { on = next.on; dry.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.005); wet.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.005); }
      if (next.params === last) return;
      last = next.params;
      const p = fillParams(fx.params, next.params);
      for (const id of held) delete p[id];
      parts.update(p, ctx.currentTime);
    },
    param: (id) => parts.automatable?.[id] ?? null,
    watch: () => () => {},
    dispose() { parts.dispose?.(); for (const n of [input, output, dry, wet, parts.output]) n.disconnect(); },
  };
}
