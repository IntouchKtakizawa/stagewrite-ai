// Runs plugins of the Web Audio Modules 2 format as effects. Loaded only when a song has one.
import type { WamNode, WebAudioModule } from '@webaudiomodules/api';
import { SWITCH, type Insert } from '../../state/daw';
import type { FxNode } from '../fx/host';
import { asIs, gang, rest } from '../fx/gang';
import { fillParams } from '../fx/types';
import { pluginOf, type PluginEffect } from './catalogue';
import { PluginDrive } from './drive';
import workletUrl from './hostWorklet.ts?worker&url';

/** Seconds a plugin has to start, so that one that never does cannot hold up a song or an export. */
const PATIENCE = 15;
interface Ready { effect: PluginEffect; module: WebAudioModule; node: WamNode; latency: number; used: boolean }
/** What was made for an effect of a song. A text says why there is nothing. */
const made = new WeakMap<BaseAudioContext, Map<string, Ready | string>>();
const making = new WeakMap<BaseAudioContext, Map<string, Promise<void>>>();
const scopes = new WeakMap<BaseAudioContext, Promise<void>>();

const mapOf = <T>(all: WeakMap<BaseAudioContext, Map<string, T>>, ctx: BaseAudioContext) => { let m = all.get(ctx); if (!m) { m = new Map(); all.set(ctx, m); } return m; };
const keyOf = (i: Insert) => `${i.id} ${i.type}`;
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const valuesFor = (values: Record<string, number>) => Object.fromEntries(Object.entries(values).map(([id, value]) => [id, { id, value, normalized: false }]));

function within<T>(job: Promise<T>, late: (x: T) => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout>, over = false;
  job.then((x) => { if (over) late(x); }, () => {});
  return Promise.race([job, new Promise<never>((_, reject) => { timer = setTimeout(() => { over = true; reject(new Error('It did not start in time')); }, PATIENCE * 1000); })]).finally(() => clearTimeout(timer));
}
function drop(r: Ready) { try { r.node.destroy(); } catch { /* it is gone either way */ } }

async function start(ctx: BaseAudioContext, effect: PluginEffect, i: Insert): Promise<Ready> {
  let scope = scopes.get(ctx);
  if (!scope) { scope = ctx.audioWorklet.addModule(workletUrl); scope.catch(() => scopes.delete(ctx)); scopes.set(ctx, scope); }
  const [plugin] = await Promise.all([effect.plugin.load(), scope]);
  const module = await plugin.createInstance('stagewrite', ctx, i.state), node = module.audioNode;
  // What the song calls a parameter must be one that the plugin has, or its values would go nowhere.
  const info = await node.getParameterInfo(), lost = effect.params.filter((d) => !info[d.id]);
  if (lost.length) throw new Error(`It has no ${lost.map((d) => d.name).join(', ')}`);
  await node.setParameterValues(valuesFor(fillParams(effect.params, i.params)));
  return { effect, module, node, latency: Math.max(0, Math.round(await node.getCompensationDelay()) || 0) / ctx.sampleRate, used: false };
}

/** Make what these effects need. Never rejects: the effect whose plugin fails says so when it is built. */
export async function preparePlugins(ctx: BaseAudioContext, inserts: readonly Insert[]): Promise<void> {
  const ready = mapOf(made, ctx), jobs = mapOf(making, ctx), wanted = new Set(inserts.map(keyOf));
  for (const [key, r] of ready) if (!wanted.has(key) && (typeof r === 'string' || !r.used)) { if (typeof r !== 'string') drop(r); ready.delete(key); }
  await Promise.all(inserts.map((i) => {
    const key = keyOf(i), effect = pluginOf(i.type);
    if (!effect || ready.has(key)) return;
    let job = jobs.get(key);
    if (!job) {
      job = within(start(ctx, effect, i), drop).then((r) => { ready.set(key, r); }, (e) => { ready.set(key, e instanceof Error ? e.message : String(e)); }).finally(() => jobs.delete(key));
      jobs.set(key, job);
    }
    return job;
  }));
}
export const pluginsReady = (ctx: BaseAudioContext, inserts: readonly Insert[]) => inserts.every((i) => !pluginOf(i.type) || made.get(ctx)?.has(keyOf(i)));

