import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { setUi, useStudio } from '../../app/studio';
import { IconPlay, IconStop, IconTrash } from '../../components/Icons';
import { addSnapshot, AUTO_RECENT, damagedSongs, getSong, isOlderCopy, listSnapshots, removeSnapshot, subscribeLibrary, type Snapshot } from '../../state/library';
import { formatOf, OLD_FORMAT } from '../../state/format';
import type { Project } from '../../state/project';
import { useActions } from './actions';
import { describeChanges } from './diff';
import { ForVersion4 } from './ForVersion4';
import { clock, factsOf, isSilent, when } from './facts';
import { lackingSounds } from './missing';
import { Overview } from './Overview';
import { usePreview } from './preview';
import './projects.css';

/** Version history of the open song. */
export function HistoryDialog({ onClose }: { onClose: () => void }) {
  const { project } = useStudio();
  return <HistoryPanel songId={project.id} onClose={onClose} />;
}

/** Versions of any song. The open one is restored in the editor, where Undo works; others where they are stored. */
export function HistoryPanel({ songId, onClose }: { songId: string; onClose: () => void }) {
  const { api, project: open, toast } = useStudio();
  const act = useActions();
  const preview = usePreview();
  const stored = useSyncExternalStore(subscribeLibrary, () => getSong(songId));
  const isOpen = open.id === songId;
  /** A song whose record cannot be read: its versions can be heard and opened as copies, and nothing here touches it. */
  const damaged = useSyncExternalStore(subscribeLibrary, damagedSongs).find((s) => s.id === songId);
  const song = isOpen ? open : stored;
  const [versions, setVersions] = useState<Snapshot[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  /** Shown here, because a message under the dialog would not be seen. */
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(() => listSnapshots(songId).then((v) => { setVersions(v); setFailed(false); }, () => setFailed(true)), [songId]);
  useEffect(() => { void load(); }, [load]);
  /** Sound files that versions lack, by version. */
  const [gone, setGone] = useState<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    if (!versions?.length) return;
    let here = true;
    void lackingSounds(versions).then((m) => { if (here) setGone(m); }, () => { /* nothing to warn of that is known */ });
    return () => { here = false; };
  }, [versions]);
  if (!song && !damaged) return <div className="dialog-body"><p>This song is no longer here.</p></div>;

  const now = () => (api.current().id === songId ? api.current() : getSong(songId) ?? song!);
  const saveVersion = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const ok = await addSnapshot(now(), name.trim() || 'Saved version', 'named');
    setBusy(false);
    if (!ok) { setError('The version could not be saved. This browser\'s storage is full or blocked.'); return; }
    setName('');
    await load();
  };

  const restore = async (v: Snapshot) => {
    setBusy(true);
    setError(null);
    preview.stop();
    const present = now();
    // Without this copy the restore could not be taken back after a reload, so it comes first.
    if (!await addSnapshot(present, 'Before restoring')) {
      setBusy(false);
      setError('Nothing was restored, because the song as it is now could not be kept first. Free some storage and try again.');
      return;
    }
    // The music comes from the version. Where the song is kept, and its identity, stay as they are.
    const back = (p: Project): Project => ({ ...v.project, id: p.id, createdAt: p.createdAt, folder: p.folder, favourite: p.favourite, activeSection: Math.min(p.activeSection, v.project.sections.length - 1), updatedAt: Math.max(Date.now(), p.createdAt + 1) });
    const label = `Restored the version from ${when(v.at).replace(/^(Today|Yesterday)/, (d) => d.toLowerCase())}`;
    if (isOpen) {
      const next = api.update(back);
      toast(label, { label: 'Undo', run: () => { if (!api.undoIfLatest(next)) toast('The song has been changed since. Use Undo to step back.'); } });
    } else {
      // What is replaced is whatever is stored at that moment, which another tab may have changed.
      let before: Project | null = null, after: Project | null = null;
      const ok = await act.patch([songId], (p) => { before = p; return (after = back(p)); });
      const [was, is] = [before as Project | null, after as Project | null];
      if (ok && was && is) toast(label, { label: 'Undo', run: () => {
        let changed = false;
        void act.patch([songId], (p) => {
          changed = p.updatedAt !== is.updatedAt;
          return changed ? p : { ...was, folder: p.folder, favourite: p.favourite };
        }).then(() => { if (changed) toast('The song has been changed since. The version from before is in Version history.'); });
      } });
    }
    setBusy(false);
    onClose();
  };
  const openCopy = async (v: Snapshot) => {
    setBusy(true);
    setError(null);
    preview.stop();
    const copy = await act.keepAsSong({ ...v.project, folder: song?.folder ?? v.project.folder, favourite: false }, 'earlier version');
    setBusy(false);
    if (!copy) return;
    act.open(copy);
    setUi({ mode: 'studio' });
    toast(`Opened "${copy.name}"`);
    onClose();
  };

  return (
    <div className="pj-history">
      {song ? <form className="pj-save-version" onSubmit={(e) => { void saveVersion(e); }}>
        <label className="field"><span className="pj-label">Save "{song.name}" as it is now</span>
          <input className="input" value={name} maxLength={80} placeholder="Name, such as Before the new bridge" onChange={(e) => setName(e.target.value)} /></label>
        <button type="submit" className="btn primary" disabled={busy}>Save a version</button>
      </form> : <p className="pj-history-note">"{damaged!.name}" cannot be read, but these versions of it can. A version opens as a song of its own.</p>}
      {error && <p className="pj-history-note field-error" role="alert">{error}</p>}
      {failed ? <p className="pj-history-note" role="alert">The versions could not be read just now. Close this and try again.</p>
        : versions === null ? <p className="pj-history-note" role="status">Loading versions</p>
          : !versions.length ? <p className="pj-history-note">No versions yet. One is kept when you open and change the song, before a track or section is deleted, and every ten minutes while you work.</p>
            : (
              <ol className="pj-versions">
                {versions.map((v) => {
                  const f = factsOf(v.project);
                  const playing = preview.id === v.id;
                  const silent = isSilent(v.project);
                  const changes = song ? describeChanges(song, v.project) : [];
                  const same = changes.length === 1 && changes[0] === 'The same music';
                  return (
                    <li key={v.id}>
                      <button type="button" className="icon-btn" aria-label={playing ? 'Stop' : `Play the version from ${when(v.at)}`} title={silent ? 'There is nothing to play in this version' : playing ? 'Stop' : 'Play'} disabled={silent} aria-pressed={playing} onClick={() => (playing ? preview.stop() : preview.play(v.id, v.project))}>{playing ? <IconStop size={16} /> : <IconPlay size={16} />}</button>
                      <div className="pj-version">
                        <p className="pj-line"><b>{v.kind === 'named' ? v.label : when(v.at)}</b><span className="pj-note">{v.kind === 'named' ? when(v.at) : v.label}</span><span className="mono pj-note">{clock(f.seconds)}</span></p>
                        {song && <p className="pj-diff">{same ? 'The same as the song now' : `Compared with now: ${changes.slice(0, 4).map((c, i) => (i && !/^"/.test(c) ? c[0].toLowerCase() + c.slice(1) : c)).join(', ')}${changes.length > 4 ? `, and ${changes.length - 4} more` : ''}`}</p>}
                        {isOlderCopy(v.label) && <p className="pj-diff">Kept by itself, just before the song first needed a newer StageWrite. It stays until you delete it.</p>}
                        {gone.get(v.id) ? <p className="pj-diff">{gone.get(v.id)} sound file{gone.get(v.id) === 1 ? '' : 's'} of this version {gone.get(v.id) === 1 ? 'is' : 'are'} not on this device any more</p> : null}
                        <Overview song={v.project} />
                      </div>
                      <div className="pj-version-do">
                        {removing === v.id ? (
                          <><button type="button" className="btn danger" onClick={() => { setRemoving(null); if (playing) preview.stop(); void removeSnapshot(v.id).then((ok) => { if (!ok) setError('The version could not be deleted.'); return load(); }); }}>Delete for good</button><button type="button" className="btn ghost" onClick={() => setRemoving(null)}>Keep</button></>
                        ) : (
                          <>
                            {song && <button type="button" className="btn" disabled={busy || same} title={same ? 'This is the song as it is now' : undefined} onClick={() => { void restore(v); }}>Restore</button>}
                            <button type="button" className="btn ghost" disabled={busy} onClick={() => { void openCopy(v); }}>Open as copy</button>
                            {song && <button type="button" className="icon-btn" aria-label={`Delete the version from ${when(v.at)}`} title="Delete this version" onClick={() => setRemoving(v.id)}><IconTrash size={15} /></button>}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
      {song && formatOf(song) > OLD_FORMAT && <div className="pj-history-note"><ForVersion4 song={song} /></div>}
      {song && <p className="pj-history-note">Automatic versions are kept like this: the last {AUTO_RECENT}, one for each day of the past month, and one for each week of the past year. Every version you name stays until you delete it. Restoring keeps the song as it is now as a version too.</p>}
    </div>
  );
}
