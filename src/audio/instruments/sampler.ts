// One recording played over the keyboard.
import type { SamplerPatch } from '../../state/daw';
import { fillParams, type ParamDef } from '../fx/types';
import type { Voice } from '../voices';
import type { PatchNote } from './types';
import { crossfaded, readySound, reversed } from './sounds';
import { admit, CENTRE_HZ, glideFrom, levelAt, makePatchVoice, rise, Ties } from './voice';

const OFF_ON = ['Off', 'On'] as const;

/** Saved in songs by these ids: never rename one. */
export const SAMPLER_PARAMS: ParamDef[] = [
  { id: 'root', name: 'Root note', min: 0, max: 127, def: 60, unit: '', step: 1, group: 'Pitch' },
  { id: 'tune', name: 'Tune', min: -24, max: 24, def: 0, unit: 'st', step: 0.01, group: 'Pitch' },
  { id: 'glide', name: 'Glide', min: 0, max: 2, def: 0, unit: 's', step: 0.001, group: 'Pitch' },
  { id: 'start', name: 'Start', min: 0, max: 1, def: 0, unit: '', group: 'Sample' },
  { id: 'end', name: 'End', min: 0, max: 1, def: 1, unit: '', group: 'Sample' },
  { id: 'reverse', name: 'Reverse', min: 0, max: 1, def: 0, unit: '', step: 1, options: OFF_ON, group: 'Sample' },
  { id: 'oneShot', name: 'One-shot', min: 0, max: 1, def: 0, unit: '', step: 1, options: OFF_ON, group: 'Sample' },
  { id: 'loop', name: 'Loop', min: 0, max: 1, def: 0, unit: '', step: 1, options: OFF_ON, group: 'Loop' },
  { id: 'loopStart', name: 'Loop start', min: 0, max: 1, def: 0, unit: '', group: 'Loop' },
  { id: 'loopEnd', name: 'Loop end', min: 0, max: 1, def: 1, unit: '', group: 'Loop' },
  { id: 'xfade', name: 'Loop crossfade', min: 0, max: 2, def: 0.01, unit: 's', step: 0.001, group: 'Loop' },
  { id: 'attack', name: 'Attack', min: 0, max: 10, def: 0.002, unit: 's', step: 0.001, group: 'Envelope' },
  { id: 'decay', name: 'Decay', min: 0.005, max: 10, def: 0.3, unit: 's', scale: 'log', group: 'Envelope' },
  { id: 'sustain', name: 'Sustain', min: 0, max: 1, def: 1, unit: '', group: 'Envelope' },
  { id: 'release', name: 'Release', min: 0.002, max: 10, def: 0.08, unit: 's', scale: 'log', group: 'Envelope' },
  { id: 'lowpass', name: 'Low-pass', min: 20, max: 20000, def: 20000, unit: 'Hz', scale: 'log', group: 'Filter' },
  { id: 'highpass', name: 'High-pass', min: 20, max: 20000, def: 20, unit: 'Hz', scale: 'log', group: 'Filter' },
  { id: 'velocity', name: 'Velocity', min: 0, max: 1, def: 0.8, unit: '', group: 'Output' },
  { id: 'voices', name: 'Voices', min: 1, max: 32, def: 16, unit: '', step: 1, group: 'Output' },
  { id: 'gain', name: 'Level', min: -36, max: 24, def: 0, unit: 'dB', group: 'Output' },
  { id: 'pan', name: 'Pan', min: -1, max: 1, def: 0, unit: '', group: 'Output' },
];

/** Level of a note: 1 is as loud as the key goes. `sense` 0 ignores how hard it was played. */
export const velocityGain = (vel: number, sense: number) => 1 - sense * (1 - Math.min(1, Math.max(0, vel)) ** 1.5);

/** A filter only where it does something, so an open one costs nothing and colours nothing. */
export function filterIfNeeded(ctx: BaseAudioContext, from: AudioNode, type: 'lowpass' | 'highpass', hz: number): AudioNode {
  if (type === 'lowpass' ? hz >= Math.min(19999, ctx.sampleRate * 0.45) : hz <= 20.5) return from;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = Math.min(hz, ctx.sampleRate * 0.45); f.Q.value = -3;
  from.connect(f);
  return f;
}

/** The same filter when a line moves it. It is there also while it is open, because a note may sound for longer than that. */
function ledFilter(ctx: BaseAudioContext, from: AudioNode, type: 'lowpass' | 'highpass', hz: number, ties: Ties): AudioNode {
  if (!ties.has(type)) return filterIfNeeded(ctx, from, type, hz);
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = CENTRE_HZ; f.Q.value = -3;
  ties.tie(type, 1, f.detune);
  from.connect(f);
  return f;
}

