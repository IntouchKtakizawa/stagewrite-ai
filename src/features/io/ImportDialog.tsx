import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { setUi, useStudio } from '../../app/studio';
import { layoutSong } from '../../audio/arrange';
import { instrumentLabel } from '../../audio/presets';
import { Seg } from '../../components/ui';
import { IconFile } from '../../components/Icons';
import { MODES, noteName, prefersFlats } from '../../music/theory';
import { barTicks, tsLabel } from '../../music/timing';
import { placeAssets } from '../../state/clips';
import { upsertSongs } from '../../state/library';
import { LIMITS } from '../../state/schema';
import type { Project } from '../../state/schema';
import { songFrom, TEMPLATES } from '../../state/templates';
import { planPackage, planSize, restorePackage, type RestorePlan } from '../projects/backup';
import { storageProblem } from '../projects/storage';
import { importAudioFiles, roomFor, sizeLabel } from './importAudioFiles';
import { IMPORT_ACCEPT, readImportFile, sortOf, type ImportResult } from './importFile';
import { readPackage, relinked, storeAssets, type PackageContents } from './package';
import { withFreshIds } from './songFiles';
import './io.css';

type State = { step: 'choose'; error?: string } | { step: 'reading'; name: string; share?: number } | { step: 'saving' }
  | { step: 'preview'; file: string; result: ImportResult }
  | { step: 'package'; file: File; contents: PackageContents; restore: { plan: RestorePlan; sounds: number } | null }
  | { step: 'audio'; files: File[]; short: string | null };

/** Touch screens have nothing to drag files with. */
const canDrag = matchMedia('(hover: hover)').matches;

