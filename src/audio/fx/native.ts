// Effects built from the browser's own nodes, for work it does far faster than a kernel could.
import type { EffectBase, Params } from './types';

export interface NativeParts {
  input: AudioNode;
  output: AudioNode;
  /** Apply values from now on, except to those in `held`, which automation is moving. Must not click. */
  update(p: Params, time: number, held: ReadonlySet<string>): void;
  /** Parameters that map straight onto an AudioParam, value for value, and so can be automated. */
  automatable?: Record<string, AudioParam>;
  dispose?(): void;
}
export interface NativeEffect extends EffectBase {
  /** Asks for a file of the user, such as an impulse response, and says what it is called. */
  asset?: string;
  build(ctx: BaseAudioContext, p: Params, file: AudioBuffer | null): NativeParts;
}

export const NATIVE: readonly NativeEffect[] = [];
