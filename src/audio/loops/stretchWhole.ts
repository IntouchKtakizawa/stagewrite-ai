// A whole sound at another speed or pitch, with its first attack kept.
const ROOM = 0.2;

/** `length` samples from `from` on. */
export function cut(b: AudioBuffer, from: number, length: number): AudioBuffer {
  if (!from && length === b.length) return b;
  const out = new AudioBuffer({ numberOfChannels: b.numberOfChannels, length: Math.max(1, length), sampleRate: b.sampleRate });
  for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(b.getChannelData(c).subarray(from, from + length), c);
  return out;
}

/**
 * The stretcher needs sound before it can place an attack, and what begins with the file is lost. So it gets a run-up,
 * which is cut off again: silence, or for a loop its own end, so that the seam is as smooth as the rest.
 */
export async function stretchWhole(b: AudioBuffer, stretch: number, pitch: number, round: boolean): Promise<AudioBuffer> {
  if (Math.abs(stretch - 1) < 1e-4 && !pitch) return b;
  const room = Math.min(round ? b.length : Infinity, Math.round(ROOM * b.sampleRate)), wide = new AudioBuffer({ numberOfChannels: b.numberOfChannels, length: b.length + 2 * room, sampleRate: b.sampleRate });
  for (let c = 0; c < b.numberOfChannels; c++) {
    const x = b.getChannelData(c);
    wide.copyToChannel(x, c, room);
    if (round) { wide.copyToChannel(x.subarray(x.length - room), c, 0); wide.copyToChannel(x.subarray(0, room), c, room + x.length); }
  }
  const { stretchBuffer } = await import('../clips/stretch');
  const out = await stretchBuffer(wide, [{ from: 0, to: wide.duration, at: 0, end: wide.duration * stretch }], pitch);
  return cut(out, Math.round(room * stretch), Math.round(b.length * stretch));
}
