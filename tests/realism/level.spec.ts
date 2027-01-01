// How loud every instrument of the library is beside the built-in ones of before version 6, for `sound.level` in
// its recipe. Writes one line for each to REALISM_OUT/levels.json. Strokes of one strength over the middle of
// its range, each as long as the instrument usually holds a note.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const OUT = process.env.REALISM_OUT, ONLY = process.env.REALISM_ONLY?.split(',').filter(Boolean);

test('every instrument is measured', async ({ page }) => {
  if (!OUT) throw new Error('Say where the file goes: REALISM_OUT=<folder>');
  await page.goto('/');
  const list = await page.evaluate(async (only) => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const [{ LIBRARY }, { patchOf }, { renderArrangement }, { renderPcm, measure }, { mixLevels }, { emptyProject, newTrack }, { measureLoudness }] = await Promise.all(
      ['/src/audio/library/catalogue.ts', '/src/audio/library/assign.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/state/project.ts', '/src/audio/fx/loudness.ts'].map(load));
    const loud = async (patch: unknown, instrument: string, pitches: number[]) => {
      const e = emptyProject(), t = { ...newTrack(instrument, 'x'), id: 't', patch, volume: 0.8 };
      const notes = pitches.map((pitch, i) => ({ id: `n${i}`, pitch, start: i * 480, dur: 440, vel: 92 }));
      const p = { ...e, bpm: 90, tracks: [t], sections: [{ ...e.sections[0], bars: Math.ceil(pitches.length / 4), notes: { t: notes } }] };
      const pcm = await renderPcm(renderArrangement(p), { bpm: 90, humanize: false, mix: mixLevels(p), project: p, sampleRate: 48000, bits: 24, tail: 0.5 });
      return { lufs: measureLoudness(pcm, 48000).integrated, peak: 20 * Math.log10(measure(pcm).peak) };
    };
    const out: Record<string, unknown>[] = [];
    for (const info of LIBRARY.filter((x: { id: string }) => !only || only.includes(x.id))) {
      const [lo, hi] = info.range, drums = info.family === 'drums' || info.family === 'percussion', home = info.home;
      const near = (k: number) => { while (k < lo) k += 12; while (k > hi) k -= 12; return k; };
      const pitches = drums ? [36, 42, 38, 42, 36, 42, 38, 46] : [0, 4, 7, 12, 7, 4, 0, -5].map((d) => near(home + d));
      const now = await loud(patchOf(info.id), 'piano', pitches), was = drums || info.like === 'drums' ? null : await loud(null, info.like, pitches);
      out.push({ id: info.id, family: info.family, like: info.like, level: info.sound.level, lufs: +now.lufs.toFixed(1), peak: +now.peak.toFixed(1), was: was && +was.lufs.toFixed(1) });
    }
    return out;
  }, ONLY);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'levels.json'), JSON.stringify(list, null, 1));
  for (const x of list) { console.log(JSON.stringify(x)); expect.soft(x.lufs as number, `${x.id} is silent`).toBeGreaterThan(-50); }
});
