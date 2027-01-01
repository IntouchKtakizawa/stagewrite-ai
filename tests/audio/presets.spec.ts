// Every preset of the synthesiser, played and measured: is it heard, in tune, clean, as loud as the
// others and different from them? Run with LEVELS=1 to write the level of
// each preset that has none yet. Those that have one keep it, because songs are mixed around it: LEVELS=all measures them anew.
import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { NEW_SOUNDS } from '../../src/state/format';
import { TRIMS } from '../../src/audio/instruments/presets/levels';
import type * as Measure from './measure';

/** LUFS, momentary, of one note at 80% velocity. About that of the recorded instruments. */
const TARGET = -23;
/** dB between two sounds, on average over colour, time, movement and width, under which they count as the same. */
const ALIKE = 2;
type Row = Awaited<ReturnType<typeof Measure.check>>;
const measure = async (page: Page, ids: string[]): Promise<Row[]> => page.evaluate(async (some) => {
  const m = (await import(/* @vite-ignore */ '/tests/audio/measure.ts' as string)) as typeof Measure, out = [];
  for (const id of some) out.push(await m.check(id));
  return out;
}, ids);
/** Difference in dB over everything that is heard in at least one of the two. */
const apart = (a: number[], b: number[]) => { let s = 0, n = 0; a.forEach((v, i) => { if (v > -44 || b[i] > -44) { s += (v - b[i]) ** 2; n++; } }); return Math.sqrt(s / n); };

test('presets sound, in tune, clean, evenly loud and unlike each other', async ({ page, context }) => {
  test.setTimeout(600_000);
  await page.goto('/');
  const ids = await page.evaluate(async () => ((await import(/* @vite-ignore */ '/tests/audio/measure.ts' as string)) as typeof Measure).presetIds());
  if (process.env.REPORT) console.log(await page.evaluate(async () => JSON.stringify(await ((await import(/* @vite-ignore */ '/tests/audio/measure.ts' as string)) as typeof Measure).bandLoudness())));
  const rows: Row[] = [];
  // A few pages at once, as one would leave the other processors idle.
  const todo = Array.from({ length: Math.ceil(ids.length / 15) }, (_, i) => ids.slice(i * 15, i * 15 + 15));
  await Promise.all([page, ...await Promise.all([1, 2].map(async () => { const p = await context.newPage(); await p.goto('/'); return p; }))].map(async (p) => { for (let some = todo.shift(); some; some = todo.shift()) rows.push(...await measure(p, some)); }));
  rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));

  const pairs = rows.flatMap((a, i) => rows.slice(i + 1).map((b) => ({ a: a.id, b: b.id, d: apart(a.print, b.print) }))).sort((x, y) => x.d - y.d);
  if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify({ rows: rows.map((r) => r), pairs: pairs.slice(0, 150), middle: pairs[pairs.length >> 1].d }));
  if (process.env.LEVELS) {
    const trims = rows.map((r) => `  '${r.id}': ${(process.env.LEVELS !== 'all' && r.id in TRIMS ? TRIMS[r.id] : r.trim + Math.min(TARGET - r.loudness, -1 - r.chordPeak)).toFixed(1)},`).join('\n');
    writeFileSync('src/audio/instruments/presets/levels.ts', `// Written by tests/audio/presets.spec.ts (LEVELS=1), from what it measured. Do not edit by hand.\n/** dB that bring each preset to one loudness. */\nexport const TRIMS: Readonly<Record<string, number>> = {\n${trims}\n};\n`);
    return;
  }
  const wrong = (what: string, bad: (r: Row) => boolean, say: (r: Row) => unknown) => expect.soft(rows.filter(bad).map((r) => `${r.id} ${say(r)}`), what).toEqual([]);
  wrong('broken samples', (r) => r.nan, () => '');
  wrong('loudness within 3 dB', (r) => r.loudness < TARGET - 2.5 || r.loudness > TARGET + 0.5, (r) => r.loudness);
  // Version 5 holds its sounds closer together.
  wrong('loudness of the new ones within 1.5 dB', (r) => NEW_SOUNDS.has(r.id) && Math.abs(r.loudness - TARGET) > 1.5, (r) => r.loudness);
  wrong('clipping with three keys at full velocity', (r) => r.chordPeak > -0.3, (r) => r.chordPeak);
  wrong('off centre', (r) => r.dc > -60, (r) => r.dc);
  wrong('sound left at the end', (r) => r.tail > -66 || r.step > -60, (r) => `${r.tail} ${r.step}`);
  wrong('out of tune', (r) => !r.id.startsWith('fx-') && (Math.abs(r.cents) > r.spread || r.clear < 6), (r) => `${r.cents} cents, ${r.clear} dB clear`);
  // The measure is worth something only if it calls the same sound the same.
  const [one, two] = await page.evaluate(async () => ((await import(/* @vite-ignore */ '/tests/audio/measure.ts' as string)) as typeof Measure).twins());
  expect(apart(one, two)).toBeLessThan(ALIKE / 4);
  expect(pairs[pairs.length >> 1].d).toBeGreaterThan(ALIKE * 4);
  expect.soft(pairs.filter((p) => p.d < ALIKE).map((p) => `${p.a} ${p.b} ${p.d.toFixed(2)}`), 'too much alike').toEqual([]);
  expect(rows.length).toBeGreaterThanOrEqual(250);
});
