// Several recordings over the keyboard. Each part that covers a note plays it as the sampler would.
import type { SamplerPatch, Zone, ZonesPatch } from '../../state/daw';
import type { Voice } from '../voices';
import { startSampler } from './sampler';
import { readySound } from './sounds';
import type { PatchNote } from './types';

/** Parts that answer a key struck this hard. `vel` is 0..1. */
export const zonesFor = (patch: ZonesPatch, pitch: number, vel: number): Zone[] => {
  const v = Math.round(Math.min(1, Math.max(0, vel)) * 127);
  return patch.zones.filter((z) => pitch >= z.low && pitch <= z.high && v >= z.soft && v <= z.loud);
};

const made = new WeakMap<Record<string, number>, WeakMap<Zone, SamplerPatch>>();
/** One part as a sampler of its own. Kept, because voices know each other by their patch. */
function asSampler(patch: ZonesPatch, z: Zone, seconds: number): SamplerPatch {
  let mine = made.get(patch.params);
  if (!mine) made.set(patch.params, mine = new WeakMap());
  let s = mine.get(z);
  if (!s) {
    const p = patch.params, loops = z.loopEnd > z.loopStart && seconds > 0;
    s = {
      type: 'sampler', name: patch.name, sound: z.sound,
      params: {
        ...p, root: z.root, tune: Math.min(24, Math.max(-24, (p.tune ?? 0) + z.tune)), pan: Math.min(1, Math.max(-1, (p.pan ?? 0) + z.pan)),
        gain: Math.min(24, Math.max(-36, (p.gain ?? 0) + 20 * Math.log10(Math.max(1e-4, z.gain)))), start: 0, end: 1,
        ...(loops ? { loop: 1, loopStart: Math.min(1, z.loopStart / seconds), loopEnd: Math.min(1, z.loopEnd / seconds) } : { loop: 0 }),
      },
    };
    mine.set(z, s);
  }
  return s;
}

export const startZones = (ctx: BaseAudioContext, dest: AudioNode, patch: ZonesPatch, n: PatchNote): Voice[] =>
  zonesFor(patch, n.pitch, n.vel).flatMap((z) => { const b = readySound(z.sound, ctx.sampleRate); return b ? startSampler(ctx, dest, asSampler(patch, z, b.duration), n) : []; });