const barsOf = (p: Project) => { const l = layoutSong(p); return Math.ceil(l.total / barTicks(p.timeSig)); };
const noteCount = (p: Project, trackId: string) => p.sections.reduce((n, s) => n + (s.notes[trackId]?.length ?? 0), 0);
const clipCount = (p: Project, trackId: string) => p.clips.filter((c) => c.trackId === trackId).length;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { api, project, toast } = useStudio();
  const [state, setState] = useState<State>({ step: 'choose' });
  const [over, setOver] = useState(false);
  const [into, setInto] = useState<'new' | 'here'>('new');
  const input = useRef<HTMLInputElement>(null);
  const job = useRef<AbortController | null>(null);
  /** Only the latest file counts when several are chosen quickly. */
  const turn = useRef(0);
  // A file that misses the drop zone would otherwise open in the browser, in place of the app.
  useEffect(() => {
    const block = (e: Event) => e.preventDefault();
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => { window.removeEventListener('dragover', block); window.removeEventListener('drop', block); job.current?.abort(); };
  }, []);

  /** Progress of slow work, with a way out of it. */
  const start = (name: string) => {
    job.current?.abort();
    const control = new AbortController();
    job.current = control;
    return { signal: control.signal, onProgress: (share: number) => { if (!control.signal.aborted) setState({ step: 'reading', name, share }); } };
  };
  const failed = (name: string, e: unknown) => setState({ step: 'choose', error: (e as Error)?.name === 'AbortError' ? undefined : `${name}: ${storageProblem(e)}` });

  const read = async (chosen: File[]) => {
    const file = chosen[0];
    if (!file) return;
    const mine = ++turn.current;
    setState({ step: 'reading', name: file.name });
    try {
      const sorts = await Promise.all(chosen.map(sortOf));
      if (mine !== turn.current) return;
      if (sorts.every((s) => s === 'audio')) {
        const short = await roomFor(chosen.reduce((n, f) => n + f.size, 0));
        if (mine === turn.current) setState({ step: 'audio', files: chosen, short });
        return;
      }
      if (chosen.length > 1) { setState({ step: 'choose', error: 'Choose one song at a time. Sound files can come together.' }); return; }
      if (sorts[0] === 'package') {
        const contents = await readPackage(file, start(file.name));
        const restore = contents.kind === 'library' ? await planPackage(contents, api.current()) : null;
        if (mine === turn.current) setState({ step: 'package', file, contents, restore });
        return;
      }
      const result = await readImportFile(file);
      if (mine === turn.current) setState({ step: 'preview', file: file.name, result });
    } catch (e) {
      if (mine === turn.current) failed(file.name, e);
    }
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void read([...e.dataTransfer.files]);
  };

  /** Keep new songs and show them. */
  const keep = async (ready: Project[]) => {
    const kept = await upsertSongs(ready);
    if (ready.length === 1) { api.switchTo(ready[0]); setUi({ mode: 'studio', pane: 'arrange' }); toast(`Imported "${ready[0].name}"`); }
    else { setUi({ mode: 'projects' }); toast(`Imported ${ready.length} songs`); }
    if (!kept) toast('Imported, but it could not be saved: device storage is full or blocked.');
    onClose();
  };
  const save = async (result: ImportResult) => {
    setState({ step: 'saving' });
    const songs = withFreshIds(result.songs, api.current());
    // A piece made elsewhere is new here. Songs from a backup keep their dates.
    const now = Date.now();
    await keep(result.kind === 'stagewrite' ? songs : songs.map((s) => ({ ...s, createdAt: now, updatedAt: now + 1 })));
  };
  const savePackage = async ({ file, contents, restore }: Extract<State, { step: 'package' }>) => {
    try {
      const work = start(file.name);
      work.onProgress(0);
      if (!restore) return await keep(withFreshIds(relinked(contents.songs, await storeAssets(file, contents, work)), api.current()));
      const ok = await restorePackage(file, contents, restore.plan, work);
      setUi({ mode: 'projects' });
      toast(ok ? 'Backup restored' : 'Not everything could be saved. This browser\'s storage is full or blocked.');
      onClose();
    } catch (e) { failed(file.name, e); }
  };
  const saveAudio = async (files: File[]) => {
    const work = start(files[0].name);
    try {
      const { assets, failed: bad } = await importAudioFiles(files, ({ done, total, name }) => { if (!work.signal.aborted) setState({ step: 'reading', name: name || files[0].name, share: done / total }); }, work.signal);
      // Cancelled, or the dialog was closed: what has been read stays, but no song is made of it.
      if (work.signal.aborted) return;
      const reasons = bad.map((f) => `${f.name}: ${f.reason}`).join(' ');
      if (!assets.length) { setState({ step: 'choose', error: reasons }); return; }
      let left = 0;
      if (into === 'here') {
        api.update((p) => { const r = placeAssets(p, assets, 0, null); left = assets.length - r.ids.length; return r.project; });
        setUi({ mode: 'studio', pane: 'arrange' });
        toast(`${many(assets.length - left, 'track')} added, starting at bar 1`);
        onClose();
      } else {
        const blank = songFrom(TEMPLATES.find((t) => t.id === 'audio')!.build(), assets[0].name.replace(/\.[^.]+$/, '').slice(0, 80) || 'New song');
        const placed = placeAssets({ ...blank, tracks: [], strips: {} }, assets, 0, null);
        left = assets.length - placed.ids.length;
        await keep([placed.project]);
      }
      if (bad.length) toast(`Not imported: ${reasons}`);
      if (left) toast(`A song holds ${LIMITS.tracks} tracks, so ${many(left, 'file')} did not fit.`);
    } catch (e) { failed(files[0].name, e); }
  };

  const again = <button type="button" className="btn" onClick={() => setState({ step: 'choose' })}>Choose another file</button>;
  const page = (file: string, content: ReactNode, warnings: string[], action: ReactNode) => (
    <div className="io-import">
      <div className="io-options">
        {content}
        {warnings.length > 0 && (
          <section className="io-warnings" aria-label="What will be different">
            <h3>What will be different</h3>
            <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </section>
        )}
      </div>
      <footer className="dialog-foot"><span className="io-ready io-file" title={file}>{file}</span>{again}{action}</footer>
    </div>
  );

  if (state.step === 'preview') {
    const { result, file } = state, several = result.songs.length > 1;
    return page(file, several ? <SongList songs={result.songs} /> : <SongPreview p={result.songs[0]} />, result.warnings,
      <button type="button" className="btn primary" onClick={() => { void save(result); }}>{several ? `Import ${result.songs.length} songs` : 'Import'}</button>);
  }
  if (state.step === 'package') {
    const { contents, restore, file } = state, n = contents.assets.length;
    const sound = <p className="muted">{n ? `With ${many(n, 'sound file')}, ${sizeLabel(contents.size)}. Every one was checked against its fingerprint.` : 'Without sound files.'}</p>;
    if (!restore) return page(file.name, <><SongPreview p={contents.songs[0]} />{sound}</>, contents.warnings, <button type="button" className="btn primary" onClick={() => { void savePackage(state); }}>Import</button>);
    const { plan, sounds } = restore, add = [...plan.missing, ...plan.different], nothing = !planSize(plan) && !sounds;
    return page(file.name, (
      <>
        <h3 className="io-title">Backup</h3>
        {nothing ? <p>Everything in this backup is already here.</p> : <p>Adds {[add.length && many(add.length, 'song'), plan.templates.length && many(plan.templates.length, 'template'), plan.folders.length && many(plan.folders.length, 'folder'), sounds && many(sounds, 'sound file')].filter(Boolean).join(', ')}. What is already here stays as it is.</p>}
        {add.length > 0 && <SongList songs={add} />}
        {sound}
      </>
    ), plan.warnings, <button type="button" className="btn primary" disabled={nothing} onClick={() => { void savePackage(state); }}>Restore</button>);
  }
  if (state.step === 'audio') {
    const { files, short } = state, full = project.tracks.length + files.length > LIMITS.tracks;
    return page(files.length === 1 ? files[0].name : many(files.length, 'sound file'), (
      <>
        <div className="io-table">
          <table>
            <thead><tr><th scope="col">Sound file</th><th scope="col">Size</th></tr></thead>
            <tbody>{files.map((f, i) => <tr key={`${f.name}-${i}`}><td>{f.name}</td><td className="mono">{sizeLabel(f.size)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="io-row"><span>Put into</span><Seg label="Put into" value={into} onChange={setInto} options={[{ value: 'new', label: 'A new song' }, { value: 'here', label: 'This song' }]} /></div>
        <p className="muted">{into === 'new' ? 'The band is silent in the new song.' : `Added to "${project.name}".`} Every file gets a track of its own and starts at bar 1. The files are copied into this browser, so the originals may move.</p>
        {into === 'here' && full && <p className="io-note">A song holds {LIMITS.tracks} tracks, so not all of them will fit.</p>}
        {short && <p className="io-note" role="alert">{short}</p>}
      </>
    ), [], <button type="button" className="btn primary" disabled={!!short} onClick={() => { void saveAudio(files); }}>{files.length === 1 ? 'Import' : `Import ${files.length} files`}</button>);
  }

  const busy = state.step !== 'choose', slow = state.step === 'reading' && state.share !== undefined;
  return (
    <div className="io-import">
      <div className="io-options">
        <div className="io-drop" data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={busy ? (e) => e.preventDefault() : drop}>
          <IconFile size={22} />
          <p role="status">{state.step === 'reading' ? `Reading ${state.name}` : state.step === 'saving' ? 'Saving' : canDrag ? 'Drop a file here' : 'A song or sound files'}</p>
          {slow ? <><progress className="io-progress" max={1} value={state.share} aria-label="Reading files" /><button type="button" className="btn" onClick={() => { turn.current++; job.current?.abort(); setState({ step: 'choose' }); }}>Cancel</button></>
            : <button type="button" className="btn primary" disabled={busy} onClick={() => input.current?.click()}>Choose file</button>}
          <input ref={input} type="file" multiple accept={IMPORT_ACCEPT} hidden aria-label="File to import" onChange={(e) => { void read([...(e.target.files ?? [])]); e.target.value = ''; }} />
        </div>
        {state.step === 'choose' && state.error && <p role="alert" className="field-error">{state.error}</p>}
        <dl>
          <div className="io-fact"><dt>Sound</dt><dd>WAV, MP3, FLAC, AIFF, M4A, AAC and OGG, several at once</dd></div>
          <div className="io-fact"><dt>MIDI</dt><dd>Tracks, tempo, metre and simple drum beats</dd></div>
          <div className="io-fact"><dt>MusicXML</dt><dd>Scores from MuseScore, Dorico, Sibelius and Finale</dd></div>
          <div className="io-fact"><dt>StageWrite</dt><dd>Packages with their sound, song files and backups</dd></div>
        </dl>
        <p className="muted">Files are read on this device. An imported song is always a new song and never replaces one.</p>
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
            <thead><tr><th scope="col">Track</th><th scope="col">Instrument</th><th scope="col">{p.clips.length ? 'Content' : 'Notes'}</th></tr></thead>
            <tbody>{p.tracks.map((t) => {
              const audio = t.kind === 'audio';
              return <tr key={t.id}><td>{t.name}</td><td>{audio ? 'Audio' : instrumentLabel(t.instrument)}</td><td className="mono">{audio ? many(clipCount(p, t.id), 'clip') : p.clips.length ? many(noteCount(p, t.id), 'note') : noteCount(p, t.id)}</td></tr>;
            })}</tbody>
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
