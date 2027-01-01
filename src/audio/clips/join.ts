/**
 * Several sounds in one, each `at` seconds from the beginning. A sound with one channel plays on both sides of one with
 * two, as it does in the mixer.
 */
export function joinParts(parts: readonly { at: number; channels: readonly Float32Array[] }[], rate: number): Float32Array[] {
  const placed = parts.map((x) => ({ from: Math.round(x.at * rate), channels: x.channels })), frames = Math.max(1, ...placed.map((x) => x.from + (x.channels[0]?.length ?? 0)));
  return Array.from({ length: Math.max(1, ...parts.map((x) => x.channels.length)) }, (_, ch) => {
    const out = new Float32Array(frames);
    for (const { from, channels } of placed) { const x = channels[Math.min(ch, channels.length - 1)]; for (let i = 0; i < x.length; i++) out[from + i] += x[i]; }
    return out;
  });
}
