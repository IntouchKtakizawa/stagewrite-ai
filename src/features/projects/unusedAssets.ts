// Finding sound files that nothing needs any more. Only ever a list: deleting is up to the user, and is
// checked again at that moment.
//
// The question is asked the careful way round. A file counts as used when its id appears anywhere in what
// StageWrite has stored, as text, so songs this version cannot read, versions, trash, templates and work
// waiting to be recovered all keep their files. If any of it cannot be read, there is no answer at all.
import { forgetAsset } from '../../audio/clips/buffers';
import { audioKeys, damagedAssets, deleteAssets, listAssets, listAudio, missingAssets, type AssetInfo } from '../../state/assets';
import { otherTabsOpen, storedTexts } from '../../state/library';
import type { Project } from '../../state/schema';

/** A file that has only just arrived may be on its way into a song. */
const SETTLE_MS = 5 * 60_000;

/** Files whose id is in none of the texts. */
export function filterUnused(assets: readonly AssetInfo[], texts: Iterable<string>, now = Date.now()): AssetInfo[] {
  const left = new Map(assets.filter((a) => now - a.created > SETTLE_MS).map((a) => [a.id, a]));
  // Ids made from contents are 32 hex digits. Collecting those once is much quicker than searching for each.
  const hashed = [...left.keys()].filter((id) => /^[0-9a-f]{32}$/.test(id)), others = [...left.keys()].filter((id) => !/^[0-9a-f]{32}$/.test(id));
  for (const text of texts) {
    if (hashed.length) for (const [run] of text.matchAll(/[0-9a-f]{32,}/g)) {
      if (run.length === 32) left.delete(run);
      // Part of something longer: any id inside it might be meant.
      else for (const id of hashed) if (run.includes(id)) left.delete(id);
    }
    for (const id of others) if (text.includes(id)) left.delete(id);
    if (!left.size) break;
  }
  return [...left.values()].sort((a, b) => b.size - a.size);
}

/** `states` is every state of the open song that Undo can bring back. Rejects when something cannot be read. */
export async function findUnused(states: readonly Project[]): Promise<AssetInfo[]> {
  const [assets, stored, sounds, soundKeys, takes] = await Promise.all([listAssets(), storedTexts(), listAudio<unknown>('sounds'), audioKeys('sounds'), listAudio<unknown>('takes')]);
  function* texts() {
    yield* stored;
    // Whatever is in My Sounds is wanted, used or not.
    yield soundKeys.join(' ');
    for (const x of [...sounds, ...takes]) yield JSON.stringify(x) ?? '';
    for (const p of states) yield JSON.stringify([p.clips, p.strips, p.tracks]);
  }
  return filterUnused(assets, texts());
}

export type DeleteResult = { deleted: AssetInfo[]; /** Files that are used after all. */ kept: number } | { refused: string };
/** Delete these files if they are still unused. */
export async function deleteUnused(ids: readonly string[], states: () => readonly Project[]): Promise<DeleteResult> {
  if (await otherTabsOpen()) return { refused: 'StageWrite is open in another tab, which may need these files. Close it first.' };
  const free = (await findUnused(states())).filter((a) => ids.includes(a.id));
  if (free.length) {
    await deleteAssets(free.map((a) => a.id));
    free.forEach((a) => forgetAsset(a.id));
  }
  return { deleted: free, kept: ids.length - free.length };
}

export interface AudioCheck { checked: number; damaged: AssetInfo[]; /** Files that are listed but have no contents. */ empty: AssetInfo[] }
/** Read every file and compare it with the id made from its contents. */
export async function checkAudio(onProgress?: (share: number) => void, signal?: AbortSignal): Promise<AudioCheck> {
  const all = await listAssets(), gone = new Set(await missingAssets(all.map((a) => a.id)));
  const total = all.reduce((n, a) => n + a.size, 0), damaged: AssetInfo[] = [];
  let done = 0;
  for (const a of all) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    if ((await damagedAssets([a.id])).length) damaged.push(a);
    done += a.size;
    onProgress?.(total ? done / total : 1);
  }
  return { checked: all.length, damaged, empty: all.filter((a) => gone.has(a.id)) };
}
