import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getUi, setUi, useStudio, useUi } from '../../app/studio';
import { Dialog } from '../../components/ui';
import { damagedSongs, listSnapshots, onNotice, storageProblem, subscribeLibrary, waitingSong, type Recovered, type StartReport, type StorageProblem } from '../../state/library';
import type { ConflictChoice, Project } from '../../state/project';
import { useActions } from './actions';
import { describeChanges } from './diff';
import { readTold, writeTold } from './prefs';
import { BackupStrip } from './FolderBackup';
import { MissingFiles } from './MissingFiles';
import './guard.css';

const PROBLEMS: Record<StorageProblem, string> = {
  none: 'This browser does not let StageWrite store songs, perhaps because of a private window. Export your song before you close the page.',
  blocked: 'Your saved songs could not be opened because another StageWrite tab is holding them. They are safe. Close the other tabs, then reload.',
  outdated: 'A newer StageWrite is open in another tab. Reload this page to go on saving.',
  unreadable: 'Your saved songs could not be opened just now. Nothing has been deleted. Reload the page, or restart the browser if this stays.',
  full: 'This device is out of storage, so your latest changes are not saved. Free some space, or export the song to a file.',
  closed: 'The browser has closed its storage, so your latest changes are not saved. Reload the page.',
  failed: 'Your latest changes could not be saved. StageWrite keeps trying. Export the song to be safe.',
};

const time = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const recoveredText = (r: Recovered) => ({
  restored: `"${r.name}", with changes made up to ${time(r.at)}`,
  copy: `"${r.name}", kept as a separate song because the saved one had changed since`,
  version: `"${r.name}", kept as a version of the deleted song`,
})[r.how];

function Strip({ children, alert }: { children: ReactNode; alert?: boolean }) {
  return <div className="guard" role={alert ? 'alert' : 'status'}>{children}</div>;
}

/** Everything the user has to be told about the safety of their songs, above the work instead of on top of it. */
export function SongGuard({ report }: { report: StartReport }) {
  const { api, project: p, toast, openDialog } = useStudio();
  const { conflict, saveState } = api;
  const problem = useSyncExternalStore(subscribeLibrary, storageProblem);
  const waiting = useSyncExternalStore(subscribeLibrary, waitingSong);
  // An ordinary reload also puts back the last moment's work. Only a crash, or a surprise, is news.
  const [recovered, setRecovered] = useState(() => report.recovered.filter((r) => !r.closing || r.how !== 'restored'));

  useEffect(() => onNotice(toast), [toast]);
  const greeted = useRef(false);
  useEffect(() => {
    if (greeted.current) return;
    greeted.current = true;
    if (report.importedV2) toast(`${report.importedV2 === 1 ? 'Your song' : `Your ${report.importedV2} songs`} from the previous version ${report.importedV2 === 1 ? 'is' : 'are'} here.`, getUi().mode === 'projects' ? undefined : { label: 'Show', run: () => setUi({ mode: 'projects' }) });
  }, [report, toast]);

  const [putOff, setPutOff] = useState<object | null>(null);
  const failing = saveState === 'failed' || problem === 'blocked' || problem === 'unreadable' || problem === 'outdated';
  return (
    <>
      {failing && (
        <Strip alert>
          <p>{PROBLEMS[problem ?? 'failed']}</p>
          {problem === 'full' && <button type="button" className="btn" onClick={() => openDialog('settings')}>Free some space</button>}
          <button type="button" className="btn" onClick={() => openDialog('export')}>Export</button>
          {(problem === 'blocked' || problem === 'outdated' || problem === 'unreadable' || problem === 'closed') && <button type="button" className="btn" onClick={() => location.reload()}>Reload</button>}
        </Strip>
      )}
      {!failing && waiting && (
        <Strip alert>
          <p>The changes to "{waiting.name}" are not saved{problem === 'full' ? ', because this device is out of storage. Free some space, or open the song and export it' : ' yet. StageWrite keeps trying. Open the song and export it to be safe'}.</p>
          <button type="button" className="btn" onClick={() => api.switchTo(waiting)}>Open "{waiting.name}"</button>
        </Strip>
      )}
      {conflict && (
        <Strip alert>
          <p>{conflict.theirs ? `"${p.name}" was changed in another tab. Your changes here are not being saved.` : `"${p.name}" was deleted in another tab.`}</p>
          <button type="button" className="btn primary" onClick={() => setPutOff(null)}>Choose what to keep</button>
        </Strip>
      )}
      {recovered.length > 0 && (
        <Strip>
          <p>StageWrite closed before everything was saved. Recovered {recovered.map(recoveredText).join('; ')}.</p>
          <button type="button" className="btn" onClick={() => setRecovered([])}>OK</button>
        </Strip>
      )}
      <DamagedStrip />
      <MissingFiles />
      <BackupStrip />
      <Dialog open={!!conflict && putOff !== conflict} onClose={() => setPutOff(conflict)} title={conflict?.theirs ? 'Changed in another tab' : 'Deleted in another tab'}>
        {conflict && <ConflictChoices mine={p} theirs={conflict.theirs} onChoose={api.resolveConflict} />}
      </Dialog>
    </>
  );
}

