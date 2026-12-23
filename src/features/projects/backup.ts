// Backups of everything, and putting one back without replacing or doubling anything.
import { uid } from '../../music/theory';
import { getSong, listUserTemplates, loadFolders, putUserTemplates, sameSong, saveFolders, takenIds, upsertSongs, type UserTemplate } from '../../state/library';
import { parseProject, type Project } from '../../state/project';
import { allSongs, backupJson, readSongsJson } from '../io/songFiles';

const day = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const backupName = () => `stagewrite-backup-${day()}.json`;

/** An ordinary backup file, which any StageWrite can import, with the templates and folders added. */
export async function fullBackup(open: Project): Promise<{ json: string; songs: number; templates: number }> {
  const songs = allSongs(open);
  const templates = await listUserTemplates().catch(() => []);
  const file = JSON.parse(backupJson(songs)) as Record<string, unknown>;
  return { json: JSON.stringify({ ...file, templates, folders: loadFolders() }), songs: songs.length, templates: templates.length };
}

export interface RestorePlan {
  /** Songs that are not here at all. */
  missing: Project[];
  /** Songs that are here but have been changed since: the backup's version is added beside them. */
  different: Project[];
  same: number;
  templates: UserTemplate[];
  folders: string[];
  warnings: string[];
}

/** What a backup would add to the songs that are here. Nothing is changed yet. */
export async function planRestore(text: string, open: Project): Promise<RestorePlan> {
  const { songs, warnings } = readSongsJson(text);
  const raw = JSON.parse(text) as { templates?: unknown; folders?: unknown };
  const plan: RestorePlan = { missing: [], different: [], same: 0, templates: [], folders: [], warnings };
  const here = allSongs(open);
  // Restored before under another id or name. The date is compared first, because comparing songs is slow.
  const copied = (s: Project) => here.some((h) => h.createdAt === s.createdAt && h.id !== s.id && sameSong({ ...h, id: s.id, name: s.name }, s));
  const seen = new Set<string>();
  for (const s of songs) {
    const mine = s.id === open.id ? open : getSong(s.id);
    if ((mine && sameSong(mine, s)) || copied(s)) plan.same++;
    else if (mine || seen.has(s.id)) plan.different.push(s);
    else plan.missing.push(s);
    seen.add(s.id);
  }
  const have = await listUserTemplates().catch(() => []);
  if (Array.isArray(raw.templates)) for (const t of raw.templates as Partial<UserTemplate>[]) {
    const project = parseProject(t?.project);
    if (project && !have.some((h) => h.id === t.id)) plan.templates.push({ id: typeof t.id === 'string' && t.id ? t.id : uid() + uid(), name: String(t.name || project.name).slice(0, 80), at: Number(t.at) || Date.now(), project });
  }
  const known = new Set(loadFolders());
  if (Array.isArray(raw.folders)) plan.folders = raw.folders.filter((f): f is string => typeof f === 'string' && !!f.trim() && !known.has(f)).map((f) => f.slice(0, 40));
  return plan;
}

/** Add what the plan lists. A song whose id is in use comes in under a new one, so nothing is replaced. */
export async function runRestore(plan: RestorePlan): Promise<boolean> {
  const taken = takenIds();
  const add = [...plan.missing, ...plan.different.map((s) => ({ ...s, name: `${s.name.slice(0, 66)} (from backup)` }))].map((s) => {
    const song = taken.has(s.id) ? { ...s, id: uid() + uid() } : s;
    taken.add(song.id);
    return song;
  });
  const songs = !add.length || await upsertSongs(add);
  const templates = !plan.templates.length || await putUserTemplates(plan.templates);
  const folders = !plan.folders.length || await saveFolders((f) => [...f, ...plan.folders]);
  return songs && templates && folders;
}
