// The signal path: channels with their effects, faders and sends, the buses they go through and the
// master. Playback and export build the same one, on different clocks.
//
//   voices ─ entry ┐
//   clips ─────────┴ input ─ effects ─┬─ line ─ fader ─ pan ─┬─ out ─ bus or master
//                                     └─ pre-fader sends     └─ sends
//
// An effect that is blended has its input beside it, as late as the effect is. A channel whose mute is moved by
// a line has one more gain between the effects and all that follows, pre-fader sends included.
//
// Effects may answer late (see `latency`). Every connection is held back until it lines up with the
// latest one that ends in the same place, so parallel paths never smear.
import { pluginOf } from './plugins/catalogue';
import type { AutomationLane, ChannelStrip, Insert, Patch } from '../state/daw';
import { BLEND, EMPTY_STRIP, SWITCH } from '../state/daw';
import { laneRamps, laneSwitches, laneValue } from './automation';
import { effectOf } from './fx/registry';
import type { Driven } from './plugins/drive';
import { fxReady, makeFx, prepareFx, type FxNode } from './fx/host';
import { asIs, gang, rest } from './fx/gang';
import { fromUnit } from './fx/types';
import { liveOf, movable, type Live } from './instruments/automate';
import type { Led } from './instruments/types';
import type { DeskSpec } from './mix';
import { buildMaster, MASTER_LATENCY, warmUp, type ChannelMix } from './master';

interface Wire { send: string | null; pre: boolean; gain: GainNode; delay: DelayNode | null; /** Last level asked for. */ level?: number; /** A line was moving it. */ held?: boolean }
/** An effect beside its own unprocessed input. */
interface Blend { fx: FxNode; input: GainNode; wait: DelayNode | null; dry: GainNode; wet: GainNode; output: GainNode; /** When the input beside it has arrived. */ ready: number; /** Last share asked for, or undefined while a line moves it. */ mix?: number; move: Driven }
/** What lines do with the knobs of an instrument: a signal for each that notes lean on while they sound. */
interface Knob { source: ConstantSourceNode; live: Live; /** Where it stands without a line. */ rest?: number }
interface Channel {
  id: string;
  /** Where the built-in voices go in. */
  entry: AudioNode;
  input: GainNode;
  /** What `input` was last set to: the trim of the channel, below zero when it is turned upside down. */
  level?: number;
  fx: Map<string, FxNode>;
  blends: Map<string, Blend>;
  /** Opened and closed by a line that mutes the channel, and there from the first time it has one. */
  gate: GainNode | null; shut: boolean;
  knobs: Map<string, Knob>;
  /** Order the effects are connected in now, or '' when they are not. */
  chain: string;
  line: GainNode;
  gain: GainNode;
  pan: StereoPannerNode;
  wires: Wire[];
  wiring: string;
  stereo: boolean;
  volumeHeld?: boolean;
  panHeld?: boolean;
  meter?: { nodes: AnalyserNode[]; split: ChannelSplitterNode };
  /** Holds everything back so that a channel that moves an effect here, and is late, can keep up. */
  hold: DelayNode | null;
  /** The last of the effects, and the place where other channels listen. */
  after: AudioNode;
  tap: GainNode | null;
  /** Channels that move effects here, by effect. */
  keys: Map<string, { how: string; fx: FxNode; tap: AudioNode; delay: DelayNode }>;
}
export interface Level { peak: number; left: number; right: number; /** Mean square of each side over the same time. */ powerL: number; powerR: number }
export const NO_LEVEL: Level = { peak: 0, left: 0, right: 0, powerL: 0, powerR: 0 };
/** What a meter looks at when it is not told how far back to look, and the most it can look back, in samples. */
const GLANCE = 1024, REACH = 0.08;

/** Seconds in which a control follows the hand: about the time between two pictures, so that it moves without steps. */
const HAND = 0.02;

const NO_LANES: readonly AutomationLane[] = [];
export const PLAIN: DeskSpec = { strips: {}, buses: [], master: { style: 'classic', volume: 0.9 }, lanes: NO_LANES, stereo: [] };
const MASTER = 'master';
const NOTHING: ReadonlySet<string> = new Set();

