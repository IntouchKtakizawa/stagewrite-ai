import type { Captured, Input } from './input';

const CLICKS = 8, GAP = 0.6, WINDOW = 0.55;

/** How late each click came back, in seconds, or null where it cannot be told from the noise. */
export function findClicks(c: Captured, times: readonly number[]): (number | null)[] {
  const x = c.channels[0] ?? new Float32Array(0), sr = c.sampleRate;
  const at = (t: number) => Math.round((t - c.from) * sr);
  return times.map((t) => {
    const a = Math.max(0, at(t)), b = Math.min(x.length, at(t + WINDOW));
    let top = 0, sum = 0;
    for (let i = a; i < b; i++) { const v = Math.abs(x[i]); sum += v; if (v > top) top = v; }
    // A click stands far above the average of its window. Hum and voices do not.
    if (b - a < sr * 0.1 || top < 0.003 || top < (sum / (b - a)) * 12) return null;
    for (let i = a; i < b; i++) if (Math.abs(x[i]) >= top * 0.5) return (i - a) / sr + (a - at(t)) / sr;
    return null;
  });
}
/** The delay that most clicks agree on, or null when they do not. */
export function agree(found: readonly (number | null)[]): number | null {
  const ok = found.filter((x): x is number => x !== null).sort((a, b) => a - b), mid = ok[Math.floor(ok.length / 2)];
  const near = ok.filter((x) => Math.abs(x - mid) < 0.003);
  return near.length >= Math.ceil(found.length / 2) ? near.reduce((n, x) => n + x, 0) / near.length : null;
}

/** Play clicks and listen for them. The microphone has to hear the speakers, or a cable has to join output and input. */
export async function measureDelay(input: Input, to: AudioNode = input.ctx.destination): Promise<number | null> {
  const { ctx } = input, buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.004), ctx.sampleRate), d = buffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = 0.8 * Math.cos((2 * Math.PI * 2500 * i) / ctx.sampleRate) * (1 - i / d.length);
  input.keep();
  const first = ctx.currentTime + 0.3, times = Array.from({ length: CLICKS }, (_, i) => first + i * GAP);
  for (const t of times) { const s = ctx.createBufferSource(); s.buffer = buffer; s.connect(to); s.start(t); }
  await new Promise((r) => { setTimeout(r, (first - ctx.currentTime + CLICKS * GAP + 0.1) * 1000); });
  return agree(findClicks([...(await input.take()).values()][0] ?? { channels: [], from: 0, sampleRate: ctx.sampleRate, lost: 0, gaps: [] }, times));
}
