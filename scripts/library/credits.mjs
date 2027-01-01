#!/usr/bin/env node
// Writes who made the recordings of the library into SAMPLE-LICENSES.md and public/licences.txt, from the sets
// themselves. Run it after a set was built:  node scripts/library/credits.mjs   (--check only says if it is due)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), dir = join(root, 'src/audio/library/sets');
const sets = readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const mb = (n) => `${(n / 1e6).toFixed(1)} MB`, FROM = '<!-- library:start -->', TO = '<!-- library:end -->';
/** Licences that ask for a link to their text. */
const TEXTS = { 'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/', 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/' };
const textOf = (s) => Object.entries(TEXTS).find(([n]) => s.source.licence.replaceAll('-', ' ').includes(n))?.[1];
const md = [
  FROM, '## Instrument library', '',
  'Written by `scripts/library/credits.mjs` from `src/audio/library/sets`. The exact files that were taken, with their SHA-256, are in `scripts/library/sources`. Every recording was cut, evened out in loudness and stored as 16-bit FLAC by `scripts/library/build.mjs`.', '',
  '| Instrument | Folder in `public/samples/lib` | Recordings | Size | Source | Author | Licence | Version |', '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ...sets.map((s) => `| ${s.name} | \`${s.id}@${s.rev}\` | ${s.recordings} | ${mb(s.bytes[2])} | [${s.source.title}](${s.source.url}) | ${s.source.author} | ${textOf(s) ? `[${s.source.licence}](${textOf(s)})` : s.source.licence} | \`${s.source.version}\` |`), '',
  'What was changed, and the credit that goes with a song:', '',
  ...sets.map((s) => `- ${s.name}: ${s.source.changes}${s.source.credit ? ` Credit: \`${s.source.credit}\`` : ''}`), '', TO,
].join('\n');
const txt = [
  '===== Recorded instruments =====', '',
  ...sets.map((s) => `${s.name}: ${s.source.title}, ${s.source.author}. ${s.source.licence}${textOf(s) ? `, ${textOf(s)}` : ''}.\n  ${s.source.url}\n  Changed: ${s.source.changes}${s.source.credit ? `\n  ${s.source.credit}` : ''}`), '', '===== End of recorded instruments =====',
].join('\n');

const put = (file, next, from, to, place) => {
  const path = join(root, file), was = readFileSync(path, 'utf8'), a = was.indexOf(from), b = was.indexOf(to);
  const now = a >= 0 && b > a ? was.slice(0, a) + next + was.slice(b + to.length) : place(was, next);
  if (now === was) return false;
  if (!process.argv.includes('--check')) writeFileSync(path, now);
  return true;
};
const due = [
  put('SAMPLE-LICENSES.md', md, FROM, TO, (was, next) => `${was.trimEnd()}\n\n${next}\n`),
  put('public/licences.txt', txt, '===== Recorded instruments =====', '===== End of recorded instruments =====', (was, next) => { const at = was.indexOf('\n\n') + 2; return `${was.slice(0, at)}${next}\n\n${was.slice(at)}`; }),
].some(Boolean);
if (process.argv.includes('--check') && due) { console.error('The credits are not those of the sets. Run node scripts/library/credits.mjs'); process.exit(1); }
console.log(`${sets.length} sets, ${mb(sets.reduce((n, s) => n + s.bytes[2], 0))}${due ? ', written' : ', nothing to change'}`);
