#!/usr/bin/env node
// Sets `sound.level` of every instrument so that it is as loud as the built-in one it stands beside, from what
// tests/realism/level.spec.ts measured:  node scripts/library/level.mjs <folder with levels.json>
// Writes the recipe and the set. The recordings stay as they are.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..');
/** LUFS of a line of the built-in instruments, which differ less than these borders. Drums are measured with a beat. */
const LOW = -30.5, HIGH = -27, KIT = -24, PERCUSSION = -27, PEAK = -6;
/** Judged in a beat beside the kit they stand in for, which one measured stroke after another cannot tell. */
const BY_BEAT = new Set(['kit-virtuosity', 'kit-brush', 'percussion']);
for (const x of JSON.parse(readFileSync(join(process.argv[2], 'levels.json'), 'utf8'))) {
  if (BY_BEAT.has(x.id)) continue;
  const aim = x.family === 'drums' ? KIT : x.family === 'percussion' ? PERCUSSION : Math.min(x.family === 'bass' ? HIGH + 3 : HIGH, Math.max(LOW, x.was ?? -28));
  // Short hard strokes have little loudness and high peaks: the peaks decide.
  const change = Math.min(aim - x.lufs, PEAK - x.peak), level = Math.round((x.level + change) * 2) / 2;
  if (Math.abs(level - x.level) < 0.75) continue;
  const set = join(root, 'src/audio/library/sets', `${x.id}.json`), recipe = join(here, 'recipes', `${x.id}.mjs`);
  const a = readFileSync(set, 'utf8'), b = readFileSync(recipe, 'utf8'), c = a.replace(/("level": )-?[\d.]+/, `$1${level}`), d = b.replace(/\blevel: -?[\d.]+/, `level: ${level}`);
  if (a === c || b === d) { console.error(`${x.id}: no level to change`); process.exitCode = 1; continue; }
  writeFileSync(set, c); writeFileSync(recipe, d);
  console.log(`${x.id}: ${x.level} to ${level}`);
}
