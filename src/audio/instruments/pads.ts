// A sound of its own on every key: drum kits and chopped recordings.
import type { Pad, PadsPatch } from '../../state/daw';
import type { Voice } from '../voices';
import { takeFor } from './hits';
import { filterIfNeeded } from './sampler';
import { readySound, reversed } from './sounds';
import type { PatchNote } from './types';
import { admit, makePatchVoice, rise } from './voice';

const byNote = new WeakMap<PadsPatch, { pads: Map<number, Pad>; solo: boolean }>();
function table(patch: PadsPatch) {
  let t = byNote.get(patch);
  if (!t) byNote.set(patch, (t = { pads: new Map(patch.pads.map((p) => [p.note, p])), solo: patch.pads.some((p) => p.solo) }));
  return t;
}
export const padOf = (patch: PadsPatch, note: number): Pad | undefined => table(patch).pads.get(note);
/** Muted, or left out because another pad is soloed. */
export const padSilent = (patch: PadsPatch, pad: Pad) => pad.mute || (table(patch).solo && !pad.solo);

export function startPad(ctx: BaseAudioContext, dest: AudioNode, patch: PadsPatch, n: PatchNote): Voice[] {
  const pad = padOf(patch, n.pitch);
  if (!pad || padSilent(patch, pad)) return [];
  const take = takeFor(pad.sound, n.vel), original = readySound(take.sound, ctx.sampleRate);
  if (!original) return [];
  const buffer = pad.reverse ? reversed(original) : original, long = buffer.duration;
  const from = (pad.reverse ? 1 - pad.end : pad.start) * long, to = (pad.reverse ? 1 - pad.start : pad.end) * long;
  const rate = 2 ** ((pad.pitch + (n.tune ?? 0)) / 12), offset = n.offset ?? 0, into = from + offset * rate;
  if (into >= to - 0.0005) return [];
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  const end = n.time + (to - into) / rate;
  const amp = ctx.createGain(), gate = ctx.createGain();
  // A pad that starts at the front of its sound keeps its attack exactly as it was recorded.
  if (pad.attack > 0.001 || from > 0 || offset || pad.reverse) { amp.gain.value = 0; rise(amp.gain, n.time, { attack: pad.attack, decay: 1, sustain: 1, release: 0 }, offset); }
  if (to < long || pad.reverse) { gate.gain.setValueAtTime(1, Math.max(n.time, end - 0.003)); gate.gain.linearRampToValueAtTime(0, end); }
  filterIfNeeded(ctx, src, 'lowpass', pad.tone).connect(amp);
  const key = ctx.createGain();
  amp.connect(gate).connect(key);
  const voice = makePatchVoice(ctx, dest, { tail: key, sources: [src], gates: [{ gain: key.gain, release: pad.release }], end, oneShot: pad.oneShot, begin: (_s, t) => src.start(t, into) },
    n.time, n.time + n.dur, pad.gain * take.gain * Math.max(0, n.vel), Math.min(1, Math.max(-1, pad.pan + (n.pan ?? 0))));
  admit(dest, voice, n.pitch, Infinity, pad.choke);
  return [voice];
}
