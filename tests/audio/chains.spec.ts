// Every ready-made chain, whole, through the nodes that play it: how loud it makes a channel of its kind.
import { expect, test } from '@playwright/test';

test('chains leave a channel about as loud as it was, and do not clip', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('/');
  const rows = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p), [{ CHAINS }, { newInsert }, { makeFx, prepareFx }, voices, { measureLoudness }] = await Promise.all(['/src/audio/fx/chains.ts', '/src/audio/fx/registry.ts', '/src/audio/fx/host.ts', '/src/audio/fx/kernels/testVoices.ts', '/src/audio/fx/loudness.ts'].map(load));
    const sr = 48000, seconds = 6, played = voices.played(sr, seconds) as Record<string, Float32Array>, out: { name: string; kind: string; change: number; peak: number }[] = [];
    for (const [kind, x] of Object.entries(played)) {
      // The level of a channel in a mix: -18 LUFS on both sides, unless that would bring a peak above -3 dB.
      let top = 0; for (const v of x) top = Math.max(top, Math.abs(v));
      const by = Math.min(10 ** ((-18 - measureLoudness([x, x], sr).integrated) / 20), 0.708 / top); played[kind] = x.map((v) => v * by);
    }
    for (const c of CHAINS) {
      const x = played[c.for], ctx = new OfflineAudioContext(2, x.length, sr), list = c.inserts.map((i: { type: string; params: object }) => newInsert(i.type, i.params));
      await prepareFx(ctx, list);
      const b = ctx.createBuffer(1, x.length, sr), src = ctx.createBufferSource(); b.getChannelData(0).set(x); src.buffer = b;
      let at: AudioNode = src; for (const i of list) { const f = makeFx(ctx, i, (m: string) => { throw new Error(m); }); at.connect(f.input); at = f.output; }
      at.connect(ctx.destination); src.start();
      const y = await ctx.startRendering(), sides = [y.getChannelData(0), y.getChannelData(1)], now = measureLoudness(sides, sr), was = measureLoudness([x, x], sr);
      out.push({ name: c.name, kind: c.for, change: now.integrated - was.integrated, peak: now.truePeak });
    }
    return out;
  });
  console.log(rows.map((r) => `${r.kind} ${r.name} ${r.change.toFixed(1)} / ${r.peak.toFixed(1)}`).join('\n'));
  expect(rows.length).toBeGreaterThan(45);
  expect(rows.filter((r) => !(Math.abs(r.change) <= 2) || !(r.peak <= 0)).map((r) => `${r.kind}: ${r.name} ${r.change.toFixed(1)} LU, peak ${r.peak.toFixed(1)} dB`)).toEqual([]);
});