export class Desk {
  readonly ctx: BaseAudioContext;
  readonly out: GainNode;
  private spec: DeskSpec = PLAIN;
  private mix: Record<string, ChannelMix> = {};
  private channels = new Map<string, Channel>();
  private sum: GainNode;
  private tail: { input: GainNode; out: AudioNode; style: string } | null = null;
  /** Seconds each channel's sound is late when it leaves its effects. */
  private lateness = new Map<string, number>();
  /** Parameters that lines are moving, by channel. */
  private held = new Map<string, Set<string>>();
  /** Controls that a hand is moving. They follow it, and neither their line nor their place in the song. */
  private hands = new Map<string, Pick<AutomationLane, 'channel' | 'target'> & { value: number }>();
  /** Channels with a knob that a line has taken since anyone asked. Notes that sound there do not lean on it yet. */
  private joining = new Set<string>();
  joined(): Set<string> { const ids = this.joining; this.joining = new Set(); return ids; }
  /** Where the lines have been followed to, for notes that are played by hand. */
  private reached = 0;
  private failed = new Map<string, string>();
  /** Called with the id of an effect that had to be taken out of the path, and why. */
  onFailure: ((insert: string, message: string) => void) | null = null;
  private scope = new Float32Array(0);

  constructor(ctx: BaseAudioContext, spec: DeskSpec = PLAIN, mix: Record<string, ChannelMix> = {}) {
    this.ctx = ctx;
    this.mix = mix;
    this.sum = ctx.createGain();
    this.out = ctx.createGain();
    this.apply(spec);
  }

  private get inserts(): Insert[] { return Object.values(this.spec.strips).flatMap((s) => s.inserts); }
  prepare(spec = this.spec): Promise<void> { return prepareFx(this.ctx, Object.values(spec.strips).flatMap((s) => s.inserts)); }

  /** Seconds everything is late at the output. */
  get latency(): number { return (this.lateness.get(MASTER) ?? 0) + (this.spec.master.style === 'classic' ? MASTER_LATENCY + warmUp(this.ctx) : 0); }

  /** Bring the path in line with a song. Only what differs is touched, so it is cheap while a knob turns. */
  apply(spec: DeskSpec) {
    const old = this.spec;
    this.spec = spec;
    // An effect that failed over its file gets another chance when it is given another one.
    if (this.failed.size) { const files = new Map(Object.values(old.strips).flatMap((s) => s.inserts).map((i) => [i.id, i.asset])); for (const i of this.inserts) if (files.has(i.id) && files.get(i.id) !== i.asset) this.failed.delete(i.id); }
    if (!fxReady(this.ctx, this.inserts)) void this.prepare().then(() => { if (this.spec === spec) this.apply(spec); }, () => { for (const i of this.inserts) this.fail(i.id, 'The effects could not be loaded'); });
    const before = this.held;
    this.held = new Map();
    for (const l of [...this.lanes, ...this.hands.values()]) {
      const set = this.held.get(l.channel) ?? new Set<string>();
      set.add(l.target);
      this.held.set(l.channel, set);
      if (l.target.startsWith('inst:') && !before.get(l.channel)?.has(l.target)) { const patch = spec.patches?.[l.channel]; if (patch && liveOf(patch, l.target.slice(5))) this.joining.add(l.channel); }
    }
    this.measure();
    if (this.tail?.style !== spec.master.style) {
      if (this.tail) { this.tail.input.disconnect(); this.tail.out.disconnect(); }
      if (spec.master.style === 'classic') this.tail = { ...buildMaster(this.ctx, this.masterLevel), style: 'classic' };
      else { const g = this.ctx.createGain(); g.gain.value = this.masterLevel; this.tail = { input: g, out: g, style: 'clean' }; }
      this.tail.out.connect(this.out);
      // No pan on the master: it would turn a song that is all mono down by 3 dB.
      const { gain } = this.channel(MASTER);
      gain.disconnect();
      gain.connect(this.tail.input);
    } else if (old.master.volume !== spec.master.volume || old.lanes !== spec.lanes) this.tail.input.gain.setTargetAtTime(this.masterLevel, this.ctx.currentTime, 0.015);
    for (const b of spec.buses) this.channel(b.id);
    for (const c of this.channels.values()) this.fit(c);
    // How late a plugin is, is only known once it is there.
    if (Object.values(spec.strips).some((s) => s.inserts.some((i) => pluginOf(i.type)))) { this.measure(); for (const c of this.channels.values()) this.fit(c); }
  }
  private get masterLevel() { return this.held.get(MASTER)?.has('volume') ? 1 : this.spec.master.volume; }

  private strip(id: string): ChannelStrip { return this.spec.strips[id] ?? EMPTY_STRIP; }

