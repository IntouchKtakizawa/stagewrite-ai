import type { AudioClip } from '../../state/daw';
import { clipLevel } from './play';

/** The samples a clip plays, with its level and fades. The mixer and effects of its track are not in it. */
export function cutClip(b: AudioBuffer, c: Pick<AudioClip, 'offset' | 'length' | 'loopLength' | 'gain' | 'fadeIn' | 'fadeOut'>): Float32Array[] {
  const rate = b.sampleRate, from = Math.round(c.offset * rate), round = Math.max(1, Math.round(c.loopLength * rate));
  const frames = Math.max(1, c.loopLength ? Math.round(c.length * rate) : Math.min(Math.round(c.length * rate), b.length - from));
  return Array.from({ length: b.numberOfChannels }, (_, ch) => {
    const x = b.getChannelData(ch), out = new Float32Array(frames);
    for (let i = 0; i < frames; i++) out[i] = (x[from + (c.loopLength ? i % round : i)] ?? 0) * clipLevel(c, i / rate);
    return out;
  });
}
