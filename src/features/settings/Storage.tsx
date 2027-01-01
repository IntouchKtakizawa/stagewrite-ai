import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useStudio } from '../../app/studio';
import { onAssets, type AssetInfo } from '../../state/assets';
import { askToPersist, isPersisted, storageIsPersistent, subscribeLibrary, unreadableCount, unreadableDump } from '../../state/library';
import { sizeLabel } from '../io/importAudioFiles';
import { sortOf } from '../io/importFile';
import { readPackage, type PackageContents } from '../io/package';
import { FILE_KINDS } from '../io/fileNames';
import { saveFile } from '../io/saveFile';
import { songCount, useActions } from '../projects/actions';
import { planPackage, planRestore, planSize, restorePackage, runRestore, type RestorePlan } from '../projects/backup';
import { FolderBackup } from '../projects/FolderBackup';
import { LOW_SPACE, spaceUsed, storageProblem, type SpaceUsed } from '../projects/storage';
import { checkAudio, deleteUnused, findUnused } from '../projects/unusedAssets';
import { Row } from './Row';

const fileCount = (n: number) => `${n.toLocaleString('en-GB')} sound file${n === 1 ? '' : 's'}`;
interface Plan { file: File; plan: RestorePlan; pack: PackageContents | null; sounds: number }

