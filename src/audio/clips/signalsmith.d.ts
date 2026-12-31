declare module 'signalsmith-stretch' {
  interface Schedule { /** What was planned from this moment on is replaced. */ outputTime?: number; output?: number; active?: boolean; input?: number; rate?: number; semitones?: number; tonalityHz?: number; formantSemitones?: number; formantCompensation?: boolean; loopStart?: number; loopEnd?: number }
  export interface StretchNode extends AudioWorkletNode {
    addBuffers(channels: Float32Array[]): Promise<number>;
    dropBuffers(to?: number): Promise<unknown>;
    schedule(s: Schedule): Promise<unknown>;
    start(when?: number, offset?: number, duration?: number, rate?: number, semitones?: number): Promise<unknown>;
    stop(when?: number): Promise<unknown>;
    latency(): Promise<number>;
  }
  function SignalsmithStretch(ctx: BaseAudioContext, options?: AudioWorkletNodeOptions): Promise<StretchNode>;
  namespace SignalsmithStretch { /** Where the module for the audio thread is. A blob is made of it otherwise. */ let moduleUrl: string | undefined; }
  export default SignalsmithStretch;
}
