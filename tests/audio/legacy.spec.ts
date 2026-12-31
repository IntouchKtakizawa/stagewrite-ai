// Songs written with StageWrite 3 must sound exactly as they did. The fixture holds the level of
// every tenth of a second of four songs, measured with version 3.0.0 before the engine was rebuilt, and
// of two more, measured with version 4.0.0-beta.1 before version 5 changed anything.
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

const insert = (id: string, type: string, params = {}, over = {}) => ({ id, type, on: true, params, ...over });
const strip = (over = {}) => ({ inserts: [], sends: [], output: 'master', ...over });
const synth = (preset: string) => ({ type: 'synth', preset, name: preset, params: {} });
const pad = (note: number, sound: string) => ({ note, name: sound, sound, gain: 1 });
const line = (channel: string, target: string, points: [number, number, string][]) => ({ id: `${channel}-${target}`, channel, target, on: true, points: points.map(([tick, value, curve], i) => ({ id: `q${i}`, tick, value, curve })) });
/** What version 4 brought, except recordings. */
const SONGS4: Record<string, object> = {
  studio: {
    schemaVersion: 4, bpm: 118, genre: 'electronic', master: { style: 'clean', volume: 0.8 }, tempo: [{ id: 'x', tick: 3840, bpm: 92 }],
    tracks: [track('a', 'piano', { patch: synth('ep-tine') }), track('b', 'strings', { patch: synth('piano-felt'), pan: -0.5 }), track('d', 'piano', { kind: 'drum', patch: { type: 'pads', name: 'kit', pads: [pad(36, 'drum:studio-kick'), pad(38, 'drum:studio-snare')] } })],
    buses: [{ id: 'bus', name: 'Room', colour: 1, volume: 0.7, pan: 0.2, mute: false, solo: false }],
    strips: {
      a: strip({ inserts: [insert('i1', 'eq3'), insert('i2', 'compressor', {}, { side: 'd' })], sends: [{ bus: 'bus', level: 0.5, pre: false }] }),
      b: strip({ inserts: [insert('i3', 'chorus')], output: 'bus' }), bus: strip({ inserts: [insert('i4', 'reverb')] }), chords: strip({ inserts: [insert('i5', 'delay')] }), master: strip({ inserts: [insert('i6', 'limiter')] }),
    },
    automation: [line('a', 'volume', [[0, 0.2, 'smooth'], [3840, 0.9, 'hold'], [5760, 0.5, 'linear']]), line('b', 'pan', [[0, 0, 'linear'], [7680, 1, 'linear']])],
    patterns: [{ id: 'p', name: 'beat', steps: 16, swing: 0.3, humanize: 0, lanes: [{ note: 36, steps: [{ at: 0, vel: 110, prob: 1 }, { at: 7, vel: 90, prob: 1 }] }, { note: 38, steps: [{ at: 4, vel: 100, prob: 1 }, { at: 12, vel: 120, prob: 1 }] }] }],
    blocks: [{ id: 'k', trackId: 'd', patternId: 'p', start: 0, length: 7680 }],
    sections: [{ name: 'A', repeat: 1, bars: 4, chords: [chord(0), chord(9, 'm'), chord(5), chord(7)], notes: { a: Array.from({ length: 16 }, (_, i) => n(60 + (i % 5) * 3, i * 480, 400)), b: [n(48, 0, 3800), n(55, 3840, 3800)] } }],
  },
  metres: {
    schemaVersion: 4, bpm: 132, genre: 'rock', tracks: [track('a', 'lead', { patch: synth('ep-reed') })], playback: { solo: { bass: true, drums: true }, humanize: false },
    sections: [
      { name: 'A', repeat: 2, bars: 2, chords: [chord(4, 'm'), chord(0)], notes: { a: [n(64, 0, 1900)] } },
      { name: 'B', repeat: 1, bars: 2, timeSig: { num: 7, den: 8 }, chords: [chord(9, 'm', 3.5), chord(7, '', 3.5)], notes: { a: [n(69, 0, 1600), n(67, 1680, 1600)] } },
      { name: 'C', repeat: 1, bars: 2, timeSig: { num: 3, den: 4 }, chords: [chord(2, '', 3), chord(7, '', 3)] },
    ],
  },
};

for (const [version, songs, file] of [[3, SONGS, FILE], [4, SONGS4, new URL('./fixtures/v4-levels.json', import.meta.url)]] as const) test(`songs from version ${version} sound the same`, async ({ page }) => {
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
  }, songs);
  if (process.env.UPDATE_LEGACY || !existsSync(file)) { writeFileSync(file, JSON.stringify(levels)); return; }
  const want = JSON.parse(readFileSync(file, 'utf8')) as Levels;
  for (const [name, w] of Object.entries(want)) {
    const got = levels[name];
    expect(got.frames, name).toBe(w.frames);
    // Versions 3 and 4 made the first moments of a file too quiet, because the browser's compressor was
    // still waking up. Those may only have become louder, up to 9 dB. Everything after them is as it was.
    const half = w.rms.length / 2, waking = (i: number) => i % half < 4;
    for (const [i, x] of w.rms.entries()) if (waking(i)) { expect(got.rms[i], `${name}: start`).toBeGreaterThan(x - 0.0005); expect(got.rms[i], `${name}: start`).toBeLessThan(x * 2.9 + 0.0005); }
    expect(got.peak, name).toBeGreaterThan(w.peak - 0.0005);
    expect(got.peak, name).toBeLessThanOrEqual(1);
    const worst = Math.max(...w.rms.map((x, i) => (waking(i) ? 0 : Math.abs(x - got.rms[i]))));
    expect(worst, `${name}: largest change in level`).toBeLessThan(0.0005);
  }
});
