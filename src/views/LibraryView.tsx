import { useRef, useSyncExternalStore } from 'react';
import { buildTimeline, encodeShare, isTouched, newProject, parseProject, type Project, type ProjectApi } from '../state/project';
import { loadLibrary, removeSong, subscribeLibrary, upsertSong, upsertSongs } from '../state/library';
import { buildMidi, download } from '../audio/midi';
import { chordSymbol, MODES, noteName, romanNumeral, uid } from '../music/theory';
import { IconCopy, IconDownload, IconFile, IconPlus, IconShare, IconTrash, IconUpload } from '../components/Icons';

interface Props {
  api: ProjectApi;
  flats: boolean;
  toast: (msg: string, action?: { label: string; run: () => void }) => void;
  onOpened: () => void;
}

const slug = (s: string) => s.trim().replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'song';

export function chordChart(p: Project, flats: boolean): string {
  const lines = [p.name, `${noteName(p.tonic, flats)} ${MODES[p.mode].label} · ${p.bpm} BPM · 4/4`, ''];
  p.sections.forEach((s) => {
    lines.push(`[${s.name}]${s.repeat > 1 ? ` x${s.repeat}` : ''}`);
    const bars = s.chords.map((c) => `${chordSymbol(c, flats)}${c.beats !== 4 ? ` (${c.beats})` : ''}`);
    for (let i = 0; i < bars.length; i += 4) lines.push('| ' + bars.slice(i, i + 4).map((b) => b.padEnd(10)).join('| ') + '|');
    lines.push('  ' + s.chords.map((c) => romanNumeral(c, p.tonic, p.mode)).join('  '));
    lines.push('');
  });
  if (p.notes.trim()) lines.push('Notes', p.notes.trim(), '');
  lines.push('Made with StageWrite');
  return lines.join('\n');
}

// Cache the parsed list per storage snapshot so useSyncExternalStore gets a stable value.
let cacheRaw: string | null | undefined;
let cacheList: Project[] = [];
function librarySnapshot(): Project[] {
  let raw: string | null = null;
  try { raw = localStorage.getItem('stagewrite2:library'); } catch { /* blocked */ }
  if (raw !== cacheRaw) { cacheRaw = raw; cacheList = loadLibrary(); }
  return cacheList;
}

