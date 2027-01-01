import { useEffect, useState } from 'react';
import { useStudio } from '../../app/studio';
import { IconSampler } from '../../components/Icons';
import { ZonesEditor } from '../instruments/ZonesEditor';
import { chopSample, onRequest, openInSampler, takeRequest } from './actions';
import { KeysEditor } from './KeysEditor';
import { importSounds, useLibrary } from './library';
import { MicButton } from './MicButton';
import { addPatchTrack, makeKitTrack, makePadsTrack, makeSamplerTrack } from './make';
import { PadsEditor } from './PadsEditor';
import { sayImport } from './patch';
import { FileButton, PresetSelect, SoundSelect } from './shared';
import { useSoundDrop } from './useSoundDrop';
import './sampler.css';

/** The editor for the patch of the selected track: pads, or one sound over the keyboard. */
export function SamplerEditor() {
  const studio = useStudio(), { track } = studio;
  const [busy, setBusy] = useState(false);
  // What the rest of the app asked for. It is taken as it is read, so it can never run twice.
  useEffect(() => {
    const run = () => {
      const r = takeRequest();
      if (!r) return;
      setBusy(true);
      (r.kind === 'open' ? makeSamplerTrack(studio, r.assetId) : makePadsTrack(studio, r.assetId, r.clipId)).catch(() => studio.toast('This sound could not be opened.')).finally(() => setBusy(false));
    };
    const t = setTimeout(run, 0), off = onRequest(run);
    return () => { clearTimeout(t); off(); };
  }, [studio]);

  const patch = track?.patch;
  if (busy) return <div className="pane-loading" role="status">Opening the sound…</div>;
  if (track && patch?.type === 'pads') return <PadsEditor key={track.id} track={track} patch={patch} />;
  if (track && patch?.type === 'sampler') return <KeysEditor key={track.id} track={track} patch={patch} />;
  if (track && patch?.type === 'zones') return <ZonesEditor key={track.id} track={track} patch={patch} />;
  return <Start name={track?.name ?? null} />;
}

/** For a track without a sample: start from a sound. */
function Start({ name }: { name: string | null }) {
  const studio = useStudio(), { toast } = studio, { state, sounds } = useLibrary();
  const [importing, setImporting] = useState(false), [picked, setPicked] = useState<string | null>(null);
  const sound = sounds.find((s) => s.info.id === picked);
  const files = async (list: File[]) => {
    setImporting(true);
    try { const r = await importSounds(list), got = [...r.added, ...r.known]; sayImport(toast, r); if (got.length > 1) makeKitTrack(studio, got); else if (got.length) setPicked(got[0].id); } finally { setImporting(false); }
  };
  const { on, drop } = useSoundDrop((d) => { if (d.assetId) setPicked(d.assetId); else if (d.files) void files(d.files); });
  return (
    <div className={`sm-start ${on ? 'over' : ''}`} {...drop}>
      <IconSampler size={26} />
      <h2>{sound ? sound.info.name : 'Make an instrument from a sound'}</h2>
      {sound ? <p>Play it over the keyboard, or cut it into pieces on pads. Either way it gets a track of its own.</p>
        : <p>{name ? `The track “${name}” does not use a sample. ` : ''}Drop a recording, a beat or a single hit here, choose one, or record one. Several files go on pads, one each.</p>}
      {state === 'failed' && <p role="alert" className="field-error">Your sounds could not be read.</p>}
      <div className="sm-row">
        {sound ? <><button type="button" className="btn primary" onClick={() => chopSample(sound.info.id)}>Cut into pads</button><button type="button" className="btn" onClick={() => openInSampler(sound.info.id)}>Play over the keyboard</button><button type="button" className="btn ghost" onClick={() => setPicked(null)}>Choose another</button></>
          : <><FileButton className="btn primary" label={importing ? 'Reading…' : 'Choose a file'} multiple busy={importing} onFiles={(f) => void files(f)} /><MicButton owner="start" label="Record the microphone" onTake={({ sound: s }) => setPicked(s.id)} /><SoundSelect label="One of your sounds" onPick={setPicked} /><PresetSelect /><button type="button" className="btn ghost" title="A track with sixteen empty pads to fill or record" onClick={() => addPatchTrack(studio, 'Pads', { type: 'pads', name: 'Pads', pads: [] })}>Empty pads</button></>}
      </div>
    </div>
  );
}
