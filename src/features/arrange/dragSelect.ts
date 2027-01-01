// The regions that are chosen on the timeline. Recordings and drum blocks are kept apart in the state of the workspace,
// because the audio editor only opens recordings, but they are chosen and edited together.
import { getUi, setUi, useUi } from '../../app/studio';
import type { Project } from '../../state/project';
import { useMemo } from 'react';

export const chosenRegions = (): ReadonlySet<string> => new Set([...getUi().clipIds, ...getUi().blockIds]);
const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x));

export function chooseRegions(p: Pick<Project, 'clips' | 'blocks'>, ids: Iterable<string>) {
  const all = new Set(ids), clipIds = new Set(p.clips.filter((c) => all.has(c.id)).map((c) => c.id)), blockIds = new Set(p.blocks.filter((b) => all.has(b.id)).map((b) => b.id)), now = getUi();
  if (!same(clipIds, now.clipIds) || !same(blockIds, now.blockIds)) setUi({ clipIds, blockIds });
}
/** Regions that are chosen and still there. */
export function useRegions(p: Pick<Project, 'clips' | 'blocks'>): ReadonlySet<string> {
  const clipIds = useUi((s) => s.clipIds), blockIds = useUi((s) => s.blockIds);
  return useMemo(() => new Set([...p.clips.filter((c) => clipIds.has(c.id)), ...p.blocks.filter((b) => blockIds.has(b.id))].map((x) => x.id)), [p.clips, p.blocks, clipIds, blockIds]);
}