/** Songs that could not be opened, until the user has seen it. Projects has a place of its own for them. */
function DamagedStrip() {
  const { toast } = useStudio();
  const act = useActions();
  const songs = useSyncExternalStore(subscribeLibrary, damagedSongs), away = useUi((s) => s.mode !== 'projects');
  const [told, setTold] = useState(readTold), [busy, setBusy] = useState(false);
  const news = songs.filter((s) => !told.includes(s.id));
  if (!news.length || !away) return null;
  const [one] = news, single = news.length === 1;
  const seen = () => { const next = [...told, ...news.map((s) => s.id)]; writeTold(next); setTold(next); };
  const openLast = async () => {
    setBusy(true);
    const [v] = await listSnapshots(one.id).catch(() => []);
    const copy = v && await act.keepAsSong({ ...v.project, name: one.name }, 'last version');
    setBusy(false);
    if (!v) toast('Its versions could not be read just now. Try again in a moment.');
    if (!copy) return;
    act.open(copy);
    seen();
  };
  return (
    <Strip alert>
      <p>{single ? `"${one.name}"` : `${news.map((s) => `"${s.name}"`).slice(0, 3).join(', ')}${news.length > 3 ? ` and ${news.length - 3} more` : ''}`} could not be opened, because {single ? 'its' : 'their'} stored data cannot be read. {single ? 'It is' : 'They are'} still in this browser, untouched.{single && !one.versions ? ' There is no saved version of it.' : ''}</p>
      {single && one.versions > 0 && <button type="button" className="btn primary" disabled={busy} onClick={() => { void openLast(); }}>Open its last version</button>}
      <button type="button" className="btn" onClick={() => setUi({ mode: 'projects' })}>Show in Projects</button>
      <button type="button" className="btn" onClick={seen}>OK</button>
    </Strip>
  );
}

function ConflictChoices({ mine, theirs, onChoose }: { mine: Project; theirs: Project | null; onChoose: (c: ConflictChoice) => Promise<boolean> }) {
  const [error, setError] = useState(false);
  const choose = (c: ConflictChoice) => { setError(false); void onChoose(c).then((ok) => setError(!ok)); };
  const refused = error && <p className="field-error" role="alert">Nothing was changed, because the other version could not be kept first. Free some storage, or export this song to a file, and try again.</p>;
  if (!theirs) {
    return (
      <>
        <div className="dialog-body"><p>"{mine.name}" is in Recently deleted. It is still open here, as you last left it.</p>{refused}</div>
        <footer className="dialog-foot">
          <button type="button" className="btn" onClick={() => choose('theirs')}>Close it here</button>
          <button type="button" className="btn primary" onClick={() => choose('mine')}>Keep the song</button>
        </footer>
      </>
    );
  }
  const changes = describeChanges(theirs, mine);
  return (
    <>
      <div className="dialog-body guard-choice">
        <p>Two tabs have changed "{mine.name}". Compared with the other tab, this one has:</p>
        <ul>{changes.map((c) => <li key={c}>{c}</li>)}</ul>
        <p className="muted">Whichever you choose, the other one can be found again in Version history.</p>
        {refused}
      </div>
      <footer className="dialog-foot guard-foot">
        <button type="button" className="btn" onClick={() => choose('theirs')}>Use the other tab's</button>
        <button type="button" className="btn" onClick={() => choose('mine')}>Use this tab's</button>
        <button type="button" className="btn primary" onClick={() => choose('both')}>Keep both songs</button>
      </footer>
    </>
  );
}
