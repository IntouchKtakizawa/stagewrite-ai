import type { MenuItem } from '../../components/Menu';
import { useStudio } from '../../app/studio';
import { keyNow } from '../../app/commands';
import { addSection, duplicateSection, LIMITS, moveSection, removeSection, restoreSection, setSectionRepeat, updateSection } from '../../state/project';

/** Everything that can be done to a section, shared by its block, its menu and the commands. */
export function useSectionActions() {
  const { api, project: p, toast } = useStudio();
  const { update } = api;
  const full = p.sections.length >= LIMITS.sections;
  const only = p.sections.length < 2;

  const select = (index: number) => update((prev) => (prev.activeSection === index || !prev.sections[index] ? prev : { ...prev, activeSection: index }), { record: false });
  const add = () => update(addSection);
  const duplicate = (index: number) => update((prev) => duplicateSection(prev, index));
  const remove = (index: number) => {
    const song = api.current(), removed = song.sections[index];
    if (!removed) return;
    update((prev) => removeSection(prev, index));
    // The last section leaves an empty one in its place, which goes again when the user takes this back.
    const filler = song.sections.length === 1 ? api.current().sections[0] : null;
    toast(`Deleted ${removed.name}`, { label: 'Undo', run: () => {
      if (api.current().id !== song.id) { toast(`${removed.name} was in "${song.name}", which is not open now.`); return; }
      update((prev) => { const back = restoreSection(prev, index, removed, song), at = back.sections.findIndex((s) => s === filler); return at < 0 ? back : removeSection(back, at); });
    } });
  };
  const rename = (index: number, name: string) => update((prev) => updateSection(prev, index, (s) => ({ ...s, name: name.slice(0, LIMITS.sectionName) })));
  const move = (from: number, to: number) => update((prev) => moveSection(prev, from, to));
  const repeat = (index: number, by: number) => update((prev) => setSectionRepeat(prev, index, (prev.sections[index]?.repeat ?? 1) + by));

  const menuItems = (index: number, on: { rename: () => void; length: () => void; loop: () => void }): MenuItem[] => {
    const s = p.sections[index];
    if (!s) return [];
    return [
      { id: 'rename', label: 'Rename', hint: keyNow('song.rename', 'F2'), run: on.rename },
      { id: 'length', label: 'Length, metre and key…', run: on.length },
      { id: 'more', label: 'Repeat once more', disabled: s.repeat >= LIMITS.repeat, hint: s.repeat >= LIMITS.repeat ? `Limit of ${LIMITS.repeat}` : keyNow('song.repeat', 'Alt+R'), rule: true, run: () => repeat(index, 1) },
      { id: 'less', label: 'Repeat once less', disabled: s.repeat < 2, hint: s.repeat < 2 ? 'Plays once' : keyNow('song.repeatless', 'Alt+Shift+R'), run: () => repeat(index, -1) },
      { id: 'loop', label: 'Loop this section', hint: keyNow('play.loopsection', 'Alt+L'), run: on.loop },
      { id: 'left', label: 'Move earlier', disabled: index === 0, hint: index === 0 ? 'Already first' : keyNow('song.left', 'Alt+ArrowLeft'), rule: true, run: () => move(index, index - 1) },
      { id: 'right', label: 'Move later', disabled: index === p.sections.length - 1, hint: index === p.sections.length - 1 ? 'Already last' : keyNow('song.right', 'Alt+ArrowRight'), run: () => move(index, index + 1) },
      { id: 'duplicate', label: 'Duplicate', disabled: full, hint: full ? `Limit of ${LIMITS.sections}` : keyNow('song.duplicate', 'Alt+D'), run: () => duplicate(index) },
      { id: 'delete', label: 'Delete section', danger: true, rule: true, hint: only ? 'Leaves an empty one' : keyNow('song.delete', 'Alt+Backspace'), run: () => remove(index) },
    ];
  };
  return { select, add, duplicate, remove, rename, move, repeat, menuItems, full, only };
}
