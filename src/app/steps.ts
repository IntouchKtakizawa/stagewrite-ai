import type { ProjectApi } from '../state/project';
import { announce } from './announce';

/** Undo or redo, and say what came of it. Most of it shows only where the song is drawn. */
function step(api: ProjectApi, way: 'undo' | 'redo') {
  const before = api.current();
  api[way]();
  const after = api.current(), word = way === 'undo' ? 'Undone' : 'Redone';
  if (after === before) return;
  // What was undone reads as it was done: from the older version to the newer one.
  void import('../features/projects/diff').then(({ describeChanges }) => (way === 'undo' ? describeChanges(after, before) : describeChanges(before, after)))
    .catch((): string[] => []).then(([what]) => announce(what ? `${word}: ${what}` : word));
}
export const undoAloud = (api: ProjectApi) => step(api, 'undo');
export const redoAloud = (api: ProjectApi) => step(api, 'redo');
