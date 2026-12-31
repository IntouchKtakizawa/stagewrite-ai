// Songs written with StageWrite 3 must sound exactly as they did. The fixture holds the level of
// every tenth of a second of four songs, measured with version 3.0.0 before the engine was rebuilt.
// To measure again: UPDATE_LEGACY=1 npx playwright test -c playwright.audio.config.ts legacy
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const FILE = new URL('./fixtures/legacy-levels.json', import.meta.url);
type Levels = Record<string, { frames: number; rms: number[]; peak: number; sum: number }>;

const n = (pitch: number, start: number, dur: number, vel = 90) => ({ pitch, start, dur, vel });
const track = (id: string, instrument: string, over = {}) => ({ id, name: id, instrument, volume: 0.8, pan: 0, ...over });
const chord = (root: number, quality = '', beats = 4) => ({ root, quality, beats });
const SONGS: Record<string, object> = {
  dense: {
    schemaVersion: 3, bpm: 120, genre: 'pop', tracks: [track('a', 'piano'), track('b', 'strings', { pan: -0.4 }), track('c', 'lead', { pan: 0.5, volume: 0.6 })],
    sections: [{ name: 'A', repeat: 2, bars: 2, chords: [chord(0), chord(7)], notes: {
      a: Array.from({ length: 32 }, (_, i) => n(60 + (i % 8) * 2, i * 120, 200)), b: [n(55, 0, 1900), n(59, 0, 1900), n(62, 1920, 1900)], c: [n(72, 480, 900), n(76, 1920, 1400, 120)] } }],
  },
  swing: { schemaVersion: 3, bpm: 96, genre: 'jazz', sections: [{ name: 'A', repeat: 1, bars: 4, chords: [chord(2, 'm7'), chord(7, '7'), chord(0, 'maj7'), chord(9, '7')] }] },
  muted: {
    schemaVersion: 3, bpm: 140, genre: 'rock', tracks: [track('a', 'organ', { mute: true }), track('b', 'epiano', { solo: true })], playback: { mute: { drums: true } },
    sections: [{ name: 'A', repeat: 1, bars: 2, chords: [chord(4, 'm'), chord(0)], notes: { a: [n(60, 0, 1900)], b: [n(64, 0, 900), n(67, 960, 900)] } }],
  },
  waltz: { schemaVersion: 3, bpm: 170, genre: 'folk', timeSig: { num: 3, den: 4 }, sections: [{ name: 'A', repeat: 2, bars: 4, chords: [chord(7, '', 3), chord(0, '', 3), chord(2, '7', 3), chord(7, '', 3)] }] },
};

test('songs from version 3 sound the same', async ({ page }) => {
  await page.goto('/');
  const levels = await page.evaluate(async (songs) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { parseProject } = await load('/src/state/schema.ts');
    const { renderArrangement } = await load('/src/audio/arrange.ts');
    const { mixLevels } = await load('/src/audio/mix.ts');
    const { renderPcm } = await load('/src/audio/renderAudio.ts');
    const out: Levels = {};
    for (const [name, song] of Object.entries(songs)) {
      const p = parseProject(song);
      const pcm = await renderPcm(renderArrangement(p), { bpm: p.bpm, humanize: p.playback.humanize, mix: mixLevels(p), sampleRate: 48000, bits: 24, project: p }) as Float32Array[];
      const rms: number[] = [];
      let peak = 0, sum = 0;
      for (const ch of pcm) for (let at = 0; at < ch.length; at += 4800) {
        let s = 0;
        for (const x of ch.subarray(at, at + 4800)) { s += x * x; sum += x; if (Math.abs(x) > peak) peak = Math.abs(x); }
        rms.push(Number(Math.sqrt(s / 4800).toFixed(6)));
      }
      out[name] = { frames: pcm[0].length, rms, peak, sum };
    }
    return out;
  }, SONGS);
  if (process.env.UPDATE_LEGACY || !existsSync(FILE)) { writeFileSync(FILE, JSON.stringify(levels)); return; }
  const want = JSON.parse(readFileSync(FILE, 'utf8')) as Levels;
  for (const [name, w] of Object.entries(want)) {
    const got = levels[name];
    expect(got.frames, name).toBe(w.frames);
    expect(got.peak, name).toBeCloseTo(w.peak, 3);
    const worst = Math.max(...w.rms.map((x, i) => Math.abs(x - got.rms[i])));
    expect(worst, `${name}: largest change in level`).toBeLessThan(0.0005);
  }
});
