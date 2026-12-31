// What can be done with a block of a drum pattern, wherever it is shown: on the timeline and below the steps.
import { patternTicks } from '../../audio/patterns';
import { showEditor, useStudio } from '../../app/studio';
import type { MenuItem } from '../../components/Menu';
import { DAW_LIMITS, type PatternBlock } from '../../state/daw';
import { makeUnique, setRounds, writeToNotes } from '../../state/patterns';
import { uid } from '../../music/theory';
import { useRegionEdits } from '../arrange/regionEdits';
import { openPattern } from './openPattern';

export function useBlockActions() {
  const { api, project: p, toast } = useStudio(), edits = useRegionEdits();
  const unique = (b: PatternBlock) => {
    const id = uid() + uid(), after = api.update((now) => makeUnique(now, b.id, id)), made = after.patterns.find((x) => x.id === id);
    if (!made) { toast(`A song holds ${DAW_LIMITS.patterns} patterns.`); return; }
    openPattern(b.trackId, id);
    toast(`This block now plays “${made.name}”, a pattern of its own`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  };
  const write = (list: readonly PatternBlock[]) => {
    const w = writeToNotes(api.current(), new Set(list.map((b) => b.id)));
    if (!w.count && w.lost) { toast('There is no section where this pattern plays, so there is nowhere to write its notes.'); return; }
    const after = api.update(() => w.project);
    toast([`${w.count} ${w.count === 1 ? 'note' : 'notes'} written. Open the piano roll to edit them.`, w.repeats && 'A section repeats, so its notes now play in every round.', w.plain > 0 && `${w.plain} of them had a pitch or pan of their own, which notes do not keep.`, w.lost && `${w.lost} hits after the last section were left out.`].filter(Boolean).join(' '), { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  };

  /** What only a block can do. The rest it has in common with recordings. */
  const own = (list: readonly PatternBlock[]): MenuItem[] => {
    if (!list.length) return [];
    const [b] = list, of = p.patterns.find((x) => x.id === b.patternId), whole = of ? Math.max(1, Math.ceil(b.length / patternTicks(of) - 1e-6)) : 1, uses = p.blocks.filter((x) => x.patternId === b.patternId).length;
    const notes: MenuItem = { id: 'notes', label: 'Write to notes', run: () => write(list) };
    if (list.length > 1) return [notes];
    return [
      { id: 'open', label: 'Open the pattern', run: () => { openPattern(b.trackId, b.patternId); showEditor('drums'); } },
      { id: 'more', label: 'One round more', rule: true, run: () => { api.update((now) => setRounds(now, b.id, whole + 1)); } },
      { id: 'less', label: 'One round fewer', disabled: whole < 2, why: 'It plays once', run: () => { api.update((now) => setRounds(now, b.id, whole - 1)); } },
      { id: 'unique', label: 'Make unique', hint: uses > 1 ? `${uses} blocks play it` : undefined, disabled: uses < 2, why: 'No other block plays this pattern', run: () => unique(b) },
      notes,
    ];
  };
  /** The menu of a block below the steps, where its pattern is open already or a click opens it. */
  const items = (b: PatternBlock): MenuItem[] => {
    const only = new Set([b.id]);
    return [
      ...own([b]).slice(1).map((m, i) => (i ? m : { ...m, rule: false })),
      { id: 'duplicate', label: 'Duplicate', rule: true, run: () => edits.duplicate(only) },
      { id: 'copy', label: 'Copy', run: () => { edits.copy(only); } },
      { id: 'paste', label: 'Paste at the playhead', disabled: !edits.held, why: 'Nothing was copied', run: () => edits.paste() },
      { id: 'delete', label: 'Delete', danger: true, rule: true, run: () => edits.remove(only) },
    ];
  };
  return { own, items, write };
}
