// Runs in the audio thread: one processor for every effect in kernels/. Bypassing goes through here
// too, with the untouched sound delayed as much as the effect delays it, so switching never clicks
// and never moves anything in time.
import { KERNELS } from './kernels';
import type { KernelEffect } from './types';

declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(options?: unknown); }

const BLOCK = 128;
/** About thirty readings a second. */
const METER_BLOCKS = Math.round(sampleRate / BLOCK / 30);

function processorFor(fx: KernelEffect) {
  return class extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [{ name: 'on', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' }, ...fx.params.map((d) => ({ name: d.id, defaultValue: d.def, minValue: d.min, maxValue: d.max, automationRate: 'k-rate' }))];
    }
    private kernel = fx.create(sampleRate);
    private values: Record<string, number> = Object.fromEntries(fx.params.map((d) => [d.id, d.def]));
    private silence = new Float32Array(BLOCK);
    private wetL = new Float32Array(BLOCK); private wetR = new Float32Array(BLOCK);
    private late = Math.round(fx.latency?.(sampleRate) ?? 0);
    private dry = [new Float32Array(this.late + BLOCK), new Float32Array(this.late + BLOCK)];
    private at = 0;
    private wet = -1;
    private watched = false;
    private blocks = 0;
    private broken = false;
    private closed = false;
    constructor(options?: unknown) {
      super(options);
      this.port.onmessage = (e) => { if (e.data === 'watch') this.watched = true; else if (e.data === 'unwatch') this.watched = false; else if (e.data === 'close') this.closed = true; };
    }

    process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
      const input = inputs[0], [outL, outR] = outputs[0], n = outL.length;
      const inL = input[0] ?? this.silence, inR = input[1] ?? inL;
      const size = this.dry[0].length;
      for (let i = 0; i < n; i++) { const k = (this.at + i) % size; this.dry[0][k] = inL[i]; this.dry[1][k] = inR[i]; }
      const target = this.broken ? 0 : parameters.on[0] >= 0.5 ? 1 : 0;
      if (this.wet < 0) this.wet = target;
      const { values } = this;
      for (const d of fx.params) values[d.id] = parameters[d.id][0];
      // Kept running while bypassed: its tail and its detectors are right when it comes back.
      if (!this.broken) {
        try { this.kernel.process(inL, inR, this.wetL, this.wetR, n, values); } catch (e) { this.fail(String(e)); }
        // One bad number would stay in every filter after this one for good.
        if (!Number.isFinite(this.wetL[n - 1] + this.wetR[n - 1])) this.restart();
      }
      const step = 1 / (0.01 * sampleRate);
      for (let i = 0; i < n; i++) {
        if (this.wet !== target) this.wet = target > this.wet ? Math.min(1, this.wet + step) : Math.max(0, this.wet - step);
        const k = (this.at + i - this.late + size) % size, w = this.wet;
        outL[i] = w === 1 ? this.wetL[i] : w === 0 ? this.dry[0][k] : this.dry[0][k] * (1 - w) + this.wetL[i] * w;
        outR[i] = w === 1 ? this.wetR[i] : w === 0 ? this.dry[1][k] : this.dry[1][k] * (1 - w) + this.wetR[i] * w;
      }
      this.at = (this.at + n) % size;
      if (this.watched && this.kernel.meter && ++this.blocks >= METER_BLOCKS) { this.blocks = 0; this.port.postMessage(this.kernel.meter()); }
      return !this.closed;
    }

    private restarts = 0;
    private restart() {
      this.wetL.fill(0); this.wetR.fill(0);
      this.kernel = fx.create(sampleRate);
      if (++this.restarts > 20) this.fail('unstable');
    }
    /** An effect that fails lets the sound through and says so, instead of silencing the song. */
    private fail(message: string) { this.broken = true; this.wetL.fill(0); this.wetR.fill(0); this.port.postMessage({ error: message }); }
  };
}

for (const fx of KERNELS) registerProcessor(`sw-${fx.id}`, processorFor(fx));
