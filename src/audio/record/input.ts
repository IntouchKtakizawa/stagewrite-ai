// A microphone or an interface: opening it, watching its level, hearing it, and keeping what it hears.
import type { CaptureBlock } from './capture';
import url from './capture.ts?worker&url';

/** Which inputs of the device to use. Most microphones have one; interfaces number theirs. */
export type InputChannels = 'one' | 'two' | 'stereo';
export interface InputOptions { device: string | null; channels: InputChannels; gain: number }
export interface Captured { channels: Float32Array[]; /** Audio clock at the first sample, in seconds. */ from: number; sampleRate: number; /** Seconds the browser failed to deliver. They are silent. */ lost: number }

/** At or above this the converter has run out of room. */
export const CLIP_LEVEL = 0.985;

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();
const load = (ctx: AudioContext) => {
  let p = loaded.get(ctx);
  if (!p) { p = ctx.audioWorklet.addModule(url); loaded.set(ctx, p); p.catch(() => loaded.delete(ctx)); }
  return p;
};

/** Why an input could not be opened, in words for the person at the desk. */
export function inputProblem(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The browser is not allowed to use the microphone. Allow it in the site settings, next to the address, and try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'This input is not connected. Choose another one.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'Another program is using this input, or it stopped answering.';
  if (name === 'NotSupportedError') return 'This input runs at a sample rate that the browser cannot use together with the output. Set both to 48 kHz in the system settings.';
  if (!navigator.mediaDevices?.getUserMedia) return 'This browser cannot record.';
  return 'The input could not be opened.';
}

export class Input {
  readonly ctx: AudioContext;
  private stream: MediaStream;
  private source: MediaStreamAudioSourceNode;
  private pick: ChannelSplitterNode;
  private merge: ChannelMergerNode | null;
  private gainNode: GainNode;
  private node: AudioWorkletNode;
  private sink: GainNode;
  private heardBy: AudioNode | null = null;
  private own: boolean;
  private blocks: CaptureBlock[] = [];
  private flushed: (() => void) | null = null;
  level = 0;
  /** Loudest since it was last cleared, for the clip light. */
  top = 0;
  /** Told about every block that is kept. */
  onBlock: ((b: CaptureBlock) => void) | null = null;
  onEnded: (() => void) | null = null;

  private constructor(ctx: AudioContext, stream: MediaStream, o: InputOptions, own: boolean) {
    this.ctx = ctx; this.stream = stream; this.own = own;
    this.source = ctx.createMediaStreamSource(stream);
    this.pick = ctx.createChannelSplitter(2);
    this.gainNode = ctx.createGain();
    this.gainNode.gain.value = o.gain;
    this.source.connect(this.pick);
    // A device with one input delivers one channel; its second is silent, not a copy.
    if (o.channels === 'stereo') { this.merge = ctx.createChannelMerger(2); this.pick.connect(this.merge, 0, 0); this.pick.connect(this.merge, 1, 1); this.merge.connect(this.gainNode); }
    else { this.merge = null; this.pick.connect(this.gainNode, o.channels === 'two' ? 1 : 0); }
    this.node = new AudioWorkletNode(ctx, 'sw-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: o.channels === 'stereo' ? 2 : 1, channelCountMode: 'explicit' });
    this.node.port.onmessage = (e: MessageEvent<CaptureBlock | 'flushed'>) => {
      if (e.data === 'flushed') { this.flushed?.(); return; }
      this.level = Math.max(e.data.peak, this.level * 0.7);
      if (e.data.peak > this.top) this.top = e.data.peak;
      if (e.data.keep) { this.blocks.push(e.data); this.onBlock?.(e.data); }
    };
    // Browsers only run what leads to the output. The path is silent.
    this.sink = ctx.createGain(); this.sink.gain.value = 0;
    this.gainNode.connect(this.node).connect(this.sink).connect(ctx.destination);
    for (const t of stream.getAudioTracks()) t.addEventListener('ended', () => this.onEnded?.());
  }

  /** `stream` replaces the device, for measuring and for tests. */
  static async open(ctx: AudioContext, o: InputOptions, stream?: MediaStream): Promise<Input> {
    // iPhones route sound to the earpiece and refuse input unless told that the app records.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (!stream && nav.audioSession) try { nav.audioSession.type = 'play-and-record'; } catch { /* unsupported */ }
    // What helps a call spoils music: cancelling echo cuts holes, and automatic gain pumps.
    const s = stream ?? await navigator.mediaDevices.getUserMedia({ audio: {
      ...(o.device ? { deviceId: { exact: o.device } } : {}), echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 }, sampleRate: { ideal: ctx.sampleRate },
    } });
    try { await load(ctx); return new Input(ctx, s, o, !stream); }
    catch (e) { if (!stream) s.getTracks().forEach((t) => t.stop()); throw e; }
  }

  set gain(v: number) { this.gainNode.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01); }
  get settings(): MediaTrackSettings & { latency?: number } { return this.stream.getAudioTracks()[0]?.getSettings() ?? {}; }
  get name() { return this.stream.getAudioTracks()[0]?.label ?? ''; }
  /** What the browser says about how late the input arrives. Often nothing, which is why it can be measured. */
  get latency() { const l = this.settings.latency; return typeof l === 'number' && l > 0 && l < 1 ? l : 0; }

  /** Hear the input through a channel, or not at all. */
  monitor(to: AudioNode | null) {
    if (to === this.heardBy) return;
    if (this.heardBy) try { this.gainNode.disconnect(this.heardBy); } catch { /* the channel is gone already */ }
    this.heardBy = to;
    if (to) this.gainNode.connect(to);
  }

  keep() { this.blocks = []; this.top = 0; this.node.port.postMessage('keep'); }
  /** Stop keeping, and join what was kept. */
  async take(): Promise<Captured> {
    await new Promise<void>((ok) => { this.flushed = ok; this.node.port.postMessage('flush'); setTimeout(ok, 1000); });
    const blocks = this.blocks;
    this.blocks = [];
    return joinBlocks(blocks, this.ctx.sampleRate);
  }

  close() {
    this.monitor(null);
    this.node.port.postMessage('close');
    for (const n of [this.source, this.pick, this.merge, this.gainNode, this.node, this.sink]) n?.disconnect();
    if (this.own) {
      this.stream.getTracks().forEach((t) => t.stop());
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) try { nav.audioSession.type = 'playback'; } catch { /* unsupported */ }
    }
  }
}

/** One stretch of sound out of the blocks. Whatever is missing between them becomes silence, so the rest stays in time. */
export function joinBlocks(blocks: readonly Pick<CaptureBlock, 'frame' | 'channels'>[], sampleRate: number): Captured {
  if (!blocks.length) return { channels: [], from: 0, sampleRate, lost: 0 };
  const first = blocks[0].frame, last = blocks[blocks.length - 1], frames = last.frame + last.channels[0].length - first;
  const channels = Array.from({ length: Math.max(...blocks.map((b) => b.channels.length)) }, () => new Float32Array(frames));
  let got = 0;
  for (const b of blocks) { b.channels.forEach((c, i) => channels[i].set(c, b.frame - first)); got += b.channels[0].length; }
  return { channels, from: first / sampleRate, sampleRate, lost: (frames - got) / sampleRate };
}