export function pluginNode(ctx: BaseAudioContext, i: Insert, failed: (message: string) => void): FxNode | null {
  const ready = mapOf(made, ctx), key = keyOf(i), r = ready.get(key);
  if (r === undefined) return null;
  if (typeof r === 'string') { ready.delete(key); if (i.on) throw new Error(`${pluginOf(i.type)?.name ?? i.type}: ${r}`); return null; }
  r.used = true;
  const { effect, module, node, latency } = r, start = fillParams(effect.params, i.params);
  const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
  const guard = new AudioWorkletNode(ctx, 'sw-plugin-guard', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  input.channelCount = 2; input.channelCountMode = 'explicit';
  dry.gain.value = i.on ? 0 : 1; wet.gain.value = i.on ? 1 : 0;
  if (latency) { const d = ctx.createDelay(Math.max(1, latency)); d.delayTime.value = latency; input.connect(d).connect(dry); } else input.connect(dry);
  input.connect(node).connect(guard).connect(wet).connect(output); dry.connect(output);
  (node as unknown as AudioWorkletNode).onprocessorerror = () => failed('The plugin stopped working');
  guard.port.onmessage = () => failed('The plugin put out a broken signal');

  const drive = new PluginDrive(node as never, () => ctx.currentTime), heldBefore = new Set<string>(), turn = gang(ctx, [[wet.gain, asIs], [dry.gain, rest]], true);
  let on = i.on, now = start, state = i.state, open: Element | null = null;
  return {
    input, output, latency,
    apply(next, held) {
      if (held.has(SWITCH)) heldBefore.add(SWITCH);
      else if (heldBefore.delete(SWITCH) || next.on !== on) { on = next.on; turn.cancelScheduledValues(0); dry.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.005); wet.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.005); }
      const restored = next.state !== undefined && !same(next.state, state);
      if (restored) void node.setState(next.state as never);
      state = next.state;
      const values = fillParams(effect.params, next.params), send: Record<string, number> = {};
      for (const d of effect.params) {
        if (held.has(d.id)) { heldBefore.add(d.id); continue; }
        const freed = heldBefore.delete(d.id);
        if (freed) drive.param(d.id, d.min, d.max, start[d.id]).cancelScheduledValues(0);
        if (freed || restored || values[d.id] !== now[d.id]) send[d.id] = values[d.id];
      }
      now = values;
      if (Object.keys(send).length) void node.setParameterValues(valuesFor(send));
    },
    param(id) { if (id === SWITCH) return turn; const d = effect.params.find((x) => x.id === id); return d ? drive.param(id, d.min, d.max, now[id]) : null; },
    watch: () => () => {},
    // An answer comes back only after everything sent before it has arrived.
    async settle() { drive.flush(); await node.getCompensationDelay(); },
    plugin: {
      async open() { open ??= (await module.createGui()) ?? null; return open; },
      close() { if (open) module.destroyGui(open); open = null; },
      async read() {
        const [values, kept] = await Promise.all([node.getParameterValues(false), node.getState()]);
        const params = Object.fromEntries(effect.params.map((d) => [d.id, values[d.id]?.value ?? now[d.id]]));
        // The plugin has these already, so they are not sent back to it.
        for (const d of effect.params) if (!heldBefore.has(d.id)) now = { ...now, [d.id]: params[d.id] };
        state = kept;
        return { params, state: kept, held: [...heldBefore].filter((id) => id !== SWITCH) };
      },
    },
    dispose() {
      if (open) module.destroyGui(open);
      ready.delete(key); drop(r); guard.port.postMessage('close'); guard.port.onmessage = null;
      for (const n of [input, output, dry, wet, guard]) n.disconnect();
    },
  };
}
