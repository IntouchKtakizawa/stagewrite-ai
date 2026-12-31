// One recording on the timeline, as a source with an envelope for its level and fades.
import type { AudioClip } from '../../state/daw';
import type { Voice } from '../voices';
import { isLong, type LongSound } from './long';

/** Fades are quarter sines, so two clips that fade across each other keep their loudness. */
const curve = (x: number) => Math.sin((Math.min(1, Math.max(0, x)) * Math.PI) / 2);
/** A cut through a sound fades in and out this fast, or it would click. */
const EDGE = 0.002;
const CORNERS = 24;

/** Where a file starts, it starts as it was made: fading there would blunt the attack of a drum. */
const fadeUp = (c: Pick<AudioClip, 'fadeIn' | 'offset'>) => (c.offset > 0 ? Math.max(EDGE, c.fadeIn) : c.fadeIn);

/** Level of a clip `t` seconds after its beginning. */
export function clipLevel(c: Pick<AudioClip, 'gain' | 'fadeIn' | 'fadeOut' | 'length' | 'offset'>, t: number): number {
  if (t < 0 || t > c.length) return 0;
  const up = fadeUp(c), down = Math.max(EDGE, c.fadeOut);
  return c.gain * (t < up ? curve(t / up) : 1) * (c.length - t < down ? curve((c.length - t) / down) : 1);
}

/** Where the samples of a clip come from. */
interface Source { start(time: number, from: number): void; stop(time: number): void; /** Go round between two places. Gives where to begin. */ loop(from: number, to: number, into: number): number; ended(fn: () => void): void }

function whole(ctx: BaseAudioContext, buffer: AudioBuffer, dest: AudioNode): Source {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(dest);
  return {
    start: (time, from) => src.start(time, from), stop: (time) => src.stop(time),
    loop(from, to, into) { src.loop = true; src.loopStart = from; src.loopEnd = to; return from + (into % (to - from)); },
    ended(fn) { src.onended = () => { src.disconnect(); fn(); }; },
  };
}

/** Pieces are asked for this long before they are due. */
const AHEAD = 12;
/**
 * A long recording, one piece after the other. All of them begin on whole samples of the same count, so
 * there is no seam. The next ones are read while the present one sounds.
 */
function pieces(ctx: BaseAudioContext, sound: LongSound, dest: AudioNode): Source {
  const { rate, size } = sound, live = new Set<AudioBufferSourceNode>();
  let zero = 0, end = Infinity, next = 0, waiting = 0, over = false, fn = () => {};
  /** Moment of a sample of the recording. */
  const when = (sample: number) => (zero + sample) / rate;
  const done = () => { if (!over && !live.size && !waiting && (next * size >= sound.length || when(next * size) >= end)) { over = true; fn(); } };
  const play = (b: AudioBuffer, k: number, from: number) => {
    const src = ctx.createBufferSource(), first = Math.max(from, k * size), now = ctx.currentTime, late = when(first) < now;
    // Read too late: join in where the recording is by now.
    const sample = late ? first + Math.ceil((now + 0.005 - when(first)) * rate) : first;
    if (sample >= k * size + b.length || when(sample) >= end) { done(); return; }
    src.buffer = b;
    let to = dest;
    if (late) { const g = ctx.createGain(); g.gain.setValueAtTime(0, when(sample)); g.gain.linearRampToValueAtTime(1, when(sample) + EDGE); g.connect(dest); to = g; }
    src.connect(to);
    live.add(src);
    src.onended = () => { src.disconnect(); if (late) to.disconnect(); live.delete(src); fill(0); done(); };
    src.start(when(sample), (sample - k * size) / rate);
    if (end < Infinity) src.stop(end);
  };
  const fill = (from: number) => {
    while (!over && next * size < sound.length && when(next * size) < Math.min(end, ctx.currentTime + AHEAD)) {
      const k = next++, b = sound.at(k);
      if (b) { play(b, k, from); continue; }
      waiting++;
      void sound.load(k).then((x) => { waiting--; if (over) return; if (x) play(x, k, from); else done(); });
    }
  };
  return {
    start(time, from) { const at = Math.round(from * rate); zero = Math.round(time * rate) - at; next = Math.floor(at / size); fill(at); },
    stop(time) {
      end = Math.min(end, Math.max(time, 0));
      for (const s of live) s.stop(end);
      if (end <= ctx.currentTime && !live.size) { next = Infinity; done(); }
    },
    loop: (from) => from,
    ended(f) { fn = f; },
  };
}

export function startClip(ctx: BaseAudioContext, dest: AudioNode, c: AudioClip, buffer: AudioBuffer | LongSound, time: number, into: number, seconds: number): Voice | null {
  const length = Math.min(c.length - into, seconds);
  const looped = c.loopLength > 0.005;
  const sound = looped ? length : Math.min(length, buffer.duration - c.offset - into);
  if (c.mute || sound <= 0.001) return null;
  const env = ctx.createGain(), out = ctx.createGain(), src = isLong(buffer) ? pieces(ctx, buffer, env) : whole(ctx, buffer, env);
  let from = c.offset + into;
  if (looped) from = src.loop(c.offset, Math.min(buffer.duration, c.offset + c.loopLength), into);
  const g = env.gain, end = into + sound;
  // Starting in the middle, after a seek or a loop, fades in for a moment too.
  g.setValueAtTime(into > 0 ? 0 : clipLevel(c, 0), time);
  if (into > 0) g.linearRampToValueAtTime(clipLevel(c, into + EDGE), time + EDGE);
  const at = (t: number) => { if (t > into + (into > 0 ? EDGE : 0) && t < end) g.linearRampToValueAtTime(clipLevel(c, t), time + t - into); };
  const up = fadeUp(c), down = Math.max(EDGE, c.fadeOut), corners = new Set<number>();
  for (let k = 1; k <= CORNERS; k++) { if (up) corners.add((up * k) / CORNERS); corners.add(c.length - (down * (CORNERS - k)) / CORNERS); }
  corners.add(c.length - down);
  // The end of what is played here may come before the end of the clip.
  corners.add(end - EDGE);
  for (const t of [...corners].sort((a, b) => a - b)) at(t);
  g.linearRampToValueAtTime(0, time + sound);
  env.connect(out).connect(dest);
  src.start(time, from);
  src.stop(time + sound + 0.005);
  const voice: Voice = {
    start: time, end: time + sound, onended: null,
    stop(when, fade = 0.03) {
      if (when >= voice.end) return;
      const t = Math.max(when, ctx.currentTime);
      if (when <= voice.start) { src.stop(0); voice.end = when; return; }
      out.gain.setValueAtTime(1, t);
      out.gain.linearRampToValueAtTime(0, t + fade);
      src.stop(t + fade + 0.005);
      voice.end = t + fade;
    },
  };
  src.ended(() => { out.disconnect(); env.disconnect(); voice.onended?.(); });
  return voice;
}