export function LibraryView({ api, flats, toast, onOpened }: Props) {
  const { project: p, switchTo } = api;
  const library = useSyncExternalStore(subscribeLibrary, librarySnapshot);
  const fileRef = useRef<HTMLInputElement>(null);
  // The open song appears in the list as soon as it has been changed (autosave runs shortly after).
  const songs = isTouched(p) && !library.some((x) => x.id === p.id) ? [p, ...library] : library.map((x) => (x.id === p.id ? p : x));

  const failed = () => toast('Your device storage is full or blocked. Download a backup to keep your songs safe.');

  const saveCopy = () => {
    const copy: Project = { ...p, id: uid(), name: `${p.name} (copy)`.slice(0, 80), createdAt: Date.now(), updatedAt: Date.now() };
    if (!upsertSong(copy)) return failed();
    toast(`Saved a copy: "${copy.name}"`, { label: 'Open', run: () => { switchTo(copy); onOpened(); } });
  };

  const share = async () => {
    const url = `${location.origin}${location.pathname}#s=${encodeShare(p)}`;
    try {
      if (navigator.share) await navigator.share({ title: p.name, text: `Check out my chord progression "${p.name}"`, url });
      else { await navigator.clipboard.writeText(url); toast('Share link copied. It includes chords, sections, tempo and lyrics.'); }
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') {
        try { await navigator.clipboard.writeText(url); toast('Share link copied'); } catch { toast('Could not share from this browser'); }
      }
    }
  };

  const exportMidi = () => {
    download(buildMidi(buildTimeline(p), p.bpm, p.playback.drumsOn ? p.playback.drums : null) as BlobPart, `${slug(p.name)}.mid`, 'audio/midi');
    toast('MIDI exported — drop it into any DAW');
  };
  const exportChart = () => { download(chordChart(p, flats), `${slug(p.name)}-chords.txt`, 'text/plain'); toast('Chord chart downloaded'); };
  const copyChart = async () => { try { await navigator.clipboard.writeText(chordChart(p, flats)); toast('Chord chart copied'); } catch { toast('Clipboard unavailable — use Chart file instead'); } };
  const exportBackup = () => {
    download(JSON.stringify({ app: 'stagewrite', version: 2, projects: songs }, null, 2), 'stagewrite-backup.json', 'application/json');
    toast(`Backup downloaded (${songs.length} song${songs.length === 1 ? '' : 's'})`);
  };

  const importFile = async (f: File) => {
    let data: unknown;
    try { data = JSON.parse(await f.text()); } catch { toast('That file is not a StageWrite backup (it is not valid JSON).'); return; }
    const items: unknown[] = Array.isArray((data as { projects?: unknown })?.projects) ? (data as { projects: unknown[] }).projects : [data];
    const ids = new Set(library.map((l) => l.id));
    ids.add(p.id);
    const valid = items.map(parseProject).filter((x): x is Project => x !== null).map((x) => (ids.has(x.id) ? { ...x, id: uid() } : x));
    const skipped = items.length - valid.length;
    if (!valid.length) { toast('No songs could be read from that file.'); return; }
    if (!upsertSongs(valid)) return failed();
    toast(`Imported ${valid.length} song${valid.length > 1 ? 's' : ''}${skipped ? `; skipped ${skipped} damaged` : ''}`);
  };

  const open = (x: Project) => { if (x.id !== p.id) switchTo(x); toast(`Opened "${x.name}"`); onOpened(); };

  const newSong = () => {
    const previous = p;
    switchTo(newProject());
    toast(isTouched(previous) ? `New song started. "${previous.name}" is saved in Songs.` : 'New song started');
    onOpened();
  };

  const remove = (x: Project) => {
    const wasOpen = x.id === p.id;
    if (wasOpen) switchTo(newProject());
    if (!removeSong(x.id)) return failed();
    toast(`Deleted "${x.name}"`, {
      label: 'Undo',
      run: () => { upsertSong(x); if (wasOpen) switchTo(x); },
    });
  };

  const duplicate = (x: Project) => {
    if (!upsertSong({ ...x, id: uid(), name: `${x.name} (copy)`.slice(0, 80), createdAt: Date.now(), updatedAt: Date.now() })) failed();
  };

  const fmt = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="view">
      <header className="view-head">
        <h1>Songs</h1>
        <span className="eyebrow">Saved automatically on this device</span>
      </header>

      <section className="card">
        <div className="card-head"><div><h2>This song</h2><div className="sub">{p.name} · {p.sections.length} section{p.sections.length > 1 ? 's' : ''}{api.saveFailed ? ' · not saved: storage full or blocked' : ''}</div></div></div>
        <div className="action-grid">
          <button className="action-tile" onClick={share}><IconShare />Share link<span>Chords, tempo and lyrics</span></button>
          <button className="action-tile" onClick={exportMidi}><IconDownload />MIDI<span>Chords, bass & drums</span></button>
          <button className="action-tile" onClick={copyChart}><IconCopy />Copy chart<span>Plain-text chords</span></button>
          <button className="action-tile" onClick={exportChart}><IconFile />Chart file<span>.txt download</span></button>
          <button className="action-tile" onClick={saveCopy}><IconCopy />Save a copy<span>Branch off a new version</span></button>
          <button className="action-tile" onClick={newSong}><IconPlus />New song<span>This one stays saved</span></button>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div><h2>Your songs</h2><div className="sub">{songs.length} song{songs.length === 1 ? '' : 's'} · newest first</div></div>
        </div>
        {songs.length === 0 ? (
          <div className="empty"><div className="big" aria-hidden>♫</div><p>No songs yet. Change anything in this song and it is saved here automatically.</p></div>
        ) : (
          <ul className="project-list">
            {songs.map((x) => (
              <li key={x.id} className={`project-item ${x.id === p.id ? 'current' : ''}`}>
                <div className="badge" aria-hidden>{noteName(x.tonic, flats)}{MODES[x.mode].minorish ? 'm' : ''}</div>
                <button className="info" style={{ textAlign: 'left' }} onClick={() => open(x)} aria-current={x.id === p.id ? 'true' : undefined}>
                  <b>{x.name}{x.id === p.id && <span className="open-tag"> · open</span>}</b>
                  <span>{x.sections[0]?.chords.slice(0, 4).map((c) => chordSymbol(c, flats)).join(' – ')} · {fmt(x.updatedAt)}</span>
                </button>
                <button className="icon-btn" aria-label={`Duplicate ${x.name}`} onClick={() => duplicate(x)}><IconCopy size={18} /></button>
                <button className="icon-btn" aria-label={`Delete ${x.name}`} onClick={() => remove(x)}><IconTrash size={18} /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn sm" onClick={exportBackup}><IconDownload size={16} /> Backup all</button>
          <button className="btn sm" onClick={() => fileRef.current?.click()}><IconUpload size={16} /> Import</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
        </div>
      </section>
    </div>
  );
}
