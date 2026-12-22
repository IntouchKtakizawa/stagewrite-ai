import { useEffect, useRef, useState, type DragEvent } from 'react';
import { setUi, useStudio } from '../../app/studio';
import { layoutSong } from '../../audio/arrange';
import { instrumentLabel } from '../../audio/presets';
import { IconFile } from '../../components/Icons';
import { MODES, noteName, prefersFlats } from '../../music/theory';
import { barTicks, tsLabel } from '../../music/timing';
import { upsertSongs } from '../../state/library';
import type { Project } from '../../state/schema';
import { IMPORT_ACCEPT, readImportFile, type ImportResult } from './importFile';
import { withFreshIds } from './songFiles';
import './io.css';

type State = { step: 'choose'; error?: string } | { step: 'reading'; name: string } | { step: 'preview'; file: string; result: ImportResult } | { step: 'saving' };

/** Touch screens have nothing to drag files with. */
const canDrag = matchMedia('(hover: hover)').matches;

const barsOf = (p: Project) => { const l = layoutSong(p); return Math.ceil(l.total / barTicks(p.timeSig)); };
const noteCount = (p: Project, trackId: string) => p.sections.reduce((n, s) => n + (s.notes[trackId]?.length ?? 0), 0);

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { api, toast } = useStudio();
  const [state, setState] = useState<State>({ step: 'choose' });
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  /** Only the latest file counts when several are chosen quickly. */
  const turn = useRef(0);
  // A file that misses the drop zone would otherwise open in the browser, in place of the app.
  useEffect(() => {
    const block = (e: Event) => e.preventDefault();
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => { window.removeEventListener('dragover', block); window.removeEventListener('drop', block); };
  }, []);

  const read = async (file: File | undefined) => {
    if (!file) return;
    const mine = ++turn.current;
    setState({ step: 'reading', name: file.name });
    try {
      const result = await readImportFile(file);
      if (mine === turn.current) setState({ step: 'preview', file: file.name, result });
    } catch (e) {
      if (mine === turn.current) setState({ step: 'choose', error: `${file.name}: ${(e as Error)?.message || 'this file could not be read.'}` });
    }
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length > 1) { setState({ step: 'choose', error: 'Drop one file at a time.' }); return; }
    void read(e.dataTransfer.files[0]);
  };

  const save = async (result: ImportResult) => {
    setState({ step: 'saving' });
    const songs = withFreshIds(result.songs, api.current());
    // A piece made elsewhere is new here. Songs from a backup keep their dates.
    const now = Date.now();
    const ready = result.kind === 'stagewrite' ? songs : songs.map((s) => ({ ...s, createdAt: now, updatedAt: now + 1 }));
    const kept = await upsertSongs(ready);
    if (ready.length === 1) { api.switchTo(ready[0]); setUi({ mode: 'studio', pane: 'arrange' }); toast(`Imported "${ready[0].name}"`); }
    else { setUi({ mode: 'projects' }); toast(`Imported ${ready.length} songs`); }
    if (!kept) toast('Imported, but it could not be saved: device storage is full or blocked.');
    onClose();
  };

  const picker = <input ref={input} type="file" accept={IMPORT_ACCEPT} hidden aria-label="File to import" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />;

  if (state.step === 'preview') {
    const { result, file } = state;
    const many = result.songs.length > 1;
    return (
      <div className="io-import">
        <div className="io-options">
          {many ? <SongList songs={result.songs} /> : <SongPreview p={result.songs[0]} />}
          {result.warnings.length > 0 && (
            <section className="io-warnings" aria-label="What will be different">
              <h3>What will be different</h3>
              <ul>{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </section>
          )}
        </div>
        <footer className="dialog-foot">
          <span className="io-ready io-file" title={file}>{file}</span>
          <button type="button" className="btn" onClick={() => setState({ step: 'choose' })}>Choose another file</button>
          <button type="button" className="btn primary" onClick={() => { void save(result); }}>{many ? `Import ${result.songs.length} songs` : 'Import'}</button>
        </footer>
      </div>
    );
  }

  const busy = state.step !== 'choose';
  return (
    <div className="io-import">
      <div className="io-options">
        <div className="io-drop" data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={busy ? (e) => e.preventDefault() : drop}>
          <IconFile size={22} />
          <p role="status">{state.step === 'reading' ? `Reading ${state.name}` : state.step === 'saving' ? 'Saving' : canDrag ? 'Drop a file here' : 'MIDI, MusicXML or StageWrite file'}</p>
          <button type="button" className="btn primary" disabled={busy} onClick={() => input.current?.click()}>Choose file</button>
          {picker}
        </div>
        {state.step === 'choose' && state.error && <p role="alert" className="field-error">{state.error}</p>}
        <dl>
          <div className="io-fact"><dt>MIDI</dt><dd>Tracks, tempo, metre and simple drum beats</dd></div>
          <div className="io-fact"><dt>MusicXML</dt><dd>Scores from MuseScore, Dorico, Sibelius and Finale</dd></div>
          <div className="io-fact"><dt>StageWrite</dt><dd>Song files and backups</dd></div>
        </dl>
        <p className="muted">Files are read on this device. An import is always a new song and never replaces one.</p>
      </div>
    </div>
  );
}

function SongPreview({ p }: { p: Project }) {
  const flats = prefersFlats(p.tonic, p.mode);
  const bars = barsOf(p);
  return (
    <>
      <h3 className="io-title">{p.name}</h3>
      <dl className="io-facts">
        <div className="io-fact"><dt>Length</dt><dd>{bars} {bars === 1 ? 'bar' : 'bars'} in {p.sections.length} {p.sections.length === 1 ? 'section' : 'sections'}</dd></div>
        <div className="io-fact"><dt>Tempo</dt><dd>{p.bpm} BPM</dd></div>
        <div className="io-fact"><dt>Metre</dt><dd>{tsLabel(p.timeSig)}</dd></div>
        <div className="io-fact"><dt>Key</dt><dd>{noteName(p.tonic, flats)} {MODES[p.mode].label.toLowerCase()}</dd></div>
      </dl>
      {p.tracks.length > 0 && (
        <div className="io-table">
          <table>
            <thead><tr><th scope="col">Track</th><th scope="col">Instrument</th><th scope="col">Notes</th></tr></thead>
            <tbody>{p.tracks.map((t) => <tr key={t.id}><td>{t.name}</td><td>{instrumentLabel(t.instrument)}</td><td className="mono">{noteCount(p, t.id)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

function SongList({ songs }: { songs: Project[] }) {
  return (
    <div className="io-table">
      <table>
        <thead><tr><th scope="col">Song</th><th scope="col">Bars</th><th scope="col">Tempo</th><th scope="col">Metre</th></tr></thead>
        <tbody>{songs.map((s, i) => <tr key={`${s.id}-${i}`}><td>{s.name}</td><td className="mono">{barsOf(s)}</td><td className="mono">{s.bpm}</td><td className="mono">{tsLabel(s.timeSig)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
