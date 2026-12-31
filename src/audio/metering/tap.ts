// Puts the readings of the finished song at the output of the engine, only while somebody looks at them.
import type { Step } from './steps';
import workletUrl from './worklet.ts?worker&url';

export interface MasterListener {
  step(s: Step): void;
  /** Left and right in turn, for drawing how they relate. The array belongs to the listener. */
  pairs?(p: Float32Array): void;
  failed?(): void;
}

const SIZE = 8192;
/** What the analyser takes off a tone: half for the mirror image, and the mean of its window. */
const LOST = -20 * Math.log10(0.5 * 0.42);

export class MasterTap {
  private ctx: AudioContext | null = null;
  private source: AudioNode | null = null;
  private node: AudioWorkletNode | null = null;
  private split: ChannelSplitterNode | null = null;
  private sides: AnalyserNode[] = [];
  private listeners = new Set<MasterListener>();
  private bins = new Float32Array(SIZE / 2);

  /** The engine has a new output, or none. */
  attach(ctx: AudioContext | null, source: AudioNode | null) { this.stop(); this.ctx = ctx; this.source = source; void this.start(); }
  listen(l: MasterListener): () => void {
    this.listeners.add(l);
    void this.start();
    return () => { this.listeners.delete(l); if (!this.listeners.size) this.stop(); };
  }
  get active() { return !!this.split; }

  private async start() {
    const { ctx, source } = this;
    if (!ctx || !source || this.split || !this.listeners.size) return;
    const split = this.split = ctx.createChannelSplitter(2);
    split.channelCount = 2; split.channelCountMode = 'explicit';
    this.sides = [0, 1].map((ch) => { const a = ctx.createAnalyser(); a.fftSize = SIZE; a.smoothingTimeConstant = 0.75; split.connect(a, ch); return a; });
    source.connect(split);
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      // Closed, or opened again, while it was loading.
      if (this.split !== split) return;
      const node = this.node = new AudioWorkletNode(ctx, 'sw-master-meter', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
      node.port.onmessage = (e: MessageEvent<Step | Float32Array>) => { const { data } = e; for (const l of this.listeners) if (data instanceof Float32Array) l.pairs?.(data); else l.step(data); };
      source.connect(node);
      // Only silence comes out. Without a way out, a browser need not run it at all.
      node.connect(ctx.destination);
    } catch { if (this.split === split) this.listeners.forEach((l) => l.failed?.()); }
  }
  private stop() {
    if (this.split) { this.source?.disconnect(this.split); this.split.disconnect(); this.split = null; this.sides = []; }
    if (this.node) { this.source?.disconnect(this.node); this.node.port.postMessage('close'); this.node.port.onmessage = null; this.node.disconnect(); this.node = null; }
  }

  /** Level of every frequency in dB, where a tone at full scale reads 0. The louder side counts. Null while nothing plays into it. */
  spectrum(out: Float32Array): { hertz: number; count: number } | null {
    if (!this.sides.length || !this.ctx) return null;
    out.fill(-Infinity);
    for (const a of this.sides) { a.getFloatFrequencyData(this.bins as Float32Array<ArrayBuffer>); for (let i = 0; i < this.bins.length; i++) out[i] = Math.max(out[i], this.bins[i] + LOST); }
    return { hertz: this.ctx.sampleRate / SIZE, count: this.bins.length };
  }
}
export const SPECTRUM_BINS = SIZE / 2;
