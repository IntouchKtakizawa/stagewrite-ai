import { addPlayers } from '../state/playing';
import { useStudio } from './studio';

/** Give an older song the recorded instruments. Used by the inspector and by the line above the workspace. */
export function useUpgrade() {
  const { api, toast } = useStudio();
  return () => { const after = api.update(addPlayers); toast('This song now plays with the recorded instruments. Its notes are as they were.', { label: 'Undo', run: () => { api.undoIfLatest(after); } }); };
}