  /** Work out how late every channel is, from the sources to the master. */
  private measure() {
    const { strips, buses } = this.spec, rate = this.ctx.sampleRate;
    const own = (id: string) => (strips[id]?.inserts ?? []).reduce((n, i) => { const e = effectOf(i.type); return n + (this.failed.has(i.id) ? 0 : e?.latency ? Math.round(e.latency(rate)) / rate : this.node(id, i.id)?.latency ?? 0); }, 0);
    this.lateness = new Map();
    this.arrival = new Map();
    const busIds = new Set(buses.map((b) => b.id)), ids = Object.keys(strips).filter((id) => id !== MASTER);
    const late = (i: Insert, id: string) => { const e = effectOf(i.type); return this.failed.has(i.id) ? 0 : e?.latency ? Math.round(e.latency(rate)) / rate : this.node(id, i.id)?.latency ?? 0; };
    const arrive = (id: string): number => {
      const known = this.arrival.get(id);
      if (known !== undefined) return known;
      this.arrival.set(id, 0);
      let at = 0;
      if (id === MASTER || busIds.has(id)) for (const from of new Set([...ids, ...busIds])) { const s = strips[from] ?? EMPTY_STRIP; if ((busIds.has(s.output) ? s.output : MASTER) === id || s.sends.some((x) => x.bus === id)) at = Math.max(at, leave(from)); }
      // An effect that is moved by another channel waits for it.
      let before = 0;
      for (const i of strips[id]?.inserts ?? []) { if (this.keyOf(id, i)) at = Math.max(at, leave(i.side!) - before); before += late(i, id); }
      this.arrival.set(id, at);
      return at;
    };
    const leave = (id: string): number => { const known = this.lateness.get(id); if (known !== undefined) return known; const v = arrive(id) + own(id); this.lateness.set(id, v); return v; };
    [MASTER, ...busIds, ...ids].forEach(leave);
  }
  private arrival = new Map<string, number>();
  /** The channel that moves an effect, if it is there. */
  private keyOf(channel: string, i: Insert): string | null {
    const { side } = i;
    return side && side !== channel && side !== MASTER && (side in this.mix || this.spec.buses.some((b) => b.id === side)) && effectOf(i.type)?.sidechain ? side : null;
  }

  private channel(id: string): Channel {
    let c = this.channels.get(id);
    if (c) return c;
    const { ctx } = this, make = () => ctx.createGain();
    const input = id === MASTER ? this.sum : make();
    c = { id, entry: input, input, fx: new Map(), blends: new Map(), gate: null, shut: false, knobs: new Map(), chain: '-', line: make(), gain: make(), pan: ctx.createStereoPanner(), wires: [], wiring: '', stereo: false, hold: null, after: input, tap: null, keys: new Map() };
    // A new channel starts at its level; only later changes glide.
    const m = this.mix[id];
    if (m && id !== MASTER) { c.gain.gain.value = m.gain; c.pan.pan.value = m.pan; }
    c.line.connect(c.gain);
    if (id !== MASTER) c.gain.connect(c.pan);
    this.channels.set(id, c);
    this.fit(c);
    return c;
  }

