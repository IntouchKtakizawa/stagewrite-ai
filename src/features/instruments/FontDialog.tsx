import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useStudio } from '../../app/studio';
import { FontError, openFont, readPreset, sizeOf, type FontPreset, type FontVoice, type SoundFont } from '../../audio/soundfont/sf2';
import { Dialog } from '../../components/ui';
import { pitchName } from '../pianoroll/names';
import { stopTrying, tryEntry } from './load';
import { endTry, homeOf, importFont, megabytes, memoryOf, noRoom, tryFont } from './make';

const why = (e: unknown) => (e instanceof FontError ? e.message : (e as { problem?: string } | null)?.problem === 'full' ? 'There is no room left on this device for these sounds.' : 'This SoundFont could not be read.');
/** Presets shown at once. The search finds the others. */
const SHOWN = 200;

/** Choose a preset of a SoundFont, hear it and put it on a track. */
export function FontDialog({ file, onClose }: { file: File | null; onClose: () => void }) {
  return <Dialog open={!!file} onClose={onClose} title="Import from a SoundFont">{file && <Chooser key={`${file.name}${file.size}${file.lastModified}`} file={file} onClose={onClose} />}</Dialog>;
}

interface Chosen { preset: FontPreset; voice: FontVoice | null; problem: string | null }

function Chooser({ file, onClose }: { file: File; onClose: () => void }) {
  const studio = useStudio(), id = useId();
  const [font, setFont] = useState<SoundFont | null>(null), [error, setError] = useState<string | null>(null), [query, setQuery] = useState(''), [chosen, setChosen] = useState<Chosen | null>(null);
  const [step, setStep] = useState<number | null>(null), [hearing, setHearing] = useState(false), stop = useRef<AbortController | null>(null);
  useEffect(() => {
    let gone = false;
    openFont(file, file.name).then((f) => { if (!gone) setFont(f); }, (e: unknown) => { if (!gone) setError(why(e)); });
    // Closing the window gives up what is under way.
    return () => { gone = true; stop.current?.abort(); stopTrying(); endTry(); };
  }, [file]);
  const found = useMemo(() => { const words = query.toLowerCase().split(/\s+/).filter(Boolean); return font?.presets.filter((p) => words.every((w) => p.name.toLowerCase().includes(w))) ?? []; }, [font, query]);

  const choose = async (preset: FontPreset) => {
    if (step !== null) return;
    stopTrying(); stop.current?.abort(); setHearing(false); setError(null);
    try {
      const voice = readPreset(font!, preset.index), problem = voice.zones.length ? null : 'This preset has no sound that can be used.';
      setChosen({ preset, voice, problem });
      const large = problem ? null : await noRoom(studio.api.current(), memoryOf(voice));
      if (large) setChosen((c) => (c?.preset === preset ? { ...c, problem: large } : c));
    } catch (e) { setChosen({ preset, voice: null, problem: why(e) }); }
  };
  const hear = async () => {
    if (!font || !chosen?.voice) return;
    const mine = stop.current = new AbortController();
    setHearing(true);
    try { const patch = await tryFont(font, chosen.voice, chosen.preset.name, mine.signal); if (!mine.signal.aborted) await tryEntry({ patch, instrument: 'piano', home: homeOf(patch.zones), drums: false }); }
    catch (e) { if (!mine.signal.aborted) setError(why(e)); }
    finally { if (stop.current === mine) setHearing(false); }
  };
  const add = async () => {
    if (!font || !chosen?.voice) return;
    stopTrying(); stop.current?.abort();
    const mine = stop.current = new AbortController();
    setStep(0); setError(null);
    try { await importFont(studio, font, chosen.voice, chosen.preset.name, (n) => { if (!mine.signal.aborted) setStep(n); }, mine.signal); onClose(); }
    catch (e) { if (!mine.signal.aborted) { setError(why(e)); setStep(null); } }
  };

  if (!font) return <div className="dialog-body">{error ? <p role="alert" className="field-error">{error}</p> : <p role="status">Reading {file.name}…</p>}</div>;
  const v = chosen?.voice, size = v && { stored: sizeOf(v.zones).stored, memory: memoryOf(v) }, keys = v?.zones.length ? [Math.min(...v.zones.map((z) => z.low)), Math.max(...v.zones.map((z) => z.high))] : null;
  return (
    <>
      <div className="dialog-body font-choose">
        <p className="font-name"><strong>{font.name}</strong>{font.rights && <small>{font.rights.slice(0, 300)}</small>}</p>
        {font.presets.length > 8 && <input className="input" role="searchbox" aria-label="Search presets" placeholder={`Search ${font.presets.length} presets`} value={query} onChange={(e) => setQuery(e.target.value)} data-autofocus />}
        <div className="font-list" role="group" aria-label="Presets" tabIndex={-1}>
          {found.slice(0, SHOWN).map((p) => <button key={p.index} type="button" aria-pressed={chosen?.preset === p} disabled={step !== null} onClick={() => { void choose(p); }}><span>{p.name}</span><small>{p.bank === 128 ? 'Drums' : `${p.bank}:${p.program + 1}`}</small></button>)}
          {found.length > SHOWN && <p className="inst-note">{found.length - SHOWN} more. Search to find them.</p>}
          {!found.length && <p className="inst-note">{font.presets.length ? 'No preset has this name.' : 'This SoundFont has no presets.'}</p>}
        </div>
        <div id={`${id}about`} className="font-about" role="status">
          {!chosen && <p>Choose a preset. Only the sounds it needs are kept.</p>}
          {v && size && keys && <p>{v.zones.length} {v.zones.length === 1 ? 'part' : 'parts'}, {pitchName(keys[0], studio.flats)} to {pitchName(keys[1], studio.flats)}. Keeps {megabytes(size.stored)} on this device and uses {megabytes(size.memory)} of memory in a song.</p>}
          {v?.tooMany && <p>It has more parts than an instrument can hold, so some are left out.</p>}
          {!!v?.broken && <p>{v.broken} {v.broken === 1 ? 'part has' : 'parts have'} no usable sound and {v.broken === 1 ? 'is' : 'are'} left out.</p>}
          {!!v?.ignored.length && <p>Left out: {v.ignored.join(', ')}.</p>}
          {chosen?.problem && <p className="field-error">{chosen.problem}</p>}
          <p>Check that the licence of this SoundFont allows what you plan to do with your song.</p>
        </div>
        {error && <p role="alert" className="field-error">{error}</p>}
        {step !== null && <progress aria-label="Import" value={step} max={1} />}
      </div>
      <footer className="dialog-foot">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn" disabled={!v?.zones.length || !!chosen?.problem || hearing || step !== null} onClick={() => { void hear(); }}>{hearing ? 'Loading…' : 'Hear it'}</button>
        <button type="button" className="btn primary" aria-describedby={`${id}about`} disabled={!v || !!chosen?.problem || step !== null} onClick={() => { void add(); }}>{step !== null ? 'Importing…' : 'Add to song'}</button>
      </footer>
    </>
  );
}
