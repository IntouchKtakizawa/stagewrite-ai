// Dropouts are made for real, with a processor that keeps the audio thread busy for too long, and have to be
// noticed: by the counter of the browser, and by the clocks where there is none.
import { expect, test, type Page } from '@playwright/test';

const run = (page: Page, counted: boolean) => page.evaluate(async (counted) => {
  const load = (p: string) => import(/* @vite-ignore */ p);
  if (!counted) delete (AudioContext.prototype as { playbackStats?: unknown }).playbackStats;
  const [{ engine }, store, project, { liveArrangement, liveDesk, liveMix }] = await Promise.all(['/src/audio/engine.ts', '/src/app/health/store.ts', '/src/state/project.ts', '/src/audio/frozen.ts'].map(load));
  const p = { ...project.newProject(), bpm: 60 }, wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
  let drops = { count: null as number | null, lost: 0, trouble: false };
  await engine.start(liveArrangement(p), { bpm: 60, desk: liveDesk(p), humanize: false, metronome: false, countIn: false, loop: { start: 0, end: 480 * 16 }, mix: liveMix(p) }, 0);
  const stop = store.watchPlayback(), read = () => { drops = store.currentDrops(); return drops; };
  await wait(6000);
  const calm = read();
  const code = `registerProcessor('hog', class extends AudioWorkletProcessor { constructor() { super(); this.on = true; this.port.onmessage = () => { this.on = false; }; } process() { const t = Date.now(); while (Date.now() - t < 5); return this.on; } })`;
  await engine.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  const hog = new AudioWorkletNode(engine.ctx, 'hog');
  hog.connect(engine.ctx.destination);
  await wait(5000);
  hog.port.postMessage(0); hog.disconnect();
  await wait(1500);
  const busy = read();
  store.clearDropouts();
  await wait(4000);
  const after = read();
  stop(); engine.stop();
  return { calm, busy, after, counts: store.countsDropouts() };
}, counted);

for (const counted of [true, false]) test(`dropouts are noticed ${counted ? 'by the counter of the browser' : 'by the clocks where the browser does not count'}`, async ({ page }) => {
  await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300);
  const r = await run(page, counted);
  console.log(JSON.stringify(r));
  expect(r.counts).toBe(counted);
  expect(r.calm.trouble).toBe(false);
  expect(r.busy.trouble).toBe(true); expect(r.busy.lost).toBeGreaterThan(1);
  if (counted) expect(r.busy.count).toBeGreaterThan(10); else expect(r.busy.count).toBeNull();
  expect(r.after.trouble).toBe(false);
});

test('the chosen output plays, is remembered, survives a new audio path, and gives way when it is gone', async ({ page }) => {
  await page.goto('/'); await page.locator('.topbar').waitFor(); await page.waitForTimeout(300);
  const r = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p), wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
    const [out, { engine }, rec] = await Promise.all(['/src/app/health/output.ts', '/src/audio/engine.ts', '/src/app/recording.ts'].map(load));
    const named = await out.nameOutputs(), { devices } = out.getOutput(), sink = () => (engine.ctx as { sinkId: string }).sinkId;
    if (!devices.length) return { named, devices };
    engine.ensure();
    const before = sink();
    rec.setInput({ delay: 12 });
    await out.chooseOutput(devices[0].id);
    const chosen = sink(), delay = rec.getRecording().delay;
    engine.reopen(); engine.ensure(); await wait(500);
    const again = sink();
    // Pulled out: the browser no longer lists it, and says that something changed.
    const real = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
    navigator.mediaDevices.enumerateDevices = async () => (await real()).filter((d) => d.deviceId !== devices[0].id);
    navigator.mediaDevices.dispatchEvent(new Event('devicechange')); await wait(500);
    const gone = { sink: sink(), away: out.getOutput().away, chosen: out.getOutput().chosen?.id };
    navigator.mediaDevices.enumerateDevices = real;
    navigator.mediaDevices.dispatchEvent(new Event('devicechange')); await wait(500);
    const back = { sink: sink(), away: out.getOutput().away }, kept = JSON.parse(localStorage.getItem('sw5:output')!).id;
    await out.chooseOutput(null);
    return { named, devices, before, chosen, delay, again, gone, back, kept, last: sink(), stored: localStorage.getItem('sw5:output') };
  });
  console.log(JSON.stringify(r));
  const id = r.devices[0]?.id;
  expect(r.named).toBe(true); expect(id).toBeTruthy();
  expect(r).toMatchObject({ before: '', chosen: id, delay: null, again: id, gone: { sink: '', away: true, chosen: id }, back: { sink: id, away: false }, kept: id, last: '', stored: null });
});
