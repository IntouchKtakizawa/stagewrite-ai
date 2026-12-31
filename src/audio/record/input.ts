// A microphone or an interface: opening it, watching its level, hearing it, and keeping what it hears.
// One device can feed several tracks. All of them are cut from the same capture, so they stay together to the sample.
import type { CaptureBlock, CaptureOrder } from './capture';
import url from './capture.ts?worker&url';

/** Which inputs of the device to use. Most microphones have one; interfaces number theirs. */
export type InputChannels = 'one' | 'two' | 'stereo';
/** What one track takes from the device. */
export interface Lane { id: string; channels: InputChannels; gain: number }
export interface Gap { /** Seconds after the first sample. */ at: number; seconds: number }
export interface Captured { channels: Float32Array[]; /** Audio clock at the first sample, in seconds. */ from: number; sampleRate: number; /** Seconds the browser failed to deliver, and where. They are silent. */ lost: number; gaps: Gap[] }
export interface Kept { frame: number; channels: Float32Array[]; peak: number }
/** What the browser hands over, which is not always what was asked for. */
export interface Delivered {
  name: string;
  /** Channels that really arrive. */
  channels: number;
  /** The channels are copies of each other. */
  same: boolean;
  /** Sample rate of the device, or null when the browser does not say. */
  rate: number | null;
  /** Processing for calls that stayed on although it was asked to be off. */
  processing: string[];
}

/** At or above this the converter has run out of room. */
export const CLIP_LEVEL = 0.985;
export const db = (v: number) => 20 * Math.log10(Math.max(1e-6, v));
/** The browsers do not promise more than two inputs of one device. */
const ASK_FOR = 2;

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();
const load = (ctx: AudioContext) => {
  let p = loaded.get(ctx);
  if (!p) { p = ctx.audioWorklet.addModule(url); loaded.set(ctx, p); p.catch(() => loaded.delete(ctx)); }
  return p;
};

/** The microphone is there and is not given out: by the site settings, or by the system for the whole browser. */
export function refusal(e: unknown): 'site' | 'system' | null {
  const { name, message } = (e ?? {}) as { name?: string; message?: string };
  if (name !== 'NotAllowedError' && name !== 'SecurityError') return null;
  return /system/i.test(message ?? '') ? 'system' : 'site';
}

/** Why an input could not be opened, in words for the person at the desk. */
/** `chosen` is set when one input was asked for, and not whichever there is. */
export function inputProblem(e: unknown, chosen = true): string {
  const name = (e as { name?: string } | null)?.name;
  if (refusal(e) === 'system') return 'This computer does not let the browser use the microphone.';
  if (refusal(e)) return 'The browser is not allowed to use the microphone.';
  if (name === 'NotFoundError' && !chosen) return 'No microphone was found. Connect one and try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'This input is not connected. Choose another one.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'Another program is using this input, or it stopped answering.';
  if (name === 'NotSupportedError') return 'This input runs at a sample rate that the browser cannot use together with the output. Set both to 48 kHz in the system settings.';
  if (!navigator.mediaDevices?.getUserMedia) return 'This browser cannot record.';
  return 'The input could not be opened.';
}

const PROCESSING: [string, string][] = [['echoCancellation', 'echo cancellation'], ['noiseSuppression', 'noise suppression'], ['autoGainControl', 'automatic gain'], ['voiceIsolation', 'voice isolation']];
/** Processing that the device reports as on. Newer browsers name the kind of echo cancellation instead of saying true. */
export const processingOn = (s: object): string[] => PROCESSING.filter(([k]) => { const v = (s as Record<string, unknown>)[k]; return v === true || (typeof v === 'string' && v !== '' && v !== 'none'); }).map(([, words]) => words);

const places = (c: InputChannels) => (c === 'stereo' ? [0, 1] : [c === 'two' ? 1 : 0]);
/** Loudest sample of a lane, before its gain. */
const loudest = (peaks: readonly number[], c: InputChannels) => Math.max(0, ...places(c).map((i) => peaks[i] ?? 0));
/** The channels of one lane out of those of the device. What does not arrive is silent, not a copy. */
export function laneOf(raw: readonly Float32Array[], channels: InputChannels, from: number, to: number): Float32Array[] {
  const n = raw[0]?.length ?? 0;
  return places(channels).map((i) => {
    const x = raw[i], out = new Float32Array(n);
    if (x) for (let k = 0; k < n; k++) out[k] = x[k] * (from === to ? to : from + ((to - from) * (k + 1)) / n);
    return out;
  });
}

interface Running extends Lane { /** Gain at the end of the last block. */ was: number; level: number; top: number; topIn: number; blocks: Kept[]; past: Kept[]; gainNode: GainNode; merge: ChannelMergerNode | null; heardBy: AudioNode | null }

