import { useRef, useState } from 'react';
import { useStudio } from '../../app/studio';
import { engine } from '../../audio/engine';
import { IconChevron, IconMore, IconUpload } from '../../components/Icons';
import { MenuButton, type MenuItem } from '../../components/Menu';
import { tempoOf } from '../../music/tempo';
import type { Patch } from '../../state/daw';
import type { Track } from '../../state/project';
import { InlineName } from '../band/InlineName';
import { IconMidi, IconRecord } from '../pianoroll/icons';
import { disconnectMidi, useMidi } from '../pianoroll/midi';
import { arm, useLive } from '../perform/live';
import { askMidi, useRecordItems } from '../perform/recordItems';
import { ConfirmDialog, NameDialog, type NameRequest, type Question } from '../projects/NameDialog';
import { AUDIO_ACCEPT, deletePreset, keyOfSound, savePreset, tempoOfSound, useLibrary } from './library';
import { addPatchTrack } from './make';
import { matchTempo, whyNoMatch } from './match';
import { keyName, setPatch, useFacts } from './patch';

/** Tempo and key in a line. Estimates carry a sign and say so. */
export function Facts({ id }: { id: string | null }) {
  const { flats } = useStudio(), { sound, busy } = useFacts(id);
  if (!sound) return null;
  const tempo = tempoOfSound(sound.meta), key = keyOfSound(sound.meta);
  const fact = (text: string, estimated: boolean, what: string) => <span title={estimated ? `${what} is an estimate. It can be corrected under Sounds, in the details of this sound` : undefined}>{estimated && <><span aria-hidden>≈ </span><span className="sr-only">estimated </span></>}{text}</span>;
  return <span className="sm-facts mono">{busy ? 'Listening…' : <>{tempo && fact(`${tempo.bpm} BPM`, tempo.estimated, 'The tempo')}{key && fact(keyName(key, flats), key.estimated, 'The key')}</>}<span>{sound.info.seconds.toFixed(2)} s</span></span>;
}

/** Ask for audio files. */
export function FileButton({ onFiles, label, multiple, className = 'btn', busy }: { onFiles: (files: File[]) => void; label: string; multiple?: boolean; className?: string; busy?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={input} type="file" accept={AUDIO_ACCEPT} multiple={multiple} hidden aria-label={`${label}: audio file`} onChange={(e) => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) onFiles(files); }} />
      <button type="button" className={className} disabled={busy} onClick={() => input.current?.click()}><IconUpload size={15} />{label}</button>
    </>
  );
}

/** Choose one of the user's sounds by name. */
export function SoundSelect({ label, onPick }: { label: string; onPick: (id: string) => void }) {
  const { sounds, state } = useLibrary();
  return (
    <select className="select" aria-label={label} value="" disabled={!sounds.length} onChange={(e) => { if (e.target.value) onPick(e.target.value); }}>
      <option value="">{state === 'loading' ? 'Loading…' : sounds.length ? label : 'No sounds yet'}</option>
      {sounds.map((s) => <option key={s.info.id} value={s.info.id}>{s.info.name}</option>)}
    </select>
  );
}

interface HeadProps {
  track: Track;
  patch: Patch;
  assetId: string | null;
  items?: MenuItem[];
  children?: React.ReactNode;
}

