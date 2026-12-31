// One recording on the timeline, as a source with an envelope for its level and fades.
import type { AudioClip } from '../../state/daw';
import type { Voice } from '../voices';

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

export function startClip(ctx: BaseAudioContext, dest: AudioNode, c: AudioClip, buffer: AudioBuffer, time: number, into: number, seconds: number): Voice | null {
  const length = Math.min(c.length - into, seconds);
  const looped = c.loopLength > 0.005;
  const sound = looped ? length : Math.min(length, buffer.duration - c.offset - into);
  if (c.mute || sound <= 0.001) return null;
  const src = ctx.createBufferSource(), env = ctx.createGain(), out = ctx.createGain();
  src.buffer = buffer;
  let from = c.offset + into;
  if (looped) { src.loop = true; src.loopStart = c.offset; src.loopEnd = Math.min(buffer.duration, c.offset + c.loopLength); from = c.offset + (into % (src.loopEnd - src.loopStart)); }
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
  src.connect(env).connect(out).connect(dest);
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
  src.onended = () => { out.disconnect(); env.disconnect(); src.disconnect(); voice.onended?.(); };
  return voice;
}
