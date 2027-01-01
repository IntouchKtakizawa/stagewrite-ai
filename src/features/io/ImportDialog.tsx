import { withPlayers } from '../../state/project';
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { setUi, useStudio } from '../../app/studio';
import { layoutSong } from '../../audio/arrange';
import { trackSound } from '../band/channels';
import { NumberField } from '../../components/NumberField';
import { Seg, Switch } from '../../components/ui';
import { IconFile } from '../../components/Icons';
import { BPM_MAX, BPM_MIN, clampBpm, MODES, noteName, prefersFlats } from '../../music/theory';
import { metresLabel } from '../../music/metre';
import { barsOf } from '../projects/diff';
import { plainName, placeAssets, stretchClips } from '../../state/clips';
import { speedForTempo } from '../../state/clipTiming';
import { tempoOf } from '../../music/tempo';
import type { AssetInfo } from '../../state/assets';
import { addSnapshot, upsertSongs } from '../../state/library';
import { LIMITS } from '../../state/schema';
import type { Project } from '../../state/schema';
import { songFrom, TEMPLATES } from '../../state/templates';
import { planPackage, planSize, restorePackage, type RestorePlan } from '../projects/backup';
import { storageProblem } from '../projects/storage';
import { cutText, importAudioFiles, roomFor, sizeLabel } from './importAudioFiles';
import { isMidiFile, joinMidi, openZip, plainSound, tempoInNames, tempoInSounds, type Bundle, type Sound } from './stems';
import { IMPORT_ACCEPT, readImportFile, sortOf, type ImportResult } from './importFile';
import { readPackage, relinked, storeAssets, type PackageContents } from './package';
import { withFreshIds } from './songFiles';
import './io.css';

type State = { step: 'choose'; error?: string } | { step: 'reading'; name: string; share?: number } | { step: 'saving' }
  | { step: 'preview'; file: string; result: ImportResult }
  | { step: 'package'; file: File; contents: PackageContents; restore: { plan: RestorePlan; sounds: number } | null }
  | { step: 'audio'; name: string; title: string; sounds: Sound[]; song: ImportResult | null; notes: string[]; short: string | null };
/** Where the tempo of a new song comes from. */
type TempoFrom = 'midi' | 'names' | 'listening' | 'sound' | 'unknown' | 'you';
const TEMPO_WORDS: Record<TempoFrom, string> = {
  midi: 'From the MIDI file', names: 'From the names of the files', listening: 'Listening for the tempo', sound: 'Heard in the sound. Check it with the metronome', unknown: 'Not found, so set it if you know it', you: '',
};

/** Touch screens have nothing to drag files with. */
const canDrag = matchMedia('(hover: hover)').matches;

const noteCount = (p: Project, trackId: string) => p.sections.reduce((n, s) => n + (s.notes[trackId]?.length ?? 0), 0);
const clipCount = (p: Project, trackId: string) => p.clips.filter((c) => c.trackId === trackId).length;
/** Bars of 4/4 that hold this many seconds. The last moment of a file cut a little too long does not ask for a bar. */
const barsFor = (seconds: number, bpm: number) => Math.min(LIMITS.bars, Math.max(1, Math.ceil((seconds * bpm) / 240 - 0.02)));
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

