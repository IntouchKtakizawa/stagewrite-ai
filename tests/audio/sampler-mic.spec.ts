// A sound from the microphone, measured: a stream made in the page plays a tone between two silences.
import { expect, test } from '@playwright/test';

const BARE = `<!doctype html><script type="module">import r from '/@react-refresh'; r.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true;</script>`;
test.beforeEach(async ({ page }) => { await page.route('**/bare.html', (r) => r.fulfill({ contentType: 'text/html', body: BARE })); await page.goto('/bare.html'); });

test('a take of the microphone loses its silence, keeps its pitch and is brought to level', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ engine }, mic, { loadAsset }, { getAsset }] = await Promise.all([load('/src/audio/engine.ts'), load('/src/features/sampler/mic.ts'), load('/src/audio/clips/buffers.ts'), load('/src/state/assets.ts')]);
    const ctx: AudioContext = engine.ensure(), dest = ctx.createMediaStreamDestination(), osc = ctx.createOscillator(), level = ctx.createGain();
    await ctx.resume();
    osc.frequency.value = 440; level.gain.value = 0; osc.connect(level).connect(dest); osc.start();
    const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
    const run = async (tone: number) => {
      let got: { sound: { id: string }; note: string | null } | null = null, why = '';
      await mic.startMic('test', (t: typeof got) => { got = t; }, (w: string) => { why = w; }, dest.stream);
      const t = ctx.currentTime;
      if (tone) { level.gain.setValueAtTime(tone, t + 0.6); level.gain.setValueAtTime(0, t + 1.1); }
      await wait(1700);
      await mic.finishMic();
      return { got: got as { sound: { id: string }; note: string | null } | null, why };
    };
    const { got, why } = await run(0.1), info = await getAsset(got!.sound.id), d: Float32Array = (await loadAsset(got!.sound.id, ctx.sampleRate)).getChannelData(0);
    const peak = d.reduce((a, b) => Math.max(a, Math.abs(b)), 0), from = d.findIndex((x) => Math.abs(x) > 0.3) / ctx.sampleRate;
    let ups = 0; const a = Math.round(0.1 * ctx.sampleRate), b = Math.round(0.4 * ctx.sampleRate);
    for (let i = a; i < b; i++) if (d[i - 1] < 0 && d[i] >= 0) ups++;
    const silent = await run(0);
    return { why, seconds: d.length / ctx.sampleRate, peak: 20 * Math.log10(peak), from, pitch: ups / 0.3, source: info.source, silent };
  });
  console.log(JSON.stringify(r));
  expect(r.why).toBe('');
  expect(r.source).toBe('recording');
  expect(r.seconds).toBeGreaterThan(0.5);
  expect(r.seconds).toBeLessThan(0.65);
  expect(r.from).toBeLessThan(0.012);
  expect(r.peak).toBeCloseTo(-1, 1);
  expect(Math.abs(r.pitch - 440)).toBeLessThan(5);
  expect(r.silent.got).toBeNull();
  expect(r.silent.why).toContain('Nothing was heard');
});