export function Storage() {
  const { api, project, toast } = useStudio();
  const act = useActions();
  const unreadable = useSyncExternalStore(subscribeLibrary, unreadableCount);
  const works = useSyncExternalStore(subscribeLibrary, storageIsPersistent);
  const [used, setUsed] = useState<SpaceUsed | null>(null);
  const [kept, setKept] = useState<boolean | null>(null);
  const [refused, setRefused] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** What is going on, or '' when nothing is. */
  const [busy, setBusy] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const job = useRef<AbortController | null>(null);

  const measure = useCallback(() => { void spaceUsed().then(setUsed, () => setUsed(null)); }, []);
  useEffect(() => { measure(); void isPersisted().then(setKept); const stop = onAssets(measure); return () => { stop(); job.current?.abort(); }; }, [measure]);

  /** Do something that takes a while, with progress and a way out. */
  const work = async (what: string, fn: (w: { signal: AbortSignal; onProgress: (share: number) => void }) => Promise<void>) => {
    const control = new AbortController();
    job.current = control;
    setError(null); setMessage(null); setBusy(what);
    try { await fn({ signal: control.signal, onProgress: (x) => setBusy(`${what}, ${Math.round(x * 100)}%`) }); } catch (e) { if ((e as Error)?.name !== 'AbortError') setError(storageProblem(e)); }
    setBusy('');
    measure();
  };
  const read = async (f: File | undefined) => {
    if (!f) return;
    setPlan(null);
    await work(`Reading ${f.name}`, async (w) => {
      if (await sortOf(f) !== 'package') { setPlan({ file: f, plan: await planRestore(await f.text(), project), pack: null, sounds: 0 }); return; }
      const pack = await readPackage(f, w);
      if (pack.kind !== 'library') throw new Error('This package holds one song. Open it with Import.');
      setPlan({ file: f, pack, ...await planPackage(pack, project) });
    });
  };
  const restore = () => {
    if (!plan) return;
    setPlan(null);
    void work('Restoring', async (w) => {
      const ok = plan.pack ? await restorePackage(plan.file, plan.pack, plan.plan, w) : await runRestore(plan.plan);
      if (ok) setMessage('Restored. The songs are in Projects.'); else setError('Not everything could be saved. This browser\'s storage is full or blocked.');
    });
  };
  const count = plan ? planSize(plan.plan) + plan.sounds : 0;

  return (
    <section className="set-group">
      <h3>Storage and backup</h3>
      <p className="set-note">Your songs are stored in this browser, on this device. There is no account, and nothing is sent anywhere. To move them to another device, save a backup here and restore it there.</p>
      <Row label="Songs"><output>{used?.songs != null ? <><span className="mono">{sizeLabel(used.songs)}</span>, versions and deleted songs included</> : used ? 'Could not be counted' : 'Counting'}</output></Row>
      <Row label="Sound files"><output>{!used ? 'Counting' : used.files ? <><span className="mono">{sizeLabel(used.audio)}</span> in {fileCount(used.files)}</> : 'None'}</output></Row>
      <Row label="Room left"><output>{used?.left != null ? <>About <span className="mono">{sizeLabel(used.left)}</span></> : 'This browser does not say'}</output></Row>
      {used?.left != null && used.left < LOW_SPACE && <p className="set-note bad" role="alert">Space is running low. A minute of recording takes about 17 MB. Look for unused files below, or empty Recently deleted in Projects.</p>}
      <Row label="Protection"><output>{!works ? 'Songs cannot be stored in this window' : kept ? 'On. The browser keeps your songs until you delete them' : kept === false ? 'Off. The browser may clear songs if the device runs low on space' : 'This browser does not say'}</output></Row>
      {works && kept === false && (
        <div className="set-actions"><button type="button" className="btn" onClick={() => { void askToPersist().then((r) => { setKept(r); setRefused(r !== true); }); }}>Ask the browser to keep my songs</button></div>
      )}
      {refused && !kept && <p className="set-note" role="status">The browser said no for now. Browsers often agree once a site is installed or used regularly. Until then, keep a backup.</p>}
      <div className="set-actions">
        <button type="button" className="btn" disabled={!!busy} onClick={() => { void act.backUpAll(); }}>Back up all songs</button>
        {!!used?.files && <button type="button" className="btn" disabled={!!busy} onClick={() => { void act.backUpWithSound(); }}>Back up with sound files</button>}
        <button type="button" className="btn" disabled={!!busy} onClick={() => input.current?.click()}>Restore from a backup</button>
        <input ref={input} type="file" accept=".json,.stagewrite,application/json" hidden aria-label="Backup file" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <p className="set-note">A backup holds every song, folder and template. Earlier versions of songs and deleted songs are not in it.</p>
      {!!used?.files && <p className="set-note">"Back up all songs" does not contain sound files: recordings and imported audio would be missing after restoring it. "Back up with sound files" has them all.</p>}
      {works && <FolderBackup />}
      {busy && <div className="set-actions"><p className="set-note" role="status">{busy}</p><button type="button" className="btn" onClick={() => job.current?.abort()}>Cancel</button></div>}
      {error && <p className="set-note bad" role="alert">{error}</p>}
      {message && <p className="set-note" role="status">{message}</p>}
      {plan && (
        <div className="set-plan" role="group" aria-label="Restore">
          <p>{count ? `From ${plan.file.name}:` : `Everything in ${plan.file.name} is already here.`}</p>
          <ul>
            {plan.plan.missing.length > 0 && <li>{songCount(plan.plan.missing.length)} to add</li>}
            {plan.plan.different.length > 0 && <li>{songCount(plan.plan.different.length)} differ from yours. The backup's version is added beside yours.</li>}
            {count > 0 && plan.plan.same > 0 && <li>{songCount(plan.plan.same)} already here, left alone</li>}
            {plan.plan.templates.length > 0 && <li>{plan.plan.templates.length} template{plan.plan.templates.length === 1 ? '' : 's'} to add</li>}
            {plan.plan.folders.length > 0 && <li>{plan.plan.folders.length} folder{plan.plan.folders.length === 1 ? '' : 's'} to add</li>}
            {plan.sounds > 0 && <li>{fileCount(plan.sounds)} to add</li>}
            {plan.plan.warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
          <div className="set-actions">{count > 0 && <button type="button" className="btn primary" onClick={restore}>Restore</button>}<button type="button" className="btn" onClick={() => setPlan(null)}>{count ? 'Cancel' : 'OK'}</button></div>
        </div>
      )}
      {!!used?.files && <SoundFiles states={api.states} work={work} busy={!!busy} say={setMessage} fail={setError} />}
      {unreadable > 0 && (
        <>
          <p className="set-note">{songCount(unreadable)} could not be read. {unreadable === 1 ? 'It is' : 'They are'} still stored, untouched.</p>
          <div className="set-actions"><button type="button" className="btn" onClick={() => { void unreadableDump().then((d) => saveFile(JSON.stringify(d, null, 1), 'stagewrite-unreadable', FILE_KINDS.json)).then((o) => { if (o !== 'cancelled') toast(`Unreadable songs ${o}`); }); }}>Export unreadable songs</button></div>
        </>
      )}
    </section>
  );
}

type WorkFn = (what: string, fn: (w: { signal: AbortSignal; onProgress: (share: number) => void }) => Promise<void>) => Promise<void>;

/** Checking the sound files, and clearing out those that nothing uses. */
function SoundFiles({ states, work, busy, say, fail }: { states: Parameters<typeof deleteUnused>[1]; work: WorkFn; busy: boolean; say: (m: string) => void; fail: (m: string) => void }) {
  const [unused, setUnused] = useState<AssetInfo[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const picked = unused?.filter((a) => chosen.has(a.id)) ?? [];
  const look = () => work('Looking for unused files', async () => {
    const found = await findUnused(states());
    setUnused(found);
    // Nothing is ticked beforehand: a recording nobody uses may still be the only copy of it.
    setChosen(new Set());
    if (!found.length) say('Every sound file is used by a song, a version, a template or something in Recently deleted.');
  });
  const remove = () => work('Deleting', async () => {
    const r = await deleteUnused(picked.map((a) => a.id), states);
    if ('refused' in r) { fail(r.refused); return; }
    setUnused((u) => u?.filter((a) => !chosen.has(a.id)) ?? null);
    setChosen(new Set());
    say(`${fileCount(r.deleted.length)} deleted, ${sizeLabel(r.deleted.reduce((n, a) => n + a.size, 0))} freed.${r.kept ? ` ${fileCount(r.kept)} kept, because something uses ${r.kept === 1 ? 'it' : 'them'} now.` : ''}`);
  });
  const check = () => work('Checking the sound files', async (w) => {
    const r = await checkAudio(w.onProgress, w.signal), bad = [...new Set([...r.damaged, ...r.empty].map((a) => a.name))];
    if (bad.length) fail(`${fileCount(bad.length)} ${bad.length === 1 ? 'is' : 'are'} damaged: ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? ' and more' : ''}. Import ${bad.length === 1 ? 'the original' : 'the originals'} again, or open a backup with sound files.`);
    else say(`${fileCount(r.checked)} checked. All are whole.`);
  });
  return (
    <>
      <div className="set-actions">
        <button type="button" className="btn" disabled={busy} onClick={() => { void look(); }}>Find unused files</button>
        <button type="button" className="btn" disabled={busy} onClick={() => { void check(); }}>Check sound files</button>
      </div>
      {!!unused?.length && (
        <div className="set-plan" role="group" aria-label="Unused files">
          <p>{fileCount(unused.length)}, {sizeLabel(unused.reduce((n, a) => n + a.size, 0))}, {unused.length === 1 ? 'is' : 'are'} not used by any song, version, template or deleted song. Tick what may go. This cannot be undone.</p>
          <label className="set-pick"><input type="checkbox" checked={picked.length === unused.length} onChange={(e) => setChosen(new Set(e.target.checked ? unused.map((a) => a.id) : []))} /><span>All of them</span></label>
          <div className="set-files">
            {unused.map((a) => (
              <label key={a.id} className="set-pick">
                <input type="checkbox" checked={chosen.has(a.id)} onChange={(e) => setChosen((c) => { const n = new Set(c); if (e.target.checked) n.add(a.id); else n.delete(a.id); return n; })} />
                <span>{a.name}</span><small>{a.source === 'recording' ? 'Recording, ' : ''}{new Date(a.created).toLocaleDateString('en-GB')}</small><span className="mono">{sizeLabel(a.size)}</span>
              </label>
            ))}
          </div>
          <div className="set-actions">
            <button type="button" className="btn danger" disabled={busy || !picked.length} onClick={() => { void remove(); }}>{picked.length ? `Delete ${fileCount(picked.length)}` : 'Delete'}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setUnused(null)}>Close list</button>
          </div>
        </div>
      )}
    </>
  );
}
