// A short way from the input to the ears: past the late effects of the track, past the delays that keep the mix
// together and past the master. Only what is heard while playing. Recordings, playback and exports never use it.
import type { Insert } from '../../state/daw';
import { makeFx, type FxNode } from '../fx/host';
import { effectOf } from '../fx/registry';
import { pluginOf } from '../plugins/catalogue';

/** Effects that answer later than this many seconds are left out. */
export const LOW_DELAY = 0.003;
const late = (i: Insert, rate: number) => (effectOf(i.type)?.latency?.(rate) ?? 0) / rate;

/** Which effects of a track are heard on the short way. How late a hosted plugin is cannot be told beforehand. */
export function shortChain(inserts: readonly Insert[], rate: number): { kept: Insert[]; skipped: Insert[]; seconds: number } {
  const on = inserts.filter((i) => i.on), kept = on.filter((i) => effectOf(i.type) && !pluginOf(i.type) && late(i, rate) <= LOW_DELAY);
  return { kept, skipped: on.filter((i) => !kept.includes(i)), seconds: kept.reduce((n, i) => n + Math.round(late(i, rate) * rate) / rate, 0) };
}

export interface Heard { inserts: readonly Insert[]; /** Before the effects, below zero when it is turned upside down. */ trim: number; gain: number; pan: number; /** Buses that it is sent to, such as a reverb. */ sends: { to: AudioNode; level: number; pre: boolean }[] }
const NONE: ReadonlySet<string> = new Set();

export class MonitorPath {
  readonly input: GainNode;
  private ctx: AudioContext;
  private fader: GainNode;
  private pan: StereoPannerNode;
  private fx = new Map<string, FxNode>();
  private broken = new Set<string>();
  private chain = '-';
  private end: AudioNode;
  private sends: { node: GainNode; from: AudioNode }[] = [];
  private wiring: unknown[] = [];

  constructor(ctx: AudioContext, out: AudioNode) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    // A single microphone is heard in the middle at the level that its recording has on the track.
    this.input.channelCount = 2; this.input.channelCountMode = 'explicit';
    this.fader = ctx.createGain(); this.fader.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.end = this.input;
    this.fader.connect(this.pan).connect(out);
  }

  apply(h: Heard) {
    const { ctx } = this, now = ctx.currentTime, inserts = h.inserts.filter((i) => !this.broken.has(i.id));
    const wanted = new Map<string, FxNode>();
    for (const i of inserts) {
      const key = `${i.id} ${i.type} ${i.asset ?? ''}`;
      let n = this.fx.get(key);
      if (!n) try { n = makeFx(ctx, i, () => { this.broken.add(i.id); this.apply({ ...h }); }) ?? undefined; } catch { this.broken.add(i.id); }
      if (!n) continue;
      n.apply(i, NONE);
      wanted.set(key, n);
    }
    const chain = [...wanted.keys()].join('|');
    if (chain !== this.chain) {
      this.chain = chain;
      this.input.disconnect();
      for (const [key, n] of this.fx) { n.output.disconnect(); if (wanted.get(key) !== n) n.dispose(); }
      this.fx = wanted;
      let at: AudioNode = this.input;
      for (const n of wanted.values()) { at.connect(n.input); at = n.output; }
      at.connect(this.fader);
      this.end = at;
      this.wiring = [];
    }
    const wiring = h.sends.flatMap((s) => [s.to, s.pre]);
    if (!this.wiring.length || wiring.length !== this.wiring.length || wiring.some((x, i) => x !== this.wiring[i])) {
      for (const s of this.sends) { try { s.from.disconnect(s.node); } catch { /* the effects it came from are gone */ } s.node.disconnect(); }
      this.sends = h.sends.map((s) => { const node = ctx.createGain(), from = s.pre ? this.end : this.pan; node.gain.value = 0; from.connect(node).connect(s.to); return { node, from }; });
      this.wiring = wiring;
    }
    this.input.gain.setTargetAtTime(h.trim, now, 0.015);
    this.fader.gain.setTargetAtTime(h.gain, now, 0.015);
    this.pan.pan.setTargetAtTime(h.pan, now, 0.015);
    h.sends.forEach((s, i) => this.sends[i].node.gain.setTargetAtTime(s.level, now, 0.015));
  }

  dispose() {
    for (const n of [this.input, this.fader, this.pan, ...this.sends.map((s) => s.node)]) n.disconnect();
    for (const n of this.fx.values()) n.dispose();
    this.fx.clear();
  }
}
