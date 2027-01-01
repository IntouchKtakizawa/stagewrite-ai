import { useStudio } from '../../app/studio';
import { plainName } from '../../state/clips';
import type { Pad, PadsPatch } from '../../state/daw';
import { bankNotes, newPad, PAD_BASE, putPad } from '../../state/slices';
import { pitchName } from '../pianoroll/names';
import { MicButton } from './MicButton';
import { hasTrack, setPatch } from './patch';
import type { Notes } from './useNotes';
import { PAD_KEYS } from './usePadKeys';
import { useSoundDrop } from './useSoundDrop';

interface Props {
  patch: PadsPatch;
  bank: number;
  selected: number;
  notes: Notes;
  onSelect: (note: number) => void;
  onDropSound: (note: number, drop: { assetId?: string; files?: File[] }) => void;
}

export function PadGrid({ patch, bank, selected, notes, onSelect, onDropSound }: Props) {
  const studio = useStudio(), { track, toast, api } = studio, number = selected - PAD_BASE + 1, taken = patch.pads.find((p) => p.note === selected);
  const record = (trackId: string, note: number) => ({ sound }: { sound: { id: string; name: string } }) => {
    if (!hasTrack(studio, trackId)) { toast(`“${sound.name}” is stored in My Sounds. Its track is not in the open song.`, undefined, true); return; }
    const after = setPatch(studio, trackId, (p) => (p.type === 'pads' ? putPad(p, newPad(note, `asset:${sound.id}`, plainName(sound.name))) : p));
    toast(`Recorded pad ${note - PAD_BASE + 1}. The sound is in My Sounds too`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  };
  return (
    <>
    <div className="sm-pads" role="group" aria-label="Pads">
      {bankNotes(bank).map((note, i) => <PadButton key={note} note={note} index={i} pad={patch.pads.find((p) => p.note === note) ?? null} selected={note === selected} lit={notes.lit.has(note)} notes={notes} onSelect={onSelect} onDropSound={onDropSound} />)}
    </div>
    {track && <MicButton owner={`pads ${track.id}`} label={`Record pad ${number}`} title="Record the microphone onto the selected pad" onTake={record(track.id, selected)}
      replaces={taken ? { title: `Record pad ${number}`, text: `Pad ${number} plays “${taken.name || pitchName(selected, false)}”. The recording takes its place on the pad. The old sound is not deleted.` } : null} />}
    </>
  );
}

function PadButton({ note, index, pad, selected, lit, notes, onSelect, onDropSound }: { note: number; index: number; pad: Pad | null; selected: boolean; lit: boolean } & Pick<Props, 'notes' | 'onSelect' | 'onDropSound'>) {
  const { on, drop } = useSoundDrop((d) => onDropSound(note, d));
  const number = note - PAD_BASE + 1, off = (at: number) => { if (pad) notes.lift(note, at); };
  return (
    <button type="button" className={`sm-pad ${pad ? '' : 'empty'} ${selected ? 'selected' : ''} ${lit ? 'lit' : ''} ${on ? 'over' : ''}`} aria-label={`Pad ${number}, ${pad ? pad.name || pitchName(note, false) : 'empty'}`} aria-pressed={selected}
      title={`${pad ? pad.name : 'Empty. Drop a sound here'} (${pitchName(note, false)})`} {...drop}
      onFocus={() => { if (!selected) onSelect(note); }}
      onPointerDown={(e) => {
        if (e.button) return;
        // Safari does not focus a button that is clicked, and the keys play only where the focus is.
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        onSelect(note);
        if (pad) notes.press(note, 100, e.timeStamp);
      }}
      onPointerUp={(e) => off(e.timeStamp)} onPointerCancel={(e) => off(e.timeStamp)} onContextMenu={(e) => e.preventDefault()}
      // A click without a pointer comes from the keyboard or a screen reader.
      onClick={(e) => { if (e.detail === 0 && pad) { notes.press(note); setTimeout(() => notes.lift(note), 180); } }}>
      <span className="sm-pad-no mono" aria-hidden>{number}</span>
      <kbd aria-hidden>{PAD_KEYS[index].replace(/Digit|Key/, '')}</kbd>
      <span className="sm-pad-name" aria-hidden>{pad?.name}</span>
    </button>
  );
}
