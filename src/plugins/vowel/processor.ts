// The audio thread's half of the vowel plugin. The SDK would load its classes from blobs, which the
// security policy of the app does not allow, so they are bundled with the processor instead.
import getRingBuffer from '@webaudiomodules/sdk/src/RingBuffer.js';
import getWamArrayRingBuffer from '@webaudiomodules/sdk/src/WamArrayRingBuffer.js';
import getWamEventRingBuffer from '@webaudiomodules/sdk/src/WamEventRingBuffer.js';
import getWamParameter from '@webaudiomodules/sdk/src/WamParameter.js';
import getWamParameterInfo from '@webaudiomodules/sdk/src/WamParameterInfo.js';
import getWamParameterInterpolator from '@webaudiomodules/sdk/src/WamParameterInterpolator.js';
import getWamProcessor from '@webaudiomodules/sdk/src/WamProcessor.js';
import { VowelFilter } from './dsp';
import { VOWEL_ID, VOWEL_PARAMS } from './params';

declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
type Info = new (id: string, config: object) => object;
type Processor = new (options: unknown) => { _parameterInterpolators: Record<string, { values: Float32Array }> };

for (const add of [getRingBuffer, getWamEventRingBuffer, getWamArrayRingBuffer, getWamParameter, getWamParameterInfo, getWamParameterInterpolator, getWamProcessor]) (add as (id: string) => unknown)(VOWEL_ID);
const scope = (globalThis as unknown as { webAudioModules: { getModuleScope(id: string): { WamProcessor: Processor; WamParameterInfo: Info } } }).webAudioModules.getModuleScope(VOWEL_ID);

class VowelProcessor extends scope.WamProcessor {
  private filter = new VowelFilter(sampleRate);
  _generateWamParameterInfo() {
    return Object.fromEntries(VOWEL_PARAMS.map((d) => [d.id, new scope.WamParameterInfo(d.id, { type: 'float', label: d.name, defaultValue: d.def, minValue: d.min, maxValue: d.max, units: d.unit })]));
  }
  _process(from: number, to: number, inputs: Float32Array[][], outputs: Float32Array[][]) {
    const p = this._parameterInterpolators;
    this.filter.process(inputs[0], outputs[0], from, to, p.vowel.values, p.size.values, p.edge.values, p.mix.values);
  }
}
registerProcessor(VOWEL_ID, VowelProcessor);
