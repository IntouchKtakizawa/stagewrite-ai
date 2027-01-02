// How loud every sound is in what the generator writes for it, one part alone. The numbers feed LIFT in sound.ts.
//   LEVELS_OUT  file for the table, one line for each worker behind it.
import { appendFileSync } from 'node:fs';
import { test } from '@playwright/test';

const OUT = process.env.LEVELS_OUT, PARTS = 8;
for (let part = 0; part < PARTS; part++) test(`levels ${part + 1}`, async ({ page }) => {
  test.skip(!OUT);
  await page.goto('/'); await page.locator('.topbar').waitFor();
  const lines = await page.evaluate(async ([part, parts]) => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ generateSong, defaultsFor, STYLES }, { renderArrangement }, { renderPcm }, { performed }, { measureLoudness }, { stemsOf }, { PALETTES }, { STYLE }, { soundFor }] = await Promise.all(
      ['/src/music/generate/index.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/performance/index.ts', '/src/audio/fx/loudness.ts', '/src/audio/stems.ts', '/src/music/generate/palettes.ts', '/src/music/generate/styles.ts', '/src/music/generate/sound.ts'].map(load));
    const jobs: [string, string, string, string, string][] = [], seen = new Set<string>();
    for (const style of STYLES) for (const p of PALETTES[style]) for (const role of ['chords', 'pad', 'lead', 'counter']) for (const word of (p.sounds[role] ?? STYLE[style].sounds[role]).split(' ')) {
      const [id, moods] = word.split(':'), key = `${role} ${id}`;
      if (seen.has(key) || !STYLE[style].roles.includes(role)) continue;
      seen.add(key); jobs.push([style, p.id, role, id, moods?.split(',')[0] ?? p.moods[0]]);
    }
    const out: string[] = [];
    for (const [style, palette, role, id, mood] of jobs.filter((_, i) => i % parts === part)) {
      const set = { ...defaultsFor(style), palette, mood, seconds: 45 }, seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], seed = seeds.find((s) => soundFor(role, set, s).replace('rec-', '') === id);
      if (!seed) continue;
      const p = generateSong(set, seed), arr = performed(renderArrangement(p)), stem = stemsOf(p, arr, 'tracks').find((s: { id: string }) => s.id === `gen-${role}`);
      if (!stem) continue;
      const pcm = await renderPcm(arr, { bpm: p.bpm, humanize: p.playback.humanize, mix: stem.mix, project: stem.project, sampleRate: 44100, bits: 16 });
      out.push(`${role} ${id} ${style} ${measureLoudness(pcm, 44100).integrated.toFixed(1)}`);
    }
    return out;
  }, [part, PARTS] as const);
  appendFileSync(OUT!, `${lines.join('\n')}\n`);
});