export class Input {
  readonly ctx: AudioContext;
  private stream: MediaStream;
  private source: MediaStreamAudioSourceNode;
  private pick: ChannelSplitterNode;
  private node: AudioWorkletNode;
  private sink: GainNode;
  private own: boolean;
  private lanes = new Map<string, Running>();
  private flushed: (() => void) | null = null;
  private arrived: (() => void) | null = null;
  private count = 0;
  private same = false;
  /** Seconds to remember while nobody records. */
  private memory = 0;
  /** Told about every block that is kept, for each lane. */
  onBlock: ((lane: string, b: Kept) => void) | null = null;
  onEnded: (() => void) | null = null;
  /** The device went silent without going away, as phones do for a call, or came back. */
  onSilent: ((silent: boolean) => void) | null = null;
  /** The number of channels is not what it was. */
  onChange: (() => void) | null = null;

  private constructor(ctx: AudioContext, stream: MediaStream, own: boolean) {
    this.ctx = ctx; this.stream = stream; this.own = own;
    this.source = ctx.createMediaStreamSource(stream);
    this.pick = ctx.createChannelSplitter(2);
    this.source.connect(this.pick);
    // It is given the channels as they come. Where the browser does not say how many there are, this shows it.
    this.node = new AudioWorkletNode(ctx, 'sw-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCountMode: 'max', channelInterpretation: 'discrete' });
    this.node.port.onmessage = (e: MessageEvent<CaptureBlock | 'flushed'>) => { if (e.data === 'flushed') this.flushed?.(); else this.hear(e.data); };
    // Browsers only run what leads to the output. The path is silent.
    this.sink = ctx.createGain(); this.sink.gain.value = 0;
    this.source.connect(this.node).connect(this.sink).connect(ctx.destination);
    for (const t of stream.getAudioTracks()) {
      t.addEventListener('ended', () => this.onEnded?.());
      t.addEventListener('mute', () => this.onSilent?.(true));
      t.addEventListener('unmute', () => this.onSilent?.(false));
    }
  }

  private hear(b: CaptureBlock) {
    const { count, same } = this;
    this.count = b.peaks.length;
    // Silence is the same everywhere and says nothing.
    if (b.peaks.some((x) => x > 0.001)) this.same = b.same;
    for (const l of this.lanes.values()) {
      const raw = loudest(b.peaks, l.channels), peak = raw * Math.max(l.was, l.gain);
      l.level = Math.max(peak, l.level * 0.7);
      l.top = Math.max(l.top, peak);
      l.topIn = Math.max(l.topIn, raw);
      if (b.channels.length) {
        const kept: Kept = { frame: b.frame, channels: laneOf(b.channels, l.channels, l.was, l.gain), peak };
        if (b.keep) { l.blocks.push(kept); this.onBlock?.(l.id, kept); }
        else if (this.memory) { l.past.push(kept); while (l.past[0].frame < b.frame - this.memory * this.ctx.sampleRate) l.past.shift(); }
      }
      l.was = l.gain;
    }
    if (this.arrived) { this.arrived(); this.arrived = null; }
    else if (count !== this.count || same !== this.same) this.onChange?.();
  }

  /** `stream` replaces the device, for measuring and for tests. */
  static async open(ctx: AudioContext, device: string | null, lanes: readonly Lane[], stream?: MediaStream): Promise<Input> {
    // iPhones route sound to the earpiece and refuse input unless told that the app records.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (!stream && nav.audioSession) try { nav.audioSession.type = 'play-and-record'; } catch { /* unsupported */ }
    // What helps a call spoils music: cancelling echo cuts holes, and automatic gain pumps.
    const s = stream ?? await navigator.mediaDevices.getUserMedia({ audio: {
      ...(device ? { deviceId: { exact: device } } : {}), echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: ASK_FOR }, sampleRate: { ideal: ctx.sampleRate },
    } });
    try {
      await load(ctx);
      const input = new Input(ctx, s, !stream);
      input.use(lanes);
      // How many channels there are is only known once some sound has come in.
      await new Promise<void>((ok) => { input.arrived = ok; setTimeout(ok, 700); });
      input.arrived = null;
      return input;
    } catch (e) { if (!stream) s.getTracks().forEach((t) => t.stop()); throw e; }
  }

