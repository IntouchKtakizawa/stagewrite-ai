// What plugins expect to find in the audio thread, and a guard that stands behind each of them.
import initializeWamEnv from '@webaudiomodules/sdk/src/WamEnv.js';
import initializeWamGroup from '@webaudiomodules/sdk/src/WamGroup.js';

declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, processor: unknown): void;

/** The version of the format that plugins are told, as in the SDK. */
(initializeWamEnv as (version: string) => void)('2.0.0-alpha.6');
(initializeWamGroup as (id: string, key: string) => void)('stagewrite', 'stagewrite');

/** Louder than anything in a mix: +24 dB. */
const TOP = 16;
/** One value that is not a number would silence every filter behind it for good, so none gets past here. */
registerProcessor('sw-plugin-guard', class extends AudioWorkletProcessor {
  private told = false;
  private open = true;
  constructor() { super(); this.port.onmessage = () => { this.open = false; }; }
  process([input]: Float32Array[][], [output]: Float32Array[][]) {
    let bad = false;
    for (let c = 0; c < output.length; c++) {
      const x = input[Math.min(c, input.length - 1)], y = output[c];
      if (x) for (let i = 0; i < y.length; i++) { const v = x[i]; if (v >= -TOP && v <= TOP) y[i] = v; else { y[i] = v > TOP ? TOP : v < -TOP ? -TOP : 0; bad ||= !Number.isFinite(v); } }
    }
    if (bad && !this.told) { this.told = true; this.port.postMessage('bad'); }
    return this.open;
  }
});