  /** Bring one channel in line with the song. */
  private fit(c: Channel) {
    const { ctx } = this, s = this.strip(c.id), held = this.held.get(c.id) ?? NOTHING;
    const stereo = c.id !== MASTER && (s.inserts.length > 0 || s.sends.some((x) => x.pre) || this.spec.stereo.includes(c.id) || this.spec.buses.some((b) => b.id === c.id));
    const level = (s.invert ? -1 : 1) * 10 ** ((s.trim ?? 0) / 20);
    if (level !== c.level) {
      // Turned while it sounds, it glides there. A new channel begins at it.
      if (c.level === undefined) c.input.gain.value = level; else c.input.gain.setTargetAtTime(level, ctx.currentTime, 0.015);
      c.level = level;
    }
    if (stereo !== c.stereo) {
      c.stereo = stereo;
      c.input.channelCountMode = stereo ? 'explicit' : 'max';
      if (stereo && c.entry === c.input) {
        // The fader's pan makes a mono voice 3 dB quieter on each side. Effects turn mono into stereo,
        // which would undo that, so voices are spread by a panner of their own before them.
        c.entry = ctx.createStereoPanner();
        c.entry.connect(c.input);
      } else if (!stereo && c.entry !== c.input) {
        // As in a song that never had effects here, where voices are mono up to the fader's pan. What
        // still sounds through the panner is made mono again at the level it had before it.
        const mono = ctx.createGain();
        mono.channelCount = 1; mono.channelCountMode = 'explicit'; mono.gain.value = Math.SQRT2;
        c.entry.disconnect();
        c.entry.connect(mono).connect(c.input);
        c.entry = c.input;
      }
    }
    const heldFx = new Map<string, Set<string>>();
    for (const t of held) if (t.startsWith('fx:')) { const [, insert, param] = t.split(':'); heldFx.set(insert, (heldFx.get(insert) ?? new Set()).add(param)); }
    const nodes: { fx: FxNode; blend?: Blend }[] = [], wanted = new Set<string>();
    for (const i of s.inserts) {
      if (this.failed.has(i.id)) continue;
      const key = `${i.id} ${i.type} ${i.asset ?? ''}`;
      let n = c.fx.get(key);
      if (!n) {
        try { n = makeFx(ctx, i, (m) => this.fail(i.id, m)) ?? undefined; } catch (e) { this.fail(i.id, e instanceof Error ? e.message : String(e)); }
        if (!n) continue;
        c.fx.set(key, n);
      }
      const moved = heldFx.get(i.id) ?? NOTHING;
      n.apply(i, moved);
      wanted.add(key);
      nodes.push({ fx: n, blend: this.blend(c, key, n, i.mix ?? 1, moved.has(BLEND)) });
    }
    // Buses and the master are lined up by the wires that lead to them. Other channels wait by themselves.
    const wait = c.id === MASTER || this.spec.buses.some((b) => b.id === c.id) ? 0 : this.arrival.get(c.id) ?? 0;
    const muting = held.has('mute'), gated = (muting || !!c.gate) && c.id !== MASTER, chain = `${wait} ${gated} ${[...wanted].map((k) => (c.blends.has(k) ? `${k} blended` : k)).join('|')}`;
    if (chain !== c.chain) {
      c.chain = chain;
      c.input.disconnect();
      for (const [key, n] of c.fx) { n.output.disconnect(); if (!wanted.has(key)) { n.dispose(); c.fx.delete(key); } }
      for (const [key, b] of c.blends) { b.output.disconnect(); if (!wanted.has(key)) { for (const x of [b.input, b.wait, b.dry, b.wet]) x?.disconnect(); c.blends.delete(key); } }
      c.hold?.disconnect();
      c.hold = wait ? ctx.createDelay(Math.max(1, wait + 0.1)) : null;
      let at: AudioNode = c.input;
      if (c.hold) { c.hold.delayTime.value = wait; at.connect(c.hold); at = c.hold; }
      for (const { fx, blend } of nodes) if (blend) { at.connect(blend.input); fx.output.connect(blend.wet); at = blend.output; } else { at.connect(fx.input); at = fx.output; }
      c.after = at;
      c.gate?.disconnect();
      if (gated) { c.gate ??= ctx.createGain(); at.connect(c.gate); at = c.gate; }
      at.connect(c.line);
      if (c.tap) c.after.connect(c.tap);
      c.wiring = '';
    }
    if (c.volumeHeld !== undefined && c.volumeHeld !== held.has('volume')) this.handOver(c, held.has('volume'));
    c.volumeHeld = held.has('volume');
    if (c.panHeld && !held.has('pan')) { c.pan.pan.cancelScheduledValues(0); c.pan.pan.value = this.mix[c.id]?.pan ?? 0; }
    c.panHeld = held.has('pan');
    // Without its line the gate stays, and is open. To take it out again would be heard.
    if (c.gate && c.shut && !muting) { c.gate.gain.cancelScheduledValues(0); c.gate.gain.setTargetAtTime(1, ctx.currentTime, 0.005); }
    c.shut = muting;
    if (c.id !== MASTER) this.wire(c, s, c.gate ?? c.after, held);
    this.listen(c, s);
    this.restKnobs(c, held);
  }

  /**
   * The input of an effect beside it. It is made when a song first asks for less than all of the effect, and then
   * stays as long as the effect does: taking it out again would be heard, and all the way up it changes nothing.
   */
  private blend(c: Channel, key: string, fx: FxNode, mix: number, moved: boolean): Blend | undefined {
    const { ctx } = this, now = ctx.currentTime;
    let b = c.blends.get(key);
    // An effect that was made anew is not the one that this stands around.
    if (b && b.fx !== fx) { for (const x of [b.input, b.wait, b.dry, b.wet, b.output]) x?.disconnect(); c.blends.delete(key); c.chain = '-'; b = undefined; }
    if (!b) {
      if (mix >= 1 && !moved) return undefined;
      const [input, dry, wet, output] = [0, 0, 0, 0].map(() => ctx.createGain());
      input.channelCount = 2; input.channelCountMode = 'explicit';
      input.connect(fx.input);
      const wait = fx.latency ? ctx.createDelay(Math.max(1, fx.latency + 0.1)) : null;
      if (wait) { wait.delayTime.value = fx.latency; input.connect(wait).connect(dry); } else input.connect(dry);
      dry.connect(output); wet.connect(output);
      // An effect that is heard already goes on as it was until its input has come through the wait.
      const heard = c.chain.includes(key), start = heard || moved ? 1 : mix;
      dry.gain.value = 1 - start; wet.gain.value = start;
      c.blends.set(key, b = { fx, input, wait, dry, wet, output, ready: heard ? now + fx.latency : 0, mix: moved ? undefined : start, move: gang(ctx, [[wet.gain, asIs], [dry.gain, rest]]) });
    }
    if (moved) { b.mix = undefined; return b; }
    if (b.mix === mix) return b;
    if (b.mix === undefined) b.move.cancelScheduledValues(0);
    b.mix = mix;
    // A glide that is to begin now has begun by the time it is worked out, and would leap to where it should be.
    const at = Math.max(now + 0.01, b.ready);
    b.wet.gain.setTargetAtTime(mix, at, 0.015); b.dry.gain.setTargetAtTime(1 - mix, at, 0.015);
    return b;
  }

