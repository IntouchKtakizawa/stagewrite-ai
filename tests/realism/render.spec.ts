// Writes every phrase as a WAV file of 24 bits, made the way the export makes one, with its score beside it. The
// score is what scripts/realism-metrics.mjs measures the sound against.
//   REALISM_OUT      folder for the files. It is made when it is not there.
//   REALISM_ONLY     ids to render, with commas between them. All of them without it.
//   REALISM_UPGRADE  1 to play the phrases as version 6 plays them: see after.ts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const OUT = process.env.REALISM_OUT, ONLY = process.env.REALISM_ONLY?.split(',').map((s) => s.trim()).filter(Boolean), UPGRADE = process.env.REALISM_UPGRADE === '1';

interface Score { id: string; family: string; sound: string; made: string; bpm: number; seconds: number; humanized: boolean; peak: number; over: number; notes: { t: number; off: number; delay?: number; vel: number; key: string }[] }

const ids = (page: Page) => page.evaluate(async () => {
  const load = (p: string) => import(/* @vite-ignore */ p);
  return (await load('/tests/realism/phrases.ts')).PHRASES.map((p: { id: string }) => p.id) as string[];
});
const render = (page: Page, id: string, upgrade: boolean) => page.evaluate(async ([id, upgrade]) => {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const [{ PHRASES, madeWith }, { renderArrangement }, { renderPcm, measure }, { mixLevels }, { encodeWav }, { tempoOf }, { performed }, { asInVersion6 }] = await Promise.all(
    ['/tests/realism/phrases.ts', '/src/audio/arrange.ts', '/src/audio/renderAudio.ts', '/src/audio/mix.ts', '/src/audio/wav.ts', '/src/music/tempo.ts', '/src/audio/performance/index.ts', '/tests/realism/after.ts'].map(load));
  const phrase = PHRASES.find((p: { id: string }) => p.id === id), plain = phrase.project(), p = !upgrade ? plain : phrase.upgrade ? phrase.upgrade(plain) : asInVersion6(plain, phrase.sound.split(', '), id), arr = performed(renderArrangement(p)), tempo = tempoOf(p);
  // A pad without a sound would be a hole in the phrase that nobody notices.
  for (const t of p.tracks) if (t.patch?.type === 'pads') for (const n of p.sections.flatMap((s: { notes: Record<string, { pitch: number }[]> }) => s.notes[t.id] ?? [])) if (!t.patch.pads.some((x: { note: number }) => x.note === n.pitch)) throw new Error(`${id}: nothing plays key ${n.pitch}`);
  // The settings of the export: see optionsOf in features/io/exportAudio.ts.
  const pcm = await renderPcm(arr, { bpm: p.bpm, humanize: p.playback.humanize, mix: mixLevels(p), project: p, sampleRate: 48000, bits: 24 }), { peak, over } = measure(pcm);
  const bytes = new Uint8Array(await (await encodeWav(pcm, 48000, 24)).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  const score: Score = {
    id, family: phrase.family, sound: phrase.sound, made: madeWith(phrase), bpm: p.bpm, seconds: tempo.seconds(arr.total), humanized: p.band.length > 0 && p.playback.humanize, peak, over,
    notes: arr.notes.map((n: { tick: number; dur: number; delay?: number; vel: number; channel: string; drum?: string; pitch: number; play?: { shift: number } }) => ({ t: tempo.seconds(n.tick) + (n.play?.shift ?? 0), off: (n.play?.shift ?? 0) + tempo.seconds(n.tick + n.dur), ...(n.delay ? { delay: n.delay } : {}), vel: n.vel, key: `${n.channel}:${n.drum ?? n.pitch}` })),
  };
  return { wav: btoa(text), score };
}, [id, upgrade] as const);

test('every phrase is written as a file', async ({ page }) => {
  if (!OUT) throw new Error('Say where the files go: REALISM_OUT=<folder>');
  mkdirSync(OUT, { recursive: true });
  await page.goto('/');
  const all = await ids(page), unknown = (ONLY ?? []).filter((id) => !all.includes(id));
  expect(new Set(all).size, 'every id is used once').toBe(all.length);
  expect(unknown, 'phrases that do not exist').toEqual([]);
  for (const id of ONLY ?? all) await test.step(id, async () => {
    const { wav, score } = await render(page, id, UPGRADE), seconds = (Buffer.byteLength(wav, 'base64') - 44) / 288000;
    expect.soft(score.peak, `${id} is silent`).toBeGreaterThan(0.01);
    expect.soft(seconds, `${id} lasts ${seconds.toFixed(1)} s`).toBeGreaterThan(6);
    expect.soft(score.seconds, `${id} has ${score.seconds.toFixed(1)} s of music`).toBeLessThanOrEqual(14);
    writeFileSync(join(OUT, `${id}.wav`), Buffer.from(wav, 'base64'));
    writeFileSync(join(OUT, `${id}.json`), `${JSON.stringify(score, null, 1)}\n`);
  });
});

test('the same phrase is the same sound each time', async ({ page }) => {
  await page.goto('/');
  const samples = (wav: string) => { const b = Buffer.from(wav, 'base64'); return Array.from({ length: (b.length - 44) / 3 }, (_, i) => b.readIntLE(44 + i * 3, 3) / 8388607); };
  for (const id of ['guitar-strum-nylon', 'piano-chords']) {
    const a = samples((await render(page, id, false)).wav), b = samples((await render(page, id, false)).wav);
    expect(b.length, id).toBe(a.length);
    // The browser adds voices in no fixed order, so the last bit may differ. Anything more would be a difference in the playing.
    expect(a.reduce((w, v, i) => Math.max(w, Math.abs(v - b[i])), 0), id).toBeLessThan(1e-5);
  }
});
