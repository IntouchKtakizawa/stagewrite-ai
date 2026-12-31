// What can be done with a block of a drum pattern, wherever it is shown: on the timeline and below the steps.
import { layoutSong } from '../../audio/arrange';
import { engine } from '../../audio/engine';
import { patternTicks } from '../../audio/patterns';
import { showEditor, useStudio } from '../../app/studio';
import type { MenuItem } from '../../components/Menu';
import { barAt } from '../../music/metre';
import { DAW_LIMITS, type PatternBlock } from '../../state/daw';
import { copyBlock, makeUnique, removeBlock, setRounds, writeToNotes } from '../../state/patterns';
import { uid } from '../../music/theory';
import type { Project } from '../../state/project';
import { openPattern } from './openPattern';

/** The block that was copied last, and the song it is of. */
let copied: { song: string; block: PatternBlock } | null = null;

export function useBlockActions() {
  const { api, project: p, toast } = useStudio();
  const nameOf = (b: PatternBlock) => p.patterns.find((x) => x.id === b.patternId)?.name ?? 'Pattern';
  const change = (fn: (now: Project) => Project, full: string) => { const before = api.current(); if (api.update(fn) === before) toast(full); };

  const duplicate = (b: PatternBlock): string => {
    const id = uid() + uid();
    change((now) => copyBlock(now, b, b.start + b.length, id), `A song holds ${DAW_LIMITS.blocks} blocks.`);
    return id;
  };
  const copy = (b: PatternBlock) => { copied = { song: p.id, block: b }; toast(`${nameOf(b)} is copied. Paste puts it in the bar of the playhead.`); };
  const canPaste = copied?.song === p.id && p.patterns.some((x) => x.id === copied!.block.patternId) && p.tracks.some((t) => t.id === copied!.block.trackId);
  /** Null when there is nothing to paste. */
  const paste = (): string | null => {
    if (!canPaste) return null;
    const id = uid() + uid(), { start } = barAt(layoutSong(p).metres, engine.tick);
    change((now) => copyBlock(now, copied!.block, start, id), `A song holds ${DAW_LIMITS.blocks} blocks.`);
    return id;
  };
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

  const items = (b: PatternBlock, opens = false): MenuItem[] => {
    const of = p.patterns.find((x) => x.id === b.patternId), whole = of ? Math.max(1, Math.ceil(b.length / patternTicks(of) - 1e-6)) : 1, uses = p.blocks.filter((x) => x.patternId === b.patternId).length;
    return [
      ...(opens ? [{ id: 'open', label: 'Open the pattern', run: () => { openPattern(b.trackId, b.patternId); showEditor('drums'); } }] : []),
      { id: 'more', label: 'One round more', rule: opens, run: () => { api.update((now) => setRounds(now, b.id, whole + 1)); } },
      { id: 'less', label: 'One round fewer', disabled: whole < 2, why: 'It plays once', run: () => { api.update((now) => setRounds(now, b.id, whole - 1)); } },
      { id: 'duplicate', label: 'Duplicate', rule: true, run: () => { duplicate(b); } },
      { id: 'copy', label: 'Copy', run: () => copy(b) },
      { id: 'paste', label: 'Paste at the playhead', disabled: !canPaste, why: 'Copy a block first', run: () => { paste(); } },
      { id: 'unique', label: 'Make unique', hint: uses > 1 ? `${uses} blocks play it` : undefined, disabled: uses < 2, why: 'No other block plays this pattern', run: () => unique(b) },
      { id: 'notes', label: 'Write to notes', rule: true, run: () => write([b]) },
      { id: 'remove', label: 'Take off the timeline', danger: true, rule: true, run: () => { api.update((now) => removeBlock(now, b.id)); } },
    ];
  };
  return { items, write, duplicate, copy, paste, canPaste };
}
