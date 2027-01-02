// Writes every beat as a WAV file, made the way the export makes one, with its song beside it.
//   BEATS_OUT    folder for the files. It is made when it is not there.
//   BEATS_ONLY   ids to render, or their beginnings, with commas between them.
//   BEATS_OLD    1 to ask for the styles that version 6.0 had.
//   BEATS_STEMS  1 to measure every track by itself, too.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { BRIEFS } from './briefs';

const OUT = process.env.BEATS_OUT, ONLY = process.env.BEATS_ONLY?.split(',').filter(Boolean), OLD = process.env.BEATS_OLD === '1', STEMS = process.env.BEATS_STEMS === '1';

for (const { id } of BRIEFS.filter((b) => !ONLY || ONLY.some((o) => b.id.startsWith(o)))) test(id, async ({ page }) => {
  if (!OUT) throw new Error('Say where the files go: BEATS_OUT=<folder>');
  page.on('pageerror', (e) => console.log(`${id}: ${e.message}`));
  await page.goto('/'); await page.locator('.topbar').waitFor();
  const began = Date.now();
  const r = await page.evaluate(async ([id, old, stems]) => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ BRIEFS, settingsOf }, { generateSong, defaultsFor }, { renderArrangement }, { renderPcm }, { mixLevels }, { encodeWav }, { performed }, { measureLoudness }, { stemsOf }] = await Promise.all(
      ['/tests/beats/briefs.ts', '/src/music/generate/index.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/wav.ts', '/src/audio/performance/index.ts', '/src/audio/fx/loudness.ts', '/src/audio/stems.ts'].map(load));
    const brief = BRIEFS.find((b: { id: string }) => b.id === id), p = generateSong(settingsOf(brief, old, defaultsFor), brief.seed), arr = performed(renderArrangement(p));
    const render = (project: typeof p, mix: unknown) => renderPcm(arr, { bpm: p.bpm, humanize: p.playback.humanize, mix, project, sampleRate: 48000, bits: 16 }) as Promise<Float32Array[]>;
    const pcm = await render(p, mixLevels(p)), l = measureLoudness(pcm, 48000), parts: Record<string, number> = {};
    if (stems) for (const s of stemsOf(p, arr, 'tracks')) parts[s.id] = +measureLoudness(await render(s.project, s.mix), 48000).integrated.toFixed(1);
    const bytes = new Uint8Array(await (await encodeWav(pcm, 48000, 16)).arrayBuffer()), text: string[] = [];
    for (let i = 0; i < bytes.length; i += 32766) text.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 32766))));
    return { song: JSON.stringify(p), wav: text.join(''), lufs: +l.integrated.toFixed(1), peak: +l.truePeak.toFixed(1), seconds: pcm[0].length / 48000, parts };
  }, [id, OLD, STEMS] as const);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `${id}.wav`), Buffer.from(r.wav, 'base64'));
  writeFileSync(join(OUT, `${id}.json`), r.song);
  console.log(`${id}: ${r.seconds.toFixed(0)} s, ${r.lufs} LUFS, ${r.peak} dBTP, made in ${((Date.now() - began) / 1000).toFixed(0)} s ${Object.entries(r.parts).map(([k, v]) => `${k.slice(4)} ${v}`).join(' ')}`);
  expect(r.lufs).toBeGreaterThan(-40);
});