interface Stems extends Bundle { name: string; /** Of the new song. */ title: string }
const listed = (names: string[]) => (names.length > 4 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.join(', '));
/** Everything chosen as one song made elsewhere. Null when it is something else: a score, a package, a single MIDI file. */
async function gather(chosen: File[], sorts: Awaited<ReturnType<typeof sortOf>>[]): Promise<Stems | null> {
  const first = chosen.find((_, i) => sorts[i] === 'song') ?? chosen[0];
  const out: Stems = { name: chosen.length === 1 ? chosen[0].name : many(chosen.length, 'file'), title: chosen.length > 1 && !sorts.includes('song') ? 'Untitled song' : plainName(first.name), sounds: [], midi: [], others: [] };
  if (chosen.length === 1 && isMidiFile(chosen[0])) return null;
  for (const [i, file] of chosen.entries()) {
    if (sorts[i] === 'audio') { out.sounds.push(plainSound(file)); continue; }
    if (sorts[i] === 'package') return null;
    if (isMidiFile(file)) { out.midi.push(file); continue; }
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer()), inside = head[0] === 0x50 && head[1] === 0x4b ? await openZip(file) : null;
    if (!inside) return null;
    out.sounds.push(...inside.sounds); out.midi.push(...inside.midi); out.others.push(...inside.others);
  }
  return out;
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { api, project, toast } = useStudio();
  const [state, setState] = useState<State>({ step: 'choose' });
  const [over, setOver] = useState(false);
  const [into, setInto] = useState<'new' | 'here'>('new');
  const [tempo, setTempo] = useState<{ bpm: number; from: TempoFrom; /** Of the recordings, not rounded for a song. */ exact?: number }>({ bpm: 120, from: 'unknown' });
  const [fit, setFit] = useState(false);
  /** The recordings have a tempo of their own, which is not that of the open song. */
  const songBpm = tempoOf(project).bpmAt(0), theirs = tempo.exact ?? tempo.bpm, fits = (tempo.from === 'names' || tempo.from === 'sound') && Math.abs(theirs - songBpm) >= 0.05;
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
      const stems = await gather(chosen, sorts);
      if (mine !== turn.current) return;
      if (stems) { await offer(stems, mine); return; }
      if (chosen.length > 1) { setState({ step: 'choose', error: 'Choose one song at a time. Sound files can come together, with the MIDI files of the same song.' }); return; }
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

  /** Show what a song from another program will be made of, and find out its tempo. */
  const offer = async ({ name, title, sounds, midi, others }: Stems, mine: number) => {
    const notes = others.length ? [`Not sound or MIDI, so left out: ${listed(others)}`] : [];
    const joined = await joinMidi(midi);
    if (midi.length && !joined) notes.push(`The MIDI files count time in different ways, so only "${midi[0].name}" is used.`);
    let song: ImportResult | null = null;
    if (midi.length) {
      try { song = await readImportFile(joined ?? midi[0]); } catch (e) { if (!sounds.length) throw e; notes.push(`${midi[0].name}: ${storageProblem(e)}`); }
    }
    if (mine !== turn.current) return;
    if (song && !sounds.length) { setState({ step: 'preview', file: name, result: { ...song, warnings: [...song.warnings, ...notes] } }); return; }
    const short = await roomFor(sounds.reduce((n, s) => n + s.size, 0));
    if (mine !== turn.current) return;
    const named = tempoInNames([title, ...sounds.map((s) => s.name)]);
    if (named && !Number.isInteger(named)) notes.push(`The tempo in the names is ${named}. A song here has a whole number of beats a minute.`);
    if (song) setInto('new');
    setState({ step: 'audio', name, title, sounds, song, notes, short });
    if (song) { setTempo({ bpm: song.songs[0].bpm, from: 'midi' }); return; }
    if (named) { setTempo({ bpm: clampBpm(named), from: 'names', exact: named }); return; }
    setTempo({ bpm: 120, from: 'listening' });
    job.current?.abort();
    job.current = new AbortController();
    const heard = await tempoInSounds(sounds, job.current.signal);
    // Whoever has typed a tempo meanwhile knows better.
    if (mine === turn.current) setTempo((t) => (t.from === 'listening' ? { bpm: heard ?? 120, from: heard ? 'sound' : 'unknown', exact: heard ?? undefined } : t));
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void read([...e.dataTransfer.files]);
  };

  /** Keep new songs and show them. */
  const keep = async (ready: Project[], said = `Imported "${ready[0]?.name}"`) => {
    const kept = await upsertSongs(ready);
    if (ready.length === 1) { api.switchTo(ready[0]); setUi({ mode: 'studio', pane: 'arrange' }); toast(said); }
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
  const saveAudio = async ({ title, sounds, song }: Extract<State, { step: 'audio' }>) => {
    const work = start(sounds[0].name);
    turn.current++;
    try {
      const assets: AssetInfo[] = [], bad: string[] = [], cut: string[] = [];
      for (const [i, s] of sounds.entries()) {
        if (work.signal.aborted) return;
        setState({ step: 'reading', name: s.name, share: i / sounds.length });
        try {
          const got = await importAudioFiles([await s.open(work.signal)], undefined, work.signal);
          assets.push(...got.assets); bad.push(...got.failed.map((f) => `${f.name}: ${f.reason}`)); cut.push(...got.short.map(cutText));
        } catch (e) { if ((e as Error)?.name === 'AbortError') return; bad.push(`${s.name}: ${storageProblem(e)}`); }
      }
      // Cancelled, or the dialog was closed: what has been read stays, but no song is made of it.
      if (work.signal.aborted) return;
      const reasons = bad.join(' ');
      if (!assets.length) { setState({ step: 'choose', error: reasons }); return; }
      let left = 0;
      if (into === 'here') {
        await addSnapshot(api.current(), 'Before importing');
        api.update((p) => { const r = placeAssets(p, assets, 0, null); left = assets.length - r.ids.length; return fits && fit ? stretchClips(r.project, r.ids, speedForTempo(p, { start: 0 }, theirs)) : r.project; });
        setUi({ mode: 'studio', pane: 'arrange' });
        toast(`${many(assets.length - left, 'track')} added, starting at bar 1`);
        onClose();
      } else {
        const blank = songFrom(withPlayers(TEMPLATES.find((t) => t.id === 'audio')!.build()), title), now = Date.now();
        const base: Project = song ? { ...withFreshIds(song.songs, api.current())[0], name: title, createdAt: now, updatedAt: now + 1 } : { ...blank, tracks: [], strips: {} };
        const placed = placeAssets({ ...base, bpm: tempo.bpm }, assets, 0, null);
        left = assets.length - placed.ids.length;
        await keep([song ? placed.project : { ...placed.project, sections: placed.project.sections.map((s) => ({ ...s, bars: barsFor(Math.max(...assets.map((a) => a.seconds)), tempo.bpm) })) }], placed.ids.length > 1 ? `Imported ${many(placed.ids.length, 'file')}` : undefined);
      }
      if (cut.length) toast(cut.join(' '), undefined, true);
      if (bad.length) toast(`Not imported: ${reasons}`);
      if (left) toast(`A song holds ${LIMITS.tracks} tracks, so ${many(left, 'file')} did not fit.`);
    } catch (e) { failed(sounds[0].name, e); }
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
    const { sounds, song, notes, short, name } = state, tracks = song?.songs[0].tracks.length ?? 0, full = (into === 'here' ? project.tracks.length : tracks) + sounds.length > LIMITS.tracks;
    return page(name, (
      <>
        <div className="io-table">
          <table>
            <thead><tr><th scope="col">Sound file</th><th scope="col">Size</th></tr></thead>
            <tbody>{sounds.map((f, i) => <tr key={`${f.name}-${i}`}><td>{f.name}</td><td className="mono">{sizeLabel(f.size)}</td></tr>)}</tbody>
          </table>
        </div>
        {song ? <p>With {many(tracks, 'track')} of notes from MIDI, in a new song.</p>
          : <div className="io-row"><span>Put into</span><Seg label="Put into" value={into} onChange={setInto} options={[{ value: 'new', label: 'A new song' }, { value: 'here', label: 'This song' }]} /></div>}
        {into === 'new' && (
          <div className="io-row"><span>Tempo</span><div className="io-bars">
            <NumberField label="Tempo of the new song" className="input" value={tempo.bpm} min={BPM_MIN} max={BPM_MAX} format={(v) => `${v} BPM`} onChange={(v) => setTempo({ bpm: clampBpm(v), from: 'you' })} />
            <span className="muted" role="status">{TEMPO_WORDS[tempo.from]}</span>
          </div></div>
        )}
        {into === 'here' && fits && <Switch checked={fit} onChange={setFit} label={`Fit to ${+songBpm.toFixed(1)} BPM`} desc={`${tempo.from === 'sound' ? 'Sounds like' : 'The names say'} ${+theirs.toFixed(1)} BPM. The pitch stays the same`} />}
        <p className="muted">{into === 'new' ? 'The recordings keep their own speed, whatever the tempo.' : `Added to "${project.name}", whose tempo stays as it is.`} Every file gets a track of its own and starts at bar 1. The files are copied into this browser, so the originals may move.</p>
        {full && <p className="io-note">A song holds {LIMITS.tracks} tracks, so not all of them will fit.</p>}
        {short && <p className="io-note" role="alert">{short}</p>}
      </>
    ), [...notes, ...(song?.warnings ?? [])], <button type="button" className="btn primary" disabled={!!short} onClick={() => { void saveAudio(state); }}>{sounds.length === 1 ? 'Import' : `Import ${sounds.length} files`}</button>);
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
          <input ref={input} type="file" multiple accept={`${IMPORT_ACCEPT},.zip,application/zip`} hidden aria-label="File to import" onChange={(e) => { void read([...(e.target.files ?? [])]); e.target.value = ''; }} />
        </div>
        {state.step === 'choose' && state.error && <p role="alert" className="field-error">{state.error}</p>}
        <dl>
          <div className="io-fact"><dt>Sound</dt><dd>WAV, MP3, FLAC, AIFF, M4A, AAC and OGG, several at once</dd></div>
          <div className="io-fact"><dt>MIDI</dt><dd>Tracks, tempo, metre and simple drum beats</dd></div>
          <div className="io-fact"><dt>MusicXML</dt><dd>Scores from MuseScore, Dorico, Sibelius and Finale</dd></div>
          <div className="io-fact"><dt>StageWrite</dt><dd>Packages with their sound, song files and backups</dd></div>
          <div className="io-fact"><dt>Other programs</dt><dd>Export each track as a sound file from the very start of the song. Choose them all, or a ZIP of them, together with the MIDI file if there is one</dd></div>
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
        <div className="io-fact"><dt>Metre</dt><dd>{metresLabel(layoutSong(p).metres)}</dd></div>
        <div className="io-fact"><dt>Key</dt><dd>{noteName(p.tonic, flats)} {MODES[p.mode].label.toLowerCase()}</dd></div>
      </dl>
      {p.tracks.length > 0 && (
        <div className="io-table">
          <table>
            <thead><tr><th scope="col">Track</th><th scope="col">Instrument</th><th scope="col">{p.clips.length ? 'Content' : 'Notes'}</th></tr></thead>
            <tbody>{p.tracks.map((t) => {
              const audio = t.kind === 'audio';
              return <tr key={t.id}><td>{t.name}</td><td>{trackSound(t)}</td><td className="mono">{audio ? many(clipCount(p, t.id), 'clip') : p.clips.length ? many(noteCount(p, t.id), 'note') : noteCount(p, t.id)}</td></tr>;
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
        <tbody>{songs.map((s, i) => <tr key={`${s.id}-${i}`}><td>{s.name}</td><td className="mono">{barsOf(s)}</td><td className="mono">{s.bpm}</td><td className="mono">{metresLabel(layoutSong(s).metres)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