  /**
   * From the fader to the line, or back. One takes over the level that the other had, so that nothing is
   * heard of it; both at once would be a gap, and neither a burst at full level.
   */
  private handOver(c: Channel, toLine: boolean) {
    const line = c.line.gain, fader = c.id === MASTER ? this.tail?.input.gain : c.gain.gain;
    if (!fader) return;
    const level = line.value * fader.value, silent = c.id !== MASTER && this.mix[c.id]?.silent, now = this.ctx.currentTime;
    line.cancelScheduledValues(0); fader.cancelScheduledValues(0);
    line.value = toLine && !silent ? level : 1;
    fader.value = silent ? 0 : toLine ? 1 : level;
    if (!toLine) fader.setTargetAtTime(c.id === MASTER ? this.masterLevel : this.faderOf(c.id, this.mix[c.id]), now, 0.015);
  }
  /** Where the fader of a channel stands. While a hand moves the line instead, it only switches the channel on and off. */
  private faderOf(id: string, m: ChannelMix | undefined): number { return !m || m.silent ? 0 : this.hands.has(`${id} volume`) ? 1 : m.gain; }

  /** Let other channels move the effects of this one. */
  private listen(c: Channel, s: ChannelStrip) {
    const { ctx } = this, there = new Set<string>();
    let at = this.arrival.get(c.id) ?? 0;
    for (const i of s.inserts) {
      const fx = this.failed.has(i.id) ? undefined : c.fx.get(`${i.id} ${i.type} ${i.asset ?? ''}`), from = fx?.key && this.keyOf(c.id, i);
      if (fx?.key && from) {
        there.add(i.id);
        const source = this.channel(from), tap = source.tap ??= ctx.createGain(), wait = Math.max(0, at - (this.lateness.get(from) ?? 0)), how = `${from} ${wait}`, was = c.keys.get(i.id);
        if (was?.how !== how || was.fx !== fx || was.tap !== tap) {
          if (was) { was.tap.disconnect(was.delay); was.delay.disconnect(); }
          source.after.connect(tap);
          const delay = ctx.createDelay(Math.max(1, wait + 0.1));
          delay.delayTime.value = wait;
          tap.connect(delay);
          delay.connect(fx.key.input, 0, fx.key.index);
          fx.key.use(true);
          c.keys.set(i.id, { how, fx, tap, delay });
        }
      }
      at += fx?.latency ?? 0;
    }
    for (const [id, k] of c.keys) if (!there.has(id)) { k.tap.disconnect(k.delay); k.delay.disconnect(); k.fx.key?.use(false); c.keys.delete(id); }
  }

