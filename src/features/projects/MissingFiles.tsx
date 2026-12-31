import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStudio } from '../../app/studio';
import { Dialog } from '../../components/ui';
import { onAssets, type AssetInfo } from '../../state/assets';
import { assetsOf } from '../../state/daw';
import type { Project } from '../../state/schema';
import { AUDIO_ACCEPT, importAudioFiles } from '../io/importAudioFiles';
import { PACKAGE_EXTENSION, readPackage, storeAssets } from '../io/package';
import { clipsTooLong, findMissing, missingEffects, NOTHING_MISSING, relinkAsset, relinkAssets, type Missing, type MissingFile } from './missing';

const names = (all: readonly { name: string }[]) => {
  const q = all.map((x) => `"${x.name}"`);
  return q.length > 3 ? `${q.slice(0, 3).join(', ')} and ${q.length - 3} more` : q.length > 1 ? `${q.slice(0, -1).join(', ')} and ${q[q.length - 1]}` : q[0];
};

/** What the open song needs that is not here. Looks again when the song uses other files, or files arrive. */
function useMissing(p: Project): Missing {
  const [found, setFound] = useState<{ song: string; missing: Missing }>({ song: '', missing: NOTHING_MISSING });
  const latest = useRef(p);
  useEffect(() => { latest.current = p; });
  const needs = useMemo(() => [...assetsOf(p), ...missingEffects(p).map((e) => e.type)].sort().join(' '), [p]);
  useEffect(() => {
    let live = true;
    const look = () => { const song = latest.current; void findMissing(song).then((missing) => { if (live) setFound({ song: song.id, missing }); }, () => { /* the storage problem has a message of its own */ }); };
    look();
    const stop = onAssets(look);
    return () => { live = false; stop(); };
  }, [needs, p.id]);
  return found.song === p.id ? found.missing : NOTHING_MISSING;
}

