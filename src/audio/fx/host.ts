// Puts effects into an audio graph, live or offline.
import { SWITCH, type Insert } from '../../state/daw';
import { onAssets } from '../../state/assets';
import { loadAsset } from '../clips/buffers';
import { KERNELS } from './kernels';
import { asIs, gang, rest } from './gang';
import { NATIVE, type NativeEffect } from './native';
import { fillParams, type KernelEffect } from './types';
import { getQuality } from '../quality';
import { PLUGIN } from '../plugins/catalogue';
import type { Driven } from '../plugins/drive';
import workletUrl from './worklet.ts?worker&url';

export interface FxNode {
  input: AudioNode;
  output: AudioNode;
  /** Seconds. */
  latency: number;
  /** Apply the values, except for parameters in `held`, which automation is moving. */
  apply(i: Insert, held: ReadonlySet<string>): void;
  /** A control of the effect, or its switch. */
  param(id: string): Driven | null;
  /** Where the channel goes in that moves this effect, and whether one does. */
  key?: { input: AudioNode; index: number; use(on: boolean): void };
  /** Resolves once everything asked of it so far has reached the audio thread. An export waits for it. */
  settle?(): Promise<void>;
  /** The window of a hosted plugin, and what the plugin holds now. */
  plugin?: { open(): Promise<Element | null>; close(): void; read(): Promise<{ params: Record<string, number>; state: unknown; /** Moved by automation, so not to be kept. */ held: string[] }> };
  /** Readings of the effect's meter, about thirty a second. */
  watch(fn: (value: number) => void): () => void;
  dispose(): void;
}
// Plugins are loaded only when a song has one, so a song without them pays nothing.
const isPlugin = (i: Insert) => i.type.startsWith(PLUGIN);
let plugins: typeof import('../plugins/host') | null = null;

const kernels = new Map<string, KernelEffect>(KERNELS.map((k) => [k.id, k]));
const natives = new Map<string, NativeEffect>(NATIVE.map((k) => [k.id, k]));
const loading = new WeakMap<BaseAudioContext, Promise<void>>();
const loaded = new WeakSet<BaseAudioContext>();

// Files that effects use, such as impulse responses. Held here for each context, because the shared
// memory of decoded files may drop one between loading it and building the effect. A text instead of a
// sound says why there is none: that is an answer too, and asking again at once would go on for ever.
interface File { sound: AudioBuffer | string; round: number }
const files = new WeakMap<BaseAudioContext, Map<string, File>>();
/** Goes up when files are added, so one that was missing is looked for again. */
let round = 0;
onAssets(() => { round++; });

const fileOf = (i: Insert): string | undefined => (natives.get(i.type)?.asset ? i.asset : undefined);
function fileAt(ctx: BaseAudioContext, id: string): AudioBuffer | string | undefined {
  const f = files.get(ctx)?.get(id);
  return f && (typeof f.sound !== 'string' || f.round === round) ? f.sound : undefined;
}
/** Never rejects: one bad file must not take every other effect with it. The effect that needs it fails when it is built. */
async function loadFiles(ctx: BaseAudioContext, inserts: readonly Insert[]): Promise<void> {
  const wanted = new Set(inserts.map(fileOf).filter((id) => id !== undefined));
  const held = files.get(ctx) ?? new Map<string, File>();
  files.set(ctx, held);
  for (const id of held.keys()) if (!wanted.has(id)) held.delete(id);
  await Promise.all([...wanted].filter((id) => fileAt(ctx, id) === undefined).map(async (id) => {
    const now = round;
    const sound = await loadAsset(id, ctx.sampleRate).then((b) => b ?? 'its audio file is not on this device', () => 'its audio file could not be read');
    held.set(id, { sound, round: now });
  }));
}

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
  if (inserts.some(fileOf)) jobs.push(loadFiles(ctx, inserts));
  const hosted = inserts.filter(isPlugin);
  if (hosted.length) jobs.push(import('../plugins/host').then((m) => { plugins = m; return m.preparePlugins(ctx, hosted); }));
  await Promise.all(jobs);
}
export const fxReady = (ctx: BaseAudioContext, inserts: readonly Insert[]) => (!inserts.some(isPlugin) || (!!plugins && plugins.pluginsReady(ctx, inserts))) && (loaded.has(ctx) || !inserts.some((i) => kernels.has(i.type))) && inserts.every((i) => { const id = fileOf(i); return id === undefined || fileAt(ctx, id) !== undefined; });

