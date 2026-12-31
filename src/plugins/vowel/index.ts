// A plugin in the Web Audio Modules 2 format, which any host of that format can load.
import { WamNode, WebAudioModule } from '@webaudiomodules/sdk';
import { createPad } from './gui';
import { VOWEL_ID, VOWEL_PARAMS, VOWEL_VERSION } from './params';
import processorUrl from './processor.ts?worker&url';

const loading = new WeakMap<BaseAudioContext, Promise<void>>();

export default class VowelPlugin extends WebAudioModule {
  private pads = new Map<Element, () => void>();
  _descriptor = {
    identifier: VOWEL_ID, name: 'Vowel filter', vendor: 'StageWrite', version: VOWEL_VERSION, apiVersion: '2.0.0', description: 'A filter that speaks', keywords: ['filter', 'formant'], thumbnail: '', website: '',
    isInstrument: false, hasAudioInput: true, hasAudioOutput: true, hasAutomationInput: true, hasAutomationOutput: false, hasMidiInput: false, hasMidiOutput: false,
    hasMpeInput: false, hasMpeOutput: false, hasOscInput: false, hasOscOutput: false, hasSysexInput: false, hasSysexOutput: false,
  };
  async createAudioNode(state?: unknown) {
    const ctx = this.audioContext;
    let ready = loading.get(ctx);
    if (!ready) { ready = ctx.audioWorklet.addModule(processorUrl); ready.catch(() => loading.delete(ctx)); loading.set(ctx, ready); }
    await ready;
    const node = new WamNode(this, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], parameterData: {}, processorOptions: {} } as never);
    await (node as unknown as { _initialize(): Promise<void> })._initialize();
    if (state) await node.setState(state as never);
    return node;
  }
  async createGui() { const { element, close } = createPad(this.audioNode as never); this.pads.set(element, close); return element; }
  destroyGui(gui: Element) { this.pads.get(gui)?.(); this.pads.delete(gui); gui.remove(); }
}
export { VOWEL_PARAMS };
