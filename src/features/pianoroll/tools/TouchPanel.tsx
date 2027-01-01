import { useStudio } from '../../../app/studio';
import type { NoteEvent } from '../../../music/notes';
import type { Track } from '../../../state/schema';
import { TouchFields } from '../../inspector/TouchFields';
import { useCommit } from '../useCommit';
import { Popover } from './Popover';

/** How the selected notes are played. They can be changed while it is open. */
export function TouchPanel({ anchor, sectionId, track, notes, selected, onClose }: { anchor: DOMRect; sectionId: string; track: Track; notes: readonly NoteEvent[]; selected: ReadonlySet<string>; onClose: (refocus: boolean) => void }) {
  const { commit } = useCommit(useStudio(), sectionId, track.id), chosen = notes.filter((n) => selected.has(n.id));
  return (
    <Popover anchor={anchor} label="How these notes are played" onClose={onClose} leaves={(to) => !!to.closest('.pr-bar')}>
      <p className="pr-options-note">{chosen.length ? `For ${chosen.length === 1 ? 'the selected note' : `the ${chosen.length} selected notes`}. What you leave open is decided by how the track is played.` : 'Select the notes you want to change.'}</p>
      <div className="pr-touch"><TouchFields track={track} notes={chosen} onChange={(gesture, change) => commit((part) => part.map((n) => (selected.has(n.id) ? change(n) : n)), { key: `note-${track.id}-${gesture}` })} /></div>
    </Popover>
  );
}