/**
 * Null for an effect this version does not have, or while what it needs is loading; the sound then goes
 * straight past its place. Throws when its file is missing, which stops an export.
 */
export function makeFx(ctx: BaseAudioContext, i: Insert, failed: (message: string) => void): FxNode | null {
  const k = kernels.get(i.type);
  if (k) return loaded.has(ctx) ? kernelNode(ctx, k, i, failed) : null;
  const n = natives.get(i.type);
  if (n) {
    const id = fileOf(i), file = id === undefined ? null : fileAt(ctx, id);
    if (file === undefined) return null;
    // Bypassed, it is not heard and nothing is wrong. It is built once it is switched on.
    if (typeof file === 'string') { if (i.on) throw new Error(`${n.name}: ${file}`); return null; }
    return nativeNode(ctx, n, i, file);
  }
  return isPlugin(i) ? plugins?.pluginNode(ctx, i, failed) ?? null : null;
}

function kernelNode(ctx: BaseAudioContext, fx: KernelEffect, i: Insert, failed: (message: string) => void): FxNode {
  // Values go in with the node, so the first block of an export already has them.
  const start = fillParams(fx.params, i.params);
  const node = new AudioWorkletNode(ctx, `sw-${fx.id}`, { numberOfInputs: fx.sidechain ? 2 : 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', parameterData: { ...start, on: i.on ? 1 : 0 }, processorOptions: { light: getQuality().detail === 'light' && !(ctx instanceof OfflineAudioContext) } });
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
      if (held.has(SWITCH)) heldBefore.add(SWITCH);
      else if (heldBefore.delete(SWITCH) || next.on !== on) { const p = params.get('on')!; p.cancelScheduledValues(0); on = next.on; p.value = on ? 1 : 0; }
    },
    param: (id) => (id === SWITCH ? params.get('on')! : id === 'on' || id === 'keyed' ? null : params.get(id) ?? null),
    ...(fx.sidechain && { key: { input: node, index: 1, use: (on: boolean) => { params.get('keyed')!.value = on ? 1 : 0; } } }),
    watch(fn) { watchers.add(fn); if (watchers.size === 1) node.port.postMessage('watch'); return () => { watchers.delete(fn); if (!watchers.size) node.port.postMessage('unwatch'); }; },
    dispose() { node.port.postMessage('close'); node.port.onmessage = null; node.disconnect(); },
  };
}

function nativeNode(ctx: BaseAudioContext, fx: NativeEffect, i: Insert, file: AudioBuffer | null): FxNode {
  const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
  input.channelCount = 2; input.channelCountMode = 'explicit';
  const latency = Math.round(fx.latency?.(ctx.sampleRate) ?? 0) / ctx.sampleRate;
  const parts = fx.build(ctx, fillParams(fx.params, i.params), file);
  dry.gain.value = i.on ? 0 : 1; wet.gain.value = i.on ? 1 : 0;
  if (latency) { const d = ctx.createDelay(1); d.delayTime.value = latency; input.connect(d).connect(dry); } else input.connect(dry);
  input.connect(parts.input); parts.output.connect(wet).connect(output); dry.connect(output);
  let on = i.on, last = i.params;
  const heldBefore = new Set<string>(), turn = gang(ctx, [[wet.gain, asIs], [dry.gain, rest]], true);
  return {
    input, output, latency,
    apply(next, held) {
      if (held.has(SWITCH)) heldBefore.add(SWITCH);
      else if (heldBefore.delete(SWITCH) || next.on !== on) { on = next.on; turn.cancelScheduledValues(0); dry.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.005); wet.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.005); }
      const p = fillParams(fx.params, next.params), moved = parts.automatable ?? {};
      let released = false;
      for (const id of Object.keys(moved)) {
        // What a line moves is left alone, by handing over the value that is there now.
        if (held.has(id)) { heldBefore.add(id); p[id] = moved[id].value; }
        else if (heldBefore.delete(id)) { moved[id].cancelScheduledValues(0); released = true; }
      }
      if (next.params === last && !released) return;
      last = next.params;
      parts.update(p, ctx.currentTime, held);
    },
    param: (id) => (id === SWITCH ? turn : parts.automatable?.[id] ?? null),
    watch: () => () => {},
    dispose() { parts.dispose?.(); for (const n of [input, output, dry, wet, parts.output]) n.disconnect(); },
  };
}
