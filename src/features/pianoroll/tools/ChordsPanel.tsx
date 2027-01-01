import { useMemo, useState } from 'react';
import { useNames } from '../../../app/names';
import { useStudio } from '../../../app/studio';
import { prettySymbol, Seg } from '../../../components/ui';
import type { NoteEvent } from '../../../music/notes';
import { chordSymbol } from '../../../music/theory';
import { PPQ } from '../../../music/timing';
import { sectionKey, updateSection, withChords, type Section } from '../../../state/project';
import { chordsUnder } from './chords';
import { Popover } from './Popover';

interface Props { anchor: DOMRect; section: Section; notes: NoteEvent[]; selected: ReadonlySet<string>; length: number; bar: number; beat: number; onClose: (refocus: boolean) => void }

/** Longest list that is written out in full. */
const SHOWN = 32;

/** Suggests chords for a part, and writes them into the chord lane only when asked. */
export function ChordsPanel({ anchor, section, notes, selected, length, bar, beat, onClose }: Props) {
  const { api, project: p, toast } = useStudio(), { flats, spell } = useNames(), [per, setPer] = useState<'bar' | 'half' | 'beat'>('bar');
  // Chords are kept in sixteenths, and half of some bars is not a whole number of them.
  const halves = (bar / 2) % (PPQ / 4) === 0, step = per === 'bar' ? bar : per === 'half' ? bar / 2 : beat, key = sectionKey(p, section);
  const found = useMemo(() => chordsUnder(selected.size ? notes.filter((n) => selected.has(n.id)) : notes, { length, step, key }), [notes, selected, length, step, key.tonic, key.mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const write = () => {
    const after = api.update((q) => { const i = q.sections.findIndex((s) => s.id === section.id); return i < 0 ? q : withChords(q, updateSection(q, i, (s) => ({ ...s, chords: found }))); });
    onClose(true);
    toast(`${section.name} now has ${found.length} chord${found.length === 1 ? '' : 's'} from these notes.`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  };
  return (
    <Popover anchor={anchor} label="Find chords" onClose={onClose}>
      <strong className="pr-options-title">Find chords</strong>
      <Seg label="One chord for each" value={per} onChange={setPer} options={[{ value: 'bar', label: 'Bar' }, ...(halves ? [{ value: 'half' as const, label: 'Half' }] : []), { value: 'beat', label: 'Beat' }]} />
      <ol className="pr-found" aria-label="Chords found">{found.slice(0, SHOWN).map((c) => <li key={c.id}>{prettySymbol(chordSymbol(c, flats, spell))}<small>{c.beats}</small></li>)}{found.length > SHOWN && <li>and {found.length - SHOWN} more</li>}</ol>
      <p className="pr-options-note">{found.length ? `An estimate from ${selected.size ? 'the selected notes' : 'all notes of this part'}, with the length of each chord in quarter notes.` : 'There are no notes to read chords from.'}</p>
      <button type="button" className="btn primary block" disabled={!found.length} onClick={write}>{section.chords.length ? `Replace the chords of ${section.name}` : `Add to ${section.name}`}</button>
    </Popover>
  );
}