  /** Connect a channel to where it goes, with the delays that keep everything together. */
  private wire(c: Channel, s: ChannelStrip, afterFx: AudioNode, held: ReadonlySet<string>) {
    const { ctx } = this, buses = new Set(this.spec.buses.map((b) => b.id));
    const to = buses.has(s.output) ? s.output : MASTER;
    const wait = (id: string) => Math.max(0, (this.arrival.get(id) ?? 0) - (this.lateness.get(c.id) ?? 0));
    const sends = s.sends.filter((x) => buses.has(x.bus) && x.bus !== c.id);
    const wiring = JSON.stringify([to, wait(to), sends.map((x) => [x.bus, x.pre, wait(x.bus)])]);
    const m = this.mix[c.id];
    const levelOf = (w: Wire) => (m?.only && !m.only.includes(w.send ?? to) ? 0 : w.send === null ? (m?.dry === false ? 0 : 1) : w.pre && m?.silent ? 0 : sends.find((x) => x.bus === w.send)?.level ?? 0);
    if (wiring !== c.wiring) {
      c.wiring = wiring;
      for (const w of c.wires) { w.gain.disconnect(); w.delay?.disconnect(); }
      // The effects' output also feeds the fader; only the wires are taken off it.
      for (const w of c.wires) if (w.pre) try { afterFx.disconnect(w.gain); } catch { /* it was connected to effects that are gone */ }
      c.pan.disconnect();
      if (c.meter) c.pan.connect(c.meter.split);
      const wire = (from: AudioNode, dest: string, send: string | null, pre: boolean): Wire => {
        const w: Wire = { send, pre, gain: ctx.createGain(), delay: null, held: held.has(`send:${send}`) }, seconds = wait(dest);
        w.gain.gain.value = levelOf(w);
        from.connect(w.gain);
        if (seconds > 0) { w.delay = ctx.createDelay(Math.max(1, seconds + 0.1)); w.delay.delayTime.value = seconds; w.gain.connect(w.delay); }
        (w.delay ?? w.gain).connect(this.channel(dest).input);
        return w;
      };
      c.wires = [wire(c.pan, to, null, false), ...sends.map((x) => wire(x.pre ? afterFx : c.pan, x.bus, x.bus, x.pre))];
      return;
    }
    for (const w of c.wires) if (!held.has(`send:${w.send}`)) { const v = levelOf(w); if (w.held) { w.held = false; w.gain.gain.cancelScheduledValues(0); } if (w.level !== v) { if (w.level !== undefined || w.gain.gain.value !== v) w.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.015); w.level = v; } } else { w.level = undefined; w.held = true; }
  }

  private fail(insert: string, message: string) {
    if (this.failed.has(insert)) return;
    this.failed.set(insert, message);
    this.onFailure?.(insert, message);
    // Not from inside `fit`, which may be running now.
    queueMicrotask(() => this.apply(this.spec));
  }
  /** Why an effect was taken out of the path, if it was. */
  failureOf(insert: string): string | undefined { return this.failed.get(insert); }
  /** Give effects that failed another chance. */
  retry() { if (!this.failed.size) return; this.failed.clear(); this.apply(this.spec); }

  setMix(mix: Record<string, ChannelMix>) {
    const old = this.mix;
    this.mix = { ...old, ...mix };
    const t = this.ctx.currentTime;
    for (const [id, m] of Object.entries(mix)) {
      const c = this.channels.get(id), was = old[id];
      if (!c || (was && was.gain === m.gain && was.pan === m.pan && was.silent === m.silent && was.dry === m.dry && `${was.only}` === `${m.only}`)) continue;
      c.gain.gain.setTargetAtTime(this.faderOf(id, m), t, 0.015);
      if (!c.panHeld) c.pan.pan.setTargetAtTime(m.pan, t, 0.015);
      if (was?.silent !== m.silent || was?.dry !== m.dry || `${was?.only}` !== `${m.only}`) this.fit(c);
    }
  }
  levelOf(id: string): ChannelMix | undefined { return this.mix[id]; }

  /** Where the built-in voices of a channel go in. */
  voices(id: string): AudioNode { return this.channel(id).entry; }
  /** Where stereo sound goes in: recordings and samples of the user. */
  stereo(id: string): AudioNode { return this.channel(id).input; }

  /** Forget channels of deleted tracks. Call while nothing is sounding. */
  prune(keep: Record<string, ChannelMix>) {
    for (const [id, c] of this.channels) if (id !== MASTER && !(id in keep)) {
      for (const n of [c.entry, c.input, c.line, c.gain, c.pan]) n.disconnect();
      for (const w of c.wires) { w.gain.disconnect(); w.delay?.disconnect(); }
      // Channels that stay let go of it first: a connection that is gone cannot be taken apart again.
      for (const o of this.channels.values()) for (const [insert, k] of o.keys) if (o !== c && k.tap === c.tap) { k.tap.disconnect(k.delay); k.delay.disconnect(); k.fx.key?.use(false); o.keys.delete(insert); }
      c.hold?.disconnect(); c.tap?.disconnect(); c.gate?.disconnect();
      for (const b of c.blends.values()) for (const n of [b.input, b.wait, b.dry, b.wet, b.output]) n?.disconnect();
      for (const k of c.knobs.values()) { k.source.stop(); k.source.disconnect(); }
      for (const k of c.keys.values()) { try { k.tap.disconnect(k.delay); } catch { /* the other channel went first */ } k.delay.disconnect(); }
      for (const n of c.fx.values()) n.dispose();
      this.channels.delete(id);
      delete this.mix[id];
    }
  }

  // ---------- meters ----------

  /**
   * Level after the fader and pan, 0..1 and above when it is too loud, over the last `seconds`. A meter is
   * only attached once somebody looks, and `unmeter` takes it off again.
   */
  level(id: string, seconds = 0): Level {
    const c = this.channels.get(id), rate = this.ctx.sampleRate;
    if (!c) return NO_LEVEL;
    if (!c.meter) {
      const split = this.ctx.createChannelSplitter(2);
      split.channelCount = 2; split.channelCountMode = 'explicit';
      const nodes = [0, 1].map((ch) => { const a = this.ctx.createAnalyser(); a.fftSize = Math.max(GLANCE, 2 ** Math.ceil(Math.log2(REACH * rate))); split.connect(a, ch); return a; });
      (id === MASTER ? this.out : c.pan).connect(split);
      c.meter = { nodes, split };
    }
    const size = c.meter.nodes[0].fftSize, from = size - Math.min(size, seconds > 0 ? Math.ceil(seconds * rate) : GLANCE);
    if (this.scope.length !== size) this.scope = new Float32Array(size);
    const [l, r] = c.meter.nodes.map((a) => {
      a.getFloatTimeDomainData(this.scope);
      let peak = 0, sum = 0;
      for (let i = from; i < size; i++) { const x = this.scope[i], v = x < 0 ? -x : x; if (v > peak) peak = v; sum += x * x; }
      return { peak, power: sum / (size - from) };
    });
    return { peak: Math.max(l.peak, r.peak), left: l.peak, right: r.peak, powerL: l.power, powerR: r.power };
  }
  /** Take the meter off a channel that nobody looks at any more. */
  unmeter(id: string) {
    const c = this.channels.get(id);
    if (!c?.meter) return;
    (id === MASTER ? this.out : c.pan).disconnect(c.meter.split);
    c.meter.split.disconnect();
    c.meter = undefined;
  }
  /** Channels that have a meter on them now. */
  get metered(): string[] { return [...this.channels.values()].filter((c) => c.meter).map((c) => c.id); }
  /** Follow the meter of an effect. */
  watch(channel: string, insert: string, fn: (v: number) => void): () => void { return this.node(channel, insert)?.watch(fn) ?? (() => {}); }
  node(channel: string, insert: string): FxNode | undefined { const c = this.channels.get(channel); return c && [...c.fx].find(([k]) => k.startsWith(`${insert} `))?.[1]; }

  // ---------- automation ----------

  /** The parameter a line moves, and how its 0..1 is turned into the parameter's own values. */
  private target(l: Pick<AutomationLane, 'channel' | 'target'>): { param: Driven; value: (v: number) => number; bent: boolean; /** It only knows on and off. */ turns?: true } | null {
    if (l.target === 'volume') return { param: this.channel(l.channel).line.gain, value: (v) => v, bent: false };
    const c = this.channel(l.channel);
    if (l.target === 'pan') return l.channel === MASTER ? null : { param: c.pan.pan, value: (v) => v * 2 - 1, bent: false };
    if (l.target.startsWith('send:')) { const w = c.wires.find((x) => x.send === l.target.slice(5)); return w ? { param: w.gain.gain, value: (v) => v, bent: false } : null; }
    if (l.target === 'mute') return c.gate && { param: gang(this.ctx, [[c.gate.gain, asIs]], true), value: (v) => (v >= 0.5 ? 0 : 1), bent: false, turns: true };
    if (l.target.startsWith('inst:')) {
      const id = l.target.slice(5), d = movable(this.spec.patches?.[l.channel]).find((x) => x.id === id), k = d && this.knob(c, id);
      return k ? { param: k.source.offset, value: (v) => k.live.value(fromUnit(d, v)), bent: !k.live.even } : null;
    }
    if (!l.target.startsWith('fx:')) return null;
    const [, insert, id] = l.target.split(':');
    if (id === BLEND) { const b = [...c.blends].find(([k]) => k.startsWith(`${insert} `))?.[1]; return b ? { param: b.move, value: (v) => v, bent: false } : null; }
    if (id === SWITCH) { const param = this.node(l.channel, insert)?.param(SWITCH); return param ? { param, value: (v) => (v >= 0.5 ? 1 : 0), bent: false, turns: true } : null; }
    const def = effectOf(this.strip(l.channel).inserts.find((i) => i.id === insert)?.type ?? '')?.params.find((d) => d.id === id), param = this.node(l.channel, insert)?.param(id);
    return param ? { param, value: def ? (v) => fromUnit(def, v) : (v) => param.minValue + v * (param.maxValue - param.minValue), bent: def?.scale === 'log' } : null;
  }
  private inHand(l: Pick<AutomationLane, 'channel' | 'target'>) { return this.hands.has(`${l.channel} ${l.target}`); }
  /** A hand moves a control to a value, 0..1 as lines are kept. The control stays there until `letGo`. */
  hold(channel: string, target: string, value: number) {
    const key = `${channel} ${target}`;
    const was = this.hands.get(key);
    if (was) was.value = value; else { this.hands.set(key, { channel, target, value }); this.apply(this.spec); }
    const t = this.target({ channel, target });
    if (!t) return;
    const now = this.ctx.currentTime, from = t.param.value;
    t.param.cancelScheduledValues(now);
    t.param.setValueAtTime(from, now);
    t.param.linearRampToValueAtTime(t.value(value), now + HAND);
  }
  /** The control goes back to its place in the song. One that has a line waits there for `prime`. */
  letGo(channel: string, target: string) { if (this.hands.delete(`${channel} ${target}`)) this.apply(this.spec); }

  private get lanes() { return this.spec.lanes.filter((l) => l.on && l.points.length); }

  /** Put every automated parameter where its line is at `tick`, from `time` on. */
  prime(tick: number, time: number) {
    this.reached = tick;
    for (const l of this.lanes) { if (this.inHand(l)) continue; const t = this.target(l); if (!t) continue; t.param.cancelScheduledValues(time); t.param.setValueAtTime(t.value(laneValue(l, tick)), time); }
  }
  /** Follow the lines from one place to the next. Stretches must be given in order and without gaps. */
  automate(from: number, to: number, timeOf: (tick: number) => number) {
    this.reached = to;
    // A line that is straight on the bars is bent in time where the tempo changes. Only the lines that were new
    // with instruments and blends are bent with it, so that the songs made before sound as they did.
    const span = timeOf(to) - timeOf(from), uneven = [0.25, 0.5, 0.75].some((x) => Math.abs(timeOf(from + (to - from) * x) - timeOf(from) - span * x) > 1e-6);
    for (const l of this.lanes) {
      const t = this.inHand(l) ? null : this.target(l);
      if (t?.turns) for (const s of laneSwitches(l, from, to)) t.param.setValueAtTime(t.value(s.on ? 1 : 0), Math.max(0, timeOf(s.tick)));
      else if (t) for (const r of laneRamps(l, from, to, t.bent || (uneven && /^inst:|:~mix$/.test(l.target)))) { const v = t.value(r.value), at = Math.max(0, timeOf(r.tick)); if (r.jump) t.param.setValueAtTime(v, at); else t.param.linearRampToValueAtTime(v, at); }
    }
  }

  /** The signal of a knob that moves notes while they sound. Null for one that is read where a note begins. */
  private knob(c: Channel, id: string): Knob | null {
    const patch = this.spec.patches?.[c.id], live = patch && liveOf(patch, id);
    if (!live) return null;
    let k = c.knobs.get(id);
    if (!k) {
      const source = this.ctx.createConstantSource();
      c.knobs.set(id, k = { source, live });
      source.offset.value = live.value(this.standing(patch, id));
      source.start();
    }
    k.live = live;
    return k;
  }
  private standing(patch: Patch, id: string): number { return (patch.type === 'pads' ? undefined : patch.params[id]) ?? movable(patch).find((d) => d.id === id)?.def ?? 0; }
  /** Notes that lean on a knob whose line was taken away go where the knob itself stands. */
  private restKnobs(c: Channel, held: ReadonlySet<string>) {
    const patch = this.spec.patches?.[c.id];
    for (const [id, k] of c.knobs) {
      if (held.has(`inst:${id}`)) { k.rest = undefined; continue; }
      // Another instrument may not have this knob. Notes of the last one that still sound then keep what they have.
      const own = patch && movable(patch).some((d) => d.id === id) ? k.live.value(this.standing(patch, id)) : NaN, to = Number.isFinite(own) ? own : k.rest ?? k.source.offset.value;
      if (k.rest === to) continue;
      if (k.rest === undefined) k.source.offset.cancelScheduledValues(0);
      k.source.offset.setTargetAtTime(to, this.ctx.currentTime, 0.015);
      k.rest = to;
    }
  }
  /**
   * An instrument as the lines of its channel have it for a note that begins at `tick`, or for one played by hand
   * now, and the knobs that the note follows from then on. Null when no line has anything to do with it.
   */
  played(channel: string, patch: Patch, tick = this.reached): { patch: Patch; led: Led } | null {
    const held = this.held.get(channel);
    if (!held || patch.type === 'pads') return null;
    const params: Record<string, number> = {}, ids = new Set<string>(), c = this.channel(channel);
    for (const target of held) if (target.startsWith('inst:')) {
      const id = target.slice(5), d = movable(patch).find((x) => x.id === id);
      if (!d) continue;
      if (this.knob(c, id)) {
        ids.add(id);
        // All of the level comes from the line. Parts of an instrument add their own to it.
        if (id === 'gain') params.gain = 0;
        continue;
      }
      const hand = this.hands.get(`${channel} ${target}`), l = this.lanes.find((x) => x.channel === channel && x.target === target);
      if (hand || l) params[id] = fromUnit(d, hand ? hand.value : laneValue(l!, tick));
    }
    return ids.size || Object.keys(params).length ? { patch: { ...patch, params: { ...patch.params, ...params } }, led: { ids, signal: (id) => c.knobs.get(id)!.source } } : null;
  }

  /** Resolves once the audio thread has everything that hosted plugins were told. */
  async settle() { await Promise.all([...this.channels.values()].flatMap((c) => [...c.fx.values()].map((n) => n.settle?.()))); }

  dispose() { for (const c of this.channels.values()) { for (const n of c.fx.values()) n.dispose(); for (const k of c.knobs.values()) k.source.stop(); } }
}