/** The strip above the work, and the dialog it opens. */
export function MissingFiles() {
  const { project: p } = useStudio();
  const missing = useMissing(p);
  const [open, setOpen] = useState(false);
  /** Put off for this song, until something else goes missing. */
  const [putOff, setPutOff] = useState('');
  const { files, effects } = missing, key = `${p.id} ${files.map((f) => f.id).join()} ${effects.map((e) => e.type).join()}`;
  const any = files.length > 0 || effects.length > 0;
  return (
    <>
      {any && putOff !== key && (
        <div className="guard" role="alert">
          <p>
            {files.length > 0 && `${files.length === 1 ? 'A sound file' : `${files.length} sound files`} of this song ${files.length === 1 ? 'is' : 'are'} not on this device, so ${files.length === 1 ? 'it is' : 'they are'} silent: ${names(files)}. `}
            {effects.length > 0 && `${effects.length === 1 ? 'An effect' : `${effects.length} effects`} of this song ${effects.length === 1 ? 'is' : 'are'} not available here: ${names(effects)}. The sound passes by without ${effects.length === 1 ? 'it' : 'them'}.`}
          </p>
          <button type="button" className="btn primary" onClick={() => setOpen(true)}>{files.length ? 'Find files' : 'Details'}</button>
          <button type="button" className="btn" onClick={() => setPutOff(key)}>Not now</button>
        </div>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={files.length || !effects.length ? 'Missing files' : 'Missing effects'}><MissingPanel missing={missing} onClose={() => setOpen(false)} /></Dialog>
    </>
  );
}

const plain = (name: string) => name.replace(/\.[^.]+$/, '').trim().toLowerCase();

function MissingPanel({ missing, onClose }: { missing: Missing; onClose: () => void }) {
  const { api, project: p, toast } = useStudio();
  const [busy, setBusy] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  /** Files that are not the same as the missing ones, offered in their place. */
  const [offers, setOffers] = useState<{ file: MissingFile; asset: AssetInfo }[]>([]);
  const input = useRef<HTMLInputElement>(null);
  /** The row whose button was pressed, or null for any file. */
  const wanted = useRef<MissingFile | null>(null);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);

  const choose = useCallback((file: MissingFile | null) => { wanted.current = file; if (input.current) { input.current.multiple = !file; input.current.accept = file ? AUDIO_ACCEPT : `${AUDIO_ACCEPT},${PACKAGE_EXTENSION}`; input.current.click(); } }, []);

  const take = async (chosen: File[]) => {
    if (!chosen.length) return;
    const control = new AbortController(), for_ = wanted.current, told: string[] = [];
    job.current = control;
    setNotes([]);
    try {
      const packages = chosen.filter((f) => f.name.toLowerCase().endsWith(PACKAGE_EXTENSION));
      for (const f of packages) {
        setBusy(`Reading ${f.name}`);
        try {
          const contents = await readPackage(f, { signal: control.signal });
          const ids = await storeAssets(f, contents, { signal: control.signal });
          if (ids.size) api.update((x) => relinkAssets(x, ids));
          if (contents.damaged.length) told.push(`Damaged in ${f.name}: ${contents.damaged.join(', ')}.`);
          if (!missing.files.some((m) => contents.assets.some((a) => a.about.id === m.id))) told.push(`${f.name} has none of the missing files.`);
        } catch (e) { if ((e as Error).name === 'AbortError') throw e; told.push(`${f.name}: ${(e as Error).message}`); }
      }
      const { assets, failed } = await importAudioFiles(chosen.filter((f) => !packages.includes(f)), (s) => { if (s.name) setBusy(`Reading ${s.name}`); }, control.signal);
      told.push(...failed.map((f) => `${f.name}: ${f.reason}`));
      // The same contents have the same id, so those are in their place already.
      const other = assets.filter((a) => !missing.files.some((m) => m.id === a.id));
      for (const asset of other) {
        const file = for_ ?? missing.files.find((m) => plain(m.name) === plain(asset.name));
        if (file) setOffers((o) => [...o.filter((x) => x.file.id !== file.id), { file, asset }]);
        else told.push(`"${asset.name}" is not one of the missing files. To use it anyway, choose it from the row of the file it should replace.`);
      }
    } catch (e) { if ((e as Error).name !== 'AbortError') told.push((e as Error).message); }
    setBusy('');
    setNotes(told);
  };
  const accept = (o: { file: MissingFile; asset: AssetInfo }) => {
    const next = api.update((x) => relinkAsset(x, o.file.id, o.asset.id));
    setOffers((all) => all.filter((x) => x !== o));
    toast(`"${o.asset.name}" now plays in place of "${o.file.name}"`, { label: 'Undo', run: () => { if (!api.undoIfLatest(next)) toast('The song has been changed since. Use Undo to step back.'); } });
  };
  const { files, effects } = missing;

  return (
    <>
      <div className="dialog-body missing">
        {files.length > 0 ? <p className="muted">The clips are where they were. Choose the original files, or the package the song came in. A file is recognised by its contents, so its name does not matter.</p>
          : !effects.length && <p role="status">Everything this song needs is on this device.</p>}
        {files.length > 0 && (
          <ul>
            {files.map((f) => {
              const offer = offers.find((o) => o.file.id === f.id), long = offer ? clipsTooLong(p, f.id, offer.asset.seconds) : 0;
              return (
                <li key={f.id}>
                  <div><b>{f.name}</b><span className="muted">{f.where.length ? `On ${f.where.join(', ')}` : ''}</span></div>
                  <button type="button" className="btn" disabled={!!busy} aria-label={`Choose a file for ${f.name}`} onClick={() => choose(f)}>Choose file</button>
                  {offer && (
                    <p className="missing-offer">
                      "{offer.asset.name}" is not the same file. {long > 0 && `It is shorter, so ${long === 1 ? 'one clip' : `${long} clips`} will end in silence. `}
                      <button type="button" className="btn" onClick={() => accept(offer)}>Use it instead</button>
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {effects.length > 0 && (
          <>
            <h3>Effects</h3>
            <ul>{effects.map((e) => <li key={e.type}><div><b>{e.name}</b><span className="muted">On {e.where.join(', ')}</span></div></li>)}</ul>
            <p className="muted">Their settings stay in the song. Bypass or remove them in the mixer to export audio here.</p>
          </>
        )}
        {notes.length > 0 && <div role="alert" className="field-error">{notes.map((n) => <p key={n}>{n}</p>)}</div>}
        <input ref={input} type="file" hidden aria-label="Files to look through" onChange={(e) => { void take([...(e.target.files ?? [])]); e.target.value = ''; }} />
      </div>
      <footer className="dialog-foot">
        {busy ? <><span className="missing-busy" role="status">{busy}</span><button type="button" className="btn" onClick={() => job.current?.abort()}>Cancel</button></>
          : <><button type="button" className={files.length ? 'btn' : 'btn primary'} onClick={onClose}>{files.length ? 'Close' : 'Done'}</button>{files.length > 0 && <button type="button" className="btn primary" onClick={() => choose(null)}>Choose files or a package</button>}</>}
      </footer>
    </>
  );
}
