// The list of keys: how it is grouped, and how it is written out as a page for docs/studio-5/SHORTCUTS.md.
import { keyLabel, MENUS, type Command, type MenuId } from '../../app/commands';
import { keysFor, type Keyed, type OwnKeys, type Place } from '../../app/keys';
import type { Topic } from './topics';

/** A command as the catalogue has it: where it answers, its id, its menu, its name and the keys it comes with. */
export type Row = readonly [place: Place, id: string, menu: MenuId, label: string, keys: readonly string[]];
export interface Line extends Keyed { menu: MenuId; given: readonly string[]; own: boolean }

export const PLACES: readonly { id: Place; label: string; about: string }[] = [
  { id: 'app', label: 'Everywhere', about: 'These answer on every page, unless an open editor uses the same key.' },
  { id: 'song', label: 'Song and timeline', about: 'These answer while the song shows, whichever editor is open.' },
  { id: 'chords', label: 'Chords', about: '' },
  { id: 'piano', label: 'Piano roll', about: '' },
  { id: 'score', label: 'Score', about: '' },
  { id: 'drums', label: 'Drums', about: '' },
  { id: 'mixer', label: 'Mixer', about: '' },
  { id: 'lyrics', label: 'Lyrics', about: '' },
  { id: 'audio', label: 'Audio', about: '' },
  { id: 'sampler', label: 'Sampler', about: '' },
  { id: 'projects', label: 'Projects', about: '' },
];
export const placeName = (p: Place) => PLACES.find((x) => x.id === p)!.label;

/** The catalogue with the keys that hold now. What is running is asked first, so a key that has just changed is right too. */
export function linesOf(rows: readonly Row[], live: readonly Command[], own: OwnKeys): Line[] {
  const now = new Map(live.map((c) => [c.id, c])), known = new Set(rows.map((r) => r[1]));
  const extra = live.filter((c) => !known.has(c.id) && c.keys?.length).map((c): Row => ['app', c.id, c.menu, c.label, c.given ?? []]);
  return [...rows, ...extra].map(([place, id, menu, label, keys]) => {
    // The piano roll and the chords each have a Copy. Only a command that is in one place can be asked while it runs.
    const alone = rows.filter((r) => r[1] === id).length < 2, given = (alone && now.get(id)?.given) || keys;
    // Some commands give a key away while something is selected, so the longer list is the whole truth.
    const full = given.length < keys.length ? keys : given;
    return { place, id, menu, label, given: full, own: own.has(id), keys: keysFor(id, [...full]) ?? [] };
  });
}

/** The lines of a place under the menus they are in, in the order of the menu bar. */
export const byMenu = (lines: readonly Line[]) => MENUS.flatMap((menu) => { const list = lines.filter((l) => l.menu === menu); return list.length ? [{ menu, list }] : []; });

const cell = (text: string) => text.replace(/[|\\]/g, '\\$&');
export function toMarkdown(rows: readonly Row[]): string {
  const keys = (list: readonly string[], mac: boolean) => list.map((k) => `\`${keyLabel(k, mac)}\``).join(' or ');
  const out = ['# Keyboard shortcuts', '', '<!-- Written by `npm run shortcuts` from the commands of the app. Do not edit it by hand. -->', '',
    'These are the keys that StageWrite Studio comes with. Press `?` in the app to see them, to find one, and to choose keys of your own.', '',
    'Where two places use one key, an open editor goes first, then the timeline, then the rest of the app. While the timeline has the focus, its keys for regions go first.', '',
    'Some keys work inside a control and are not listed: the arrow keys on knobs, faders, lanes and lists, the keys that play pads and drums, and `Tab` and `Enter`.'];
  for (const place of PLACES) {
    const here = rows.filter((r) => r[0] === place.id && r[4].length);
    if (!here.length) continue;
    out.push('', `## ${place.label}`, '', '| Command | Mac | Windows and Linux |', '| --- | --- | --- |');
    for (const menu of MENUS) for (const r of here.filter((x) => x[2] === menu)) out.push(`| ${cell(r[3])} | ${cell(keys(r[4], true))} | ${cell(keys(r[4], false))} |`);
  }
  return `${out.join('\n')}\n`;
}

export const GUIDE_START = '<!-- Steps written by `npm run shortcuts` from the help of the app. -->', GUIDE_END = '<!-- End of the steps. -->';
/** The step by step help as text, for docs/studio-5/USER-GUIDE.md. */
export function guideSteps(rows: readonly Row[], topics: readonly Topic[]): string {
  const key = (_: string, id: string) => { const k = rows.find((r) => r[1] === id)?.[4][0]; return k ? `\`${keyLabel(k, false)}\`` : id; };
  return [GUIDE_START, ...topics.flatMap((t) => ['', `### ${t.label}`, '', ...t.steps.map((s, i) => `${i + 1}. ${s.text.replace(/\{([\w.]+)\}/g, key)}`)]), '', GUIDE_END].join('\n');
}
