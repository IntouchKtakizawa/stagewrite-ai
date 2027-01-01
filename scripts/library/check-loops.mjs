#!/usr/bin/env node
// Listens to every loop of finished instruments the way they are played, and names those whose turn would be heard.
//   node scripts/library/check-loops.mjs <id> [<id> ...]
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode } from './audio.mjs';
import { judge } from './loops.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/samples/lib');
let bad = 0;
for (const id of process.argv.slice(2)) {
  const folder = readdirSync(root).filter((f) => f.startsWith(`${id}@`)).sort((a, b) => Number(a.split('@')[1]) - Number(b.split('@')[1])).at(-1), { zones } = JSON.parse(readFileSync(join(root, folder, 'zones.json'), 'utf8'));
  // One player is held to one pitch. A section, and a bow that trembles, have no single one.
  const info = JSON.parse(readFileSync(join(root, '../../../src/audio/library/sets', `${id}.json`), 'utf8')), solo = (z) => !info.tags.includes('ensemble') && z.art !== 'tremolo';
  const said = zones.filter((z) => z.loop).map((z) => ({ file: z.file, length: +(z.loop[1] - z.loop[0]).toFixed(2), ...judge(decode(join(root, folder, z.file)), z.loop, { midi: z.root - (z.tune ?? 0), solo: solo(z) }) }));
  const no = said.filter((s) => !s.ok), most = (k) => Math.max(0, ...said.map((s) => s[k]));
  bad += no.length;
  console.log(JSON.stringify({ id, loops: said.length, heard: no.length, shortest: said.length ? Math.min(...said.map((s) => s.length)) : 0, worst: Object.fromEntries(['join', 'wave', 'level', 'step', 'tone', 'pitch'].map((k) => [k, most(k)])) }));
  for (const s of no) console.log(`  ${JSON.stringify(s)}`);
}
process.exitCode = bad ? 1 : 0;
