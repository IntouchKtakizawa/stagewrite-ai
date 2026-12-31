// Several recordings over the keyboard. Each part that covers a note plays it as the sampler would.
import type { SamplerPatch, Zone, ZonesPatch } from '../../state/daw';
import type { Voice } from '../voices';
import { samplerVoice } from './sampler';
import { readySound } from './sounds';
import type { PatchNote } from './types';
import { admit } from './voice';

/** Parts that answer a key struck this hard. `vel` is 0..1. */
export const zonesFor = (patch: ZonesPatch, pitch: number, vel: number): Zone[] => {
  const v = Math.round(Math.min(1, Math.max(0, vel)) * 127);
  return patch.zones.filter((z) => pitch >= z.low && pitch <= z.high && v >= z.soft && v <= z.loud);
};

/** One part as a sampler of its own. */
export function asSampler(patch: ZonesPatch, z: Zone, seconds: number): SamplerPatch {
  const p: Record<string, number> = { ...z.params, ...patch.params }, loops = z.loopEnd > z.loopStart && seconds > 0;
  // The sampler tunes by two octaves at most, so whole semitones beyond that move the root note.
  const tune = (p.tune ?? 0) + z.tune, over = Math.abs(tune) > 24 ? Math.round(tune) : 0;
  return {
    type: 'sampler', name: patch.name, sound: z.sound,
    params: {
      ...p, root: Math.min(127, Math.max(0, z.root - over)), tune: tune - over, pan: Math.min(1, Math.max(-1, (p.pan ?? 0) + z.pan)),
      gain: Math.min(24, Math.max(-36, (p.gain ?? 0) + 20 * Math.log10(Math.max(1e-4, z.gain)))), start: 0, end: 1,
      ...(loops ? { loop: 1, loopStart: Math.min(1, z.loopStart / seconds), loopEnd: Math.min(1, z.loopEnd / seconds) } : { loop: 0 }),
    },
  };
}

/** Parts that sound together count as one voice, so a limit of one still plays all of a note. */
function together(voices: Voice[]): Voice {
  if (voices.length === 1) return voices[0];
  return {
    start: voices[0].start, onended: null,
    get end() { return Math.max(...voices.map((v) => v.end)); },
    stop(at, fade) { for (const v of voices) v.stop(at, fade); },
  };
}

export function startZones(ctx: BaseAudioContext, dest: AudioNode, patch: ZonesPatch, n: PatchNote): Voice[] {
  const zones = zonesFor(patch, n.pitch, n.vel);
  const all = zones.flatMap((z) => { const b = readySound(z.sound, ctx.sampleRate); return (b && samplerVoice(ctx, dest, asSampler(patch, z, b.duration), n)) ?? []; });
  if (all.length) admit(dest, together(all), n.pitch, Math.round(Math.min(32, Math.max(1, patch.params.voices ?? 16))), zones.find((z) => z.params?.choke)?.params?.choke ?? 0);
  return all;
}