  /** Which tracks take what. The device stays open. Not while something is being kept. */
  use(lanes: readonly Lane[]) {
    for (const [id, l] of this.lanes) if (!lanes.some((x) => x.id === id && x.channels === l.channels)) { this.monitor(id, null); l.gainNode.disconnect(); if (l.merge) { this.pick.disconnect(l.merge); l.merge.disconnect(); } else this.pick.disconnect(l.gainNode); this.lanes.delete(id); }
    const next = new Map<string, Running>();
    for (const { id, channels, gain } of lanes) {
      let l = this.lanes.get(id);
      if (l) { if (l.gain !== gain) { l.gain = gain; l.gainNode.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.01); } } else {
        const gainNode = this.ctx.createGain(), merge = channels === 'stereo' ? this.ctx.createChannelMerger(2) : null;
        gainNode.gain.value = gain;
        if (merge) { this.pick.connect(merge, 0, 0); this.pick.connect(merge, 1, 1); merge.connect(gainNode); } else this.pick.connect(gainNode, places(channels)[0]);
        l = { id, channels, gain, was: gain, level: 0, top: 0, topIn: 0, blocks: [], past: [], gainNode, merge, heardBy: null };
      }
      next.set(id, l);
    }
    this.lanes = next;
  }

  get settings(): MediaTrackSettings & { latency?: number } { return this.stream.getAudioTracks()[0]?.getSettings() ?? {}; }
  get name() { return this.stream.getAudioTracks()[0]?.label ?? ''; }
  /** What the browser says about how late the input arrives. Often nothing, which is why it can be measured. */
  get latency() { const l = this.settings.latency; return typeof l === 'number' && l > 0 && l < 1 ? l : 0; }
  get delivered(): Delivered {
    const s = this.settings, seen = this.count || 2;
    // Chrome hands over a single channel twice, so what it says about the device goes before what arrives.
    return { name: this.name, channels: Math.min(s.channelCount ?? seen, seen), same: this.same, rate: s.sampleRate ?? null, processing: processingOn(s) };
  }

  /** Level of a lane after its gain, and whether it was too loud: already at the device, or only by the gain. */
  level(id: string): { level: number; clipped: 'device' | 'gain' | null } {
    const l = this.lanes.get(id);
    return { level: l?.level ?? 0, clipped: !l ? null : l.topIn >= CLIP_LEVEL ? 'device' : l.top >= CLIP_LEVEL ? 'gain' : null };
  }
  clearClip() { for (const l of this.lanes.values()) l.top = l.topIn = 0; }

  /** Hear a lane through a node, or not at all. */
  monitor(id: string, to: AudioNode | null) {
    const l = this.lanes.get(id);
    if (!l || to === l.heardBy) return;
    if (l.heardBy) try { l.gainNode.disconnect(l.heardBy); } catch { /* the channel is gone already */ }
    l.heardBy = to;
    if (to) l.gainNode.connect(to);
  }

  private order(o: CaptureOrder) { this.node.port.postMessage(o); }
  keep() { for (const l of this.lanes.values()) l.blocks = l.past = []; this.clearClip(); this.order('keep'); }
  /** Stop keeping, and join what was kept, for each lane. */
  async take(): Promise<Map<string, Captured>> {
    await new Promise<void>((ok) => { this.flushed = ok; this.order('flush'); setTimeout(ok, 1000); });
    const out = new Map<string, Captured>();
    for (const l of this.lanes.values()) { out.set(l.id, joinBlocks(l.blocks, this.ctx.sampleRate)); l.blocks = []; }
    return out;
  }

  /** Remember the last seconds in memory while nobody records, or 0 to forget them. */
  remember(seconds: number) { this.memory = seconds; this.order(seconds ? 'remember' : 'forget'); if (!seconds) this.forget(); }
  forget() { for (const l of this.lanes.values()) l.past = []; }
  /** What is remembered. It is forgotten with that. */
  past(): Map<string, Captured> {
    const out = new Map([...this.lanes.values()].map((l) => [l.id, joinBlocks(l.past, this.ctx.sampleRate)]));
    this.forget();
    return out;
  }

  close() {
    this.use([]);
    this.order('close');
    this.node.port.onmessage = null;
    for (const n of [this.source, this.pick, this.node, this.sink]) n.disconnect();
    if (this.own) {
      this.stream.getTracks().forEach((t) => t.stop());
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) try { nav.audioSession.type = 'playback'; } catch { /* unsupported */ }
    }
  }
}

/** One stretch of sound out of the blocks. Whatever is missing between them becomes silence, so the rest stays in time. */
export function joinBlocks(blocks: readonly Pick<CaptureBlock, 'frame' | 'channels'>[], sampleRate: number): Captured {
  if (!blocks.length) return { channels: [], from: 0, sampleRate, lost: 0, gaps: [] };
  const first = blocks[0].frame, last = blocks[blocks.length - 1], frames = last.frame + last.channels[0].length - first;
  const channels = Array.from({ length: Math.max(...blocks.map((b) => b.channels.length)) }, () => new Float32Array(frames));
  const gaps: Gap[] = [];
  let next = first;
  for (const b of blocks) {
    b.channels.forEach((c, i) => channels[i].set(c, b.frame - first));
    if (b.frame > next) gaps.push({ at: (next - first) / sampleRate, seconds: (b.frame - next) / sampleRate });
    next = b.frame + b.channels[0].length;
  }
  return { channels, from: first / sampleRate, sampleRate, lost: gaps.reduce((n, g) => n + g.seconds, 0), gaps };
}
/** Seconds of the gaps that fall into the stretches that are heard. Others are of no concern to anybody. */
export const lostIn = (gaps: readonly Gap[], heard: readonly { offset: number; length: number }[]) =>
  gaps.reduce((n, g) => n + heard.reduce((m, c) => m + Math.max(0, Math.min(g.at + g.seconds, c.offset + c.length) - Math.max(g.at, c.offset)), 0), 0);