/** The top line of the editor: name, what is known of the sound, recording, and the user's instruments. */
export function Head({ track, patch, assetId, items = [], children }: HeadProps) {
  const studio = useStudio(), { presets, sounds } = useLibrary(), sound = sounds.find((s) => s.info.id === assetId), noMatch = whyNoMatch(sound, tempoOf(studio.project).bpmAt(engine.tick)), midi = useMidi(), armed = useLive((s) => s.armed), recordItems = useRecordItems(), { toast } = studio;
  const [renaming, setRenaming] = useState(false), [ask, setAsk] = useState<NameRequest | null>(null), [question, setQuestion] = useState<Question | null>(null);
  const save = () => setAsk({
    title: 'Save as an instrument', label: 'Name', value: patch.name || track.name, max: 60, action: 'Save',
    run: (name) => { savePreset(name, patch).then(() => toast(`Saved “${name}” in your instruments`), () => toast('The instrument could not be saved. There may be no room left on this device.', undefined, true)); },
  });
  const menu: MenuItem[] = [
    { id: 'save', label: 'Save as an instrument…', run: save },
    {
      id: 'load', label: 'Load an instrument', disabled: !presets.length, why: presets.length ? undefined : 'You have not saved any.',
      items: presets.map((x) => ({ id: x.id, label: x.name, hint: x.patch.type === 'pads' ? 'Pads' : x.patch.type === 'sampler' ? 'Sampler' : undefined, run: () => { const after = setPatch(studio, track.id, () => x.patch); toast(`Loaded “${x.name}”`, { label: 'Undo', run: () => { studio.api.undoIfLatest(after); } }); } })),
    },
    {
      id: 'forget', label: 'Delete an instrument', disabled: !presets.length, why: presets.length ? undefined : 'You have not saved any.',
      items: presets.map((x) => ({ id: x.id, label: x.name, danger: true, run: () => setQuestion({ title: 'Delete instrument', text: `Delete “${x.name}” from your instruments? Songs that use it keep their own copy.`, action: 'Delete', danger: true, run: () => { deletePreset(x.id).catch(() => toast('The instrument could not be deleted.')); } }) })),
    },
    ...(patch.type === 'pads' || patch.type === 'sampler' ? [{ id: 'tempo', label: 'Match the tempo of the song', hint: 'Keeps the pitch', rule: true, disabled: !!noMatch, why: noMatch ?? undefined, run: () => { if (sound) void matchTempo(studio, track, sound); } }] : []),
    ...items,
  ];
  return (
    <div className="sm-head">
      {renaming ? <InlineName value={patch.name} max={60} label="Name of the instrument" onDone={(name) => { setRenaming(false); if (name) setPatch(studio, track.id, (p) => ({ ...p, name })); }} />
        : <h2><button type="button" className="sm-name" title="Rename" onClick={() => setRenaming(true)}>{patch.name || 'Unnamed'}</button></h2>}
      <Facts id={assetId} />
      <span className="sm-gap" />
      {children}
      <button type="button" className={`icon-btn ${midi.status === 'on' ? 'on' : ''}`} aria-pressed={midi.status === 'on'} aria-label="MIDI keyboard" title={midi.status === 'on' ? 'MIDI keyboard is connected' : 'Connect a MIDI keyboard'}
        onClick={() => { if (midi.status === 'on') disconnectMidi(); else void askMidi(toast); }}><IconMidi /></button>
      <button type="button" className={`sm-rec ${armed ? 'on' : ''}`} aria-pressed={armed} title="Write what you play into the open section, while the song plays" onClick={() => arm(!armed)}><IconRecord />{armed ? 'Recording is on' : 'Record'}</button>
      <MenuButton items={recordItems} label="Recording options" className="icon-btn pr-caret"><IconChevron size={13} /></MenuButton>
      <MenuButton items={menu} label="Instrument menu"><IconMore size={16} /></MenuButton>
      <NameDialog request={ask} onClose={() => setAsk(null)} />
      <ConfirmDialog question={question} onClose={() => setQuestion(null)} />
    </div>
  );
}

/** What stands in for the waveform when the file is not on this device. */
export function MissingSound({ name, onFiles, onPick }: { name: string | null; onFiles: (f: File[]) => void; onPick: (id: string) => void }) {
  return (
    <div className="sm-missing" role="alert">
      <p>{name ? `The sound “${name}” is` : 'The sound of this instrument is'} not on this device, so it stays silent.</p>
      <div><FileButton label="Choose a file" onFiles={onFiles} /><SoundSelect label="Use another sound" onPick={onPick} /></div>
    </div>
  );
}

/** Load a saved instrument on a track of its own. */
export function PresetSelect() {
  const studio = useStudio(), { presets } = useLibrary();
  if (!presets.length) return null;
  return (
    <select className="select" aria-label="Load one of your instruments" value="" onChange={(e) => { const x = presets.find((q) => q.id === e.target.value); if (x) addPatchTrack(studio, x.name, x.patch); }}>
      <option value="">Your instruments</option>
      {presets.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </select>
  );
}
