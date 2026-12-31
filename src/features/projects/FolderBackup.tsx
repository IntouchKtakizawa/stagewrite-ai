import { useEffect, useState, useSyncExternalStore } from 'react';
import { useStudio, useUi } from '../../app/studio';
import { assetsOf } from '../../state/daw';
import { loadLibrary, subscribeLibrary } from '../../state/library';
import { useActions } from './actions';
import { when } from './facts';
import { allowAgain, backupStatus, canPickFolder, chooseFolder, COPIES, noteBackup, runBackup, shouldRemind, startBackups, stopBackup, watchBackup } from './autoBackup';
import { storageProblem } from './storage';

/** In the settings: choosing the folder, and what has come of it. */
export function FolderBackup() {
  const { api } = useStudio();
  const status = useSyncExternalStore(watchBackup, backupStatus);
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<unknown>) => { setError(null); fn().catch((e: unknown) => setError(storageProblem(e))); };
  if (!canPickFolder()) return <p className="set-note">This browser cannot copy songs into a folder by itself. StageWrite reminds you in Projects when it is time for a backup.</p>;
  const choose = (label: string) => <button type="button" className="btn" disabled={status.state === 'working'} onClick={() => run(() => chooseFolder(api.flush))}>{label}</button>;
  return (
    <div className="set-plan" role="group" aria-label="Automatic backup">
      {status.state === 'off' ? (
        <>
          <p className="set-note">StageWrite can also copy every song you change into a folder on this device, with its sound, at most once an hour. The last {COPIES} copies of each song stay there. It does so while StageWrite is open.</p>
          <div className="set-actions">{choose('Choose a backup folder')}</div>
        </>
      ) : (
        <>
          <p role="status">{{
            on: status.last ? `Songs are copied to "${status.folder}". Last copy: ${when(status.last)}.` : `Songs are copied to "${status.folder}" when you change them.`,
            working: `Copying songs to "${status.folder}"`, ask: `Paused. The browser wants you to allow "${status.folder}" again.`, failed: `Copying to "${status.folder}" did not work.`,
          }[status.state]}</p>
          {status.state === 'failed' && <p className="set-note bad" role="alert">{status.error}</p>}
          <div className="set-actions">
            {status.state === 'ask' ? <button type="button" className="btn primary" onClick={() => run(allowAgain)}>Allow the folder</button>
              : <button type="button" className="btn" disabled={status.state === 'working'} onClick={() => run(async () => { await api.flush(); await runBackup(true); })}>Copy now</button>}
            {choose('Choose another folder')}
            <button type="button" className="btn" onClick={() => run(stopBackup)}>Stop copying</button>
          </div>
        </>
      )}
      {error && <p className="set-note bad" role="alert">{error}</p>}
    </div>
  );
}

/** Above the songs: a folder that has to be allowed again, or a backup that is due. Nothing at all most of the time. */
export function BackupStrip() {
  const { openDialog } = useStudio();
  const act = useActions();
  const inProjects = useUi((s) => s.mode === 'projects');
  const status = useSyncExternalStore(watchBackup, backupStatus);
  const songs = useSyncExternalStore(subscribeLibrary, loadLibrary);
  const [hidden, setHidden] = useState(false);
  useEffect(() => { startBackups(); }, []);
  if (hidden || !inProjects) return null;
  if (status.state === 'ask' || status.state === 'failed') {
    return (
      <div className="guard" role="status">
        <p>{status.state === 'ask' ? `Copies to "${status.folder}" are paused until you allow the folder again.` : `Copying to "${status.folder}" did not work. ${status.error}`}</p>
        {status.state === 'ask' ? <button type="button" className="btn" onClick={() => { void allowAgain(); }}>Allow the folder</button> : <button type="button" className="btn" onClick={() => openDialog('settings')}>Settings</button>}
        <button type="button" className="btn" onClick={() => setHidden(true)}>Not now</button>
      </div>
    );
  }
  if (!shouldRemind()) return null;
  return (
    <div className="guard" role="status">
      <p>Your songs are kept only in this browser. Save a backup now and then, so that they are safe if the browser is cleared or the device is lost.</p>
      <button type="button" className="btn" onClick={() => { void (songs.some((p) => assetsOf(p).size) ? act.backUpWithSound() : act.backUpAll()).then(() => setHidden(!shouldRemind())); }}>Back up now</button>
      <button type="button" className="btn" onClick={() => { noteBackup(); setHidden(true); }}>Remind me in two weeks</button>
    </div>
  );
}
