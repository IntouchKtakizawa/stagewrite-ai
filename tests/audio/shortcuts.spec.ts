// Reads every command out of the running app, one editor after another, and compares them with the list that the
// shortcut sheet and docs/studio-5/SHORTCUTS.md are made of. `npm run shortcuts` writes both anew.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { Row } from '../../src/features/help/sheet';
import type { Place } from '../../src/app/keys';

type Live = { id: string; menu: Row[2]; label: string; keys: string[] };
const EDITORS = ['chords', 'piano', 'score', 'drums', 'mixer', 'lyrics', 'audio', 'sampler'] as const;

/** Names that follow what is selected or playing, said once for every case. */
const NAMES: Readonly<Record<string, string>> = {
  'play.toggle': 'Play or stop', 'play.record': 'Record, or stop recording', 'view.theme': 'Change between light and dark', 'view.side': 'Two editors side by side',
  'song.mute': 'Mute the track', 'song.solo': 'Solo the track', 'song.trackdelete': 'Delete the track', 'song.trackrename': 'Rename the track', 'song.freeze': 'Freeze the track', 'song.bounce': 'Bounce the track',
  'edit.copy@chords': 'Copy chord, or all chords', 'chord.lock': 'Lock or unlock chord', 'notes.toScale': 'Move notes into the scale', 'view.fit': 'Zoom to fit, or to the selected notes',
  'notes.up': 'Up a semitone', 'notes.down': 'Down a semitone', 'notes.scaleUp': 'Up a scale step', 'notes.scaleDown': 'Down a scale step',
  'score.input': 'Write notes, or stop', 'score.done': 'Stop writing notes, or clear the selection', 'score.rest': 'Write a rest, or turn notes into rests',
};
/** Not a command to choose: it is only there while an update waits. */
const LEFT_OUT = new Set(['help.update']);

async function read(page: Page, ui: object): Promise<Live[]> {
  await page.goto('./');
  await page.evaluate((u) => localStorage.setItem('sw3:workspace', JSON.stringify(u)), { level: 'advanced', inspectorOpen: true, ...ui });
  await page.reload();
  await expect(page.locator('.topbar')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.pane-loading')).toHaveCount(0, { timeout: 30_000 });
  const now = () => page.evaluate(async () => {
    const { getCommands } = await import(/* @vite-ignore */ `${location.origin}/src/app/commands.ts`) as typeof import('../../src/app/commands');
    return getCommands().map((c) => ({ id: c.id, menu: c.menu, label: c.label, keys: c.given ?? [] }));
  });
  // Every part registers its commands when it is ready. Two looks that agree mean that all of them are.
  let last = await now();
  await expect(async () => { await page.waitForTimeout(400); const next = await now(), same = JSON.stringify(next) === JSON.stringify(last); last = next; expect(same).toBe(true); expect(next.length).toBeGreaterThan(20); }).toPass({ timeout: 20_000 });
  return last;
}

test('the list of keys is the list of commands', async ({ page }) => {
  const other = [await read(page, { mode: 'learn' }), await read(page, { mode: 'projects' })], open = [];
  for (const editor of EDITORS) open.push(await read(page, { mode: 'studio', editor, pane: 'editor' }));
  const rows: Row[] = [], has = (list: Live[], id: string) => list.some((c) => c.id === id);
  const put = (place: Place, list: Live[]) => { for (const c of list) if (!LEFT_OUT.has(c.id)) rows.push([place, c.id, c.menu, (NAMES[`${c.id}@${place}`] ?? NAMES[c.id] ?? c.label).replace('…', ''), c.keys]); };
  const everywhere = open[0].filter((c) => [...other, ...open].every((l) => has(l, c.id))), song = open[0].filter((c) => !has(everywhere, c.id) && open.every((l) => has(l, c.id)));
  put('app', everywhere);
  put('song', song);
  EDITORS.forEach((e, i) => put(e, open[i].filter((c) => !has(everywhere, c.id) && !has(song, c.id))));
  put('projects', other[1].filter((c) => !has(everywhere, c.id)));

  // Nobody can press one key for two things in one place.
  for (const [i, a] of rows.entries()) for (const b of rows.slice(i + 1)) if (a[0] === b[0]) for (const k of a[4]) if (b[4].includes(k) && !(k.startsWith('Arrow') && a[0] === 'piano')) expect.soft(`${a[1]} and ${b[1]} in ${a[0]}`, k).toBe('');

  const q = (s: string) => `'${s.replace(/[\\']/g, '\\$&')}'`;
  const code = `// Written by \`npm run shortcuts\` from the commands of the running app. Do not edit it by hand.\nimport type { Row } from './sheet';\n\nexport const CATALOGUE: readonly Row[] = [\n${rows.map(([p, id, menu, label, keys]) => `  [${[p, id, menu, label].map(q).join(', ')}, [${keys.map(q).join(', ')}]],`).join('\n')}\n];\n`;
  const text = await page.evaluate(async (r) => (await import(/* @vite-ignore */ `${location.origin}/src/features/help/sheet.ts`) as typeof import('../../src/features/help/sheet')).toMarkdown(r), rows);
  const guide = fileURLToPath(new URL('../../docs/studio-5/USER-GUIDE.md', import.meta.url)), old = await readFile(guide, 'utf8');
  const steps = await page.evaluate(async (r) => {
    const [sheet, help] = await Promise.all([import(/* @vite-ignore */ `${location.origin}/src/features/help/sheet.ts`) as Promise<typeof import('../../src/features/help/sheet')>, import(/* @vite-ignore */ `${location.origin}/src/features/help/topics.ts`) as Promise<typeof import('../../src/features/help/topics')>]);
    return { start: sheet.GUIDE_START, end: sheet.GUIDE_END, text: sheet.guideSteps(r, help.TOPICS) };
  }, rows);
  const files = [['../../src/features/help/catalogue.ts', code], ['../../docs/studio-5/SHORTCUTS.md', text],
    ['../../docs/studio-5/USER-GUIDE.md', old.slice(0, old.indexOf(steps.start)) + steps.text + old.slice(old.indexOf(steps.end) + steps.end.length)]] as const;
  for (const [path, want] of files) {
    const at = fileURLToPath(new URL(path, import.meta.url));
    if (process.env.WRITE_SHORTCUTS) await writeFile(at, want);
    else expect(await readFile(at, 'utf8'), `${path} is out of date: run npm run shortcuts`).toBe(want);
  }
});