export function startSampler(ctx: BaseAudioContext, dest: AudioNode, patch: SamplerPatch, n: PatchNote): Voice[] {
  const voice = samplerVoice(ctx, dest, patch, n);
  if (!voice) return [];
  admit(dest, voice, n.pitch, Math.round(fillParams(SAMPLER_PARAMS, patch.params).voices));
  return [voice];
}

/** One voice that has not been counted yet. Null when there is nothing to hear. */
export function samplerVoice(ctx: BaseAudioContext, dest: AudioNode, patch: SamplerPatch, n: PatchNote): Voice | null {
  const original = readySound(patch.sound, ctx.sampleRate);
  if (!original) return null;
  const p = fillParams(SAMPLER_PARAMS, patch.params);
  const back = p.reverse >= 0.5, looped = p.loop >= 0.5, oneShot = p.oneShot >= 0.5 && !looped;
  let buffer = back ? reversed(original) : original;
  const { duration, sampleRate, length } = buffer;
  const a = Math.min(p.start, p.end), b = Math.max(p.start, p.end);
  // Reversed, the part between start and end is the same one, played from its end.
  const place = (share: number) => (back ? 1 - share : share) * duration;
  const from = place(back ? b : a), to = place(back ? a : b);
  let loopFrom = 0, loopTo = 0;
  if (looped) {
    const l0 = Math.min(p.loopStart, p.loopEnd), l1 = Math.max(p.loopStart, p.loopEnd);
    const s0 = Math.round(Math.max(from, place(back ? l1 : l0)) * sampleRate), s1 = Math.round(Math.min(to, place(back ? l0 : l1)) * sampleRate);
    // A loop shorter than a few milliseconds is a buzz at a pitch of its own.
    if (s1 - s0 >= 64) {
      const fade = Math.min(Math.round(p.xfade * sampleRate), s0, s1 - s0);
      if (fade > 1) buffer = crossfaded(buffer, s0, s1, fade);
      loopFrom = s0 / sampleRate; loopTo = Math.min(length, s1) / sampleRate;
    }
  }
  const loops = loopTo > loopFrom;
  const rate = 2 ** ((n.pitch - p.root + p.tune) / 12), offset = n.offset ?? 0;
  let into = from + offset * rate;
  if (loops) { if (into >= loopTo) into = loopFrom + ((into - loopFrom) % (loopTo - loopFrom)); } else if (into >= to - 0.001) return null;

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  if (loops) { src.loop = true; src.loopStart = loopFrom; src.loopEnd = loopTo; }
  const prev = p.glide > 0.001 && !offset ? glideFrom(dest, n.time) : null;
  let seconds = loops ? 3600 : (to - into) / rate;
  src.playbackRate.value = rate;
  if (prev !== null && prev !== n.pitch) {
    const was = rate * 2 ** ((prev - n.pitch) / 12);
    src.playbackRate.setValueAtTime(was, n.time);
    src.playbackRate.exponentialRampToValueAtTime(rate, n.time + p.glide);
    // How much of the sound the glide itself uses decides when it is over.
    const used = (p.glide * (rate - was)) / Math.log(rate / was);
    if (!loops) seconds = used >= to - into ? (to - into) / Math.max(rate, was) : p.glide + (to - into - used) / rate;
  }
  const amp = ctx.createGain(), gate = ctx.createGain();
  amp.gain.value = 0;
  const shape = { attack: p.attack, decay: p.decay, sustain: p.sustain, release: p.release };
  rise(amp.gain, n.time, shape, offset);
  if (p.sustain < 0.0005 && levelAt(shape, offset) < 1e-4 && offset > p.attack) return null;
  const ties = new Ties(n.led);
  let head: AudioNode = ledFilter(ctx, src, 'lowpass', p.lowpass, ties);
  head = ties.level(ledFilter(ctx, head, 'highpass', p.highpass, ties));
  head.connect(amp).connect(gate);
  // The part that is played may stop in the middle of the sound, so its end is always faded for a moment.
  const edge = ctx.createGain();
  gate.connect(edge);
  // Bent down it takes longer to get to its end, so how much of it is played says when it is over, not the clock.
  const free = !loops && !!n.slack, end = n.time + seconds * (free ? n.slack! : 1);
  if (!loops) { edge.gain.setValueAtTime(1, Math.max(n.time, end - 0.003)); edge.gain.linearRampToValueAtTime(0, end); }
  return makePatchVoice(ctx, dest, { tail: edge, sources: [src], gates: [{ gain: gate.gain, release: p.release }], end, oneShot, begin: (_s, t) => { if (free) src.start(t, into, to - into); else src.start(t, into); }, bends: { detunes: [], speeds: [{ param: src.playbackRate, rate }] }, ties },
    n.time, n.time + n.dur, velocityGain(n.vel, p.velocity) * 10 ** (p.gain / 20), p.pan);
}
