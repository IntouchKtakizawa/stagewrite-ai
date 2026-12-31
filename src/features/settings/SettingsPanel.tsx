import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Prefs } from '../../app/Dialogs';
import { setUi, useStudio, useUi } from '../../app/studio';
import { ALL_SAMPLE_PATHS, SAMPLE_BASE } from '../../audio/engine';
import { Seg, Switch } from '../../components/ui';
import { IconX } from '../../components/Icons';
import type { GridValue } from '../../music/timing';
import { askToPersist, isPersisted, storageIsPersistent, subscribeLibrary, unreadableCount, unreadableDump } from '../../state/library';
import { MASTER_DEFAULT, setMaster, useMaster } from '../band/master';
import { FILE_KINDS, saveFile } from '../io/saveFile';
import { songCount, useActions } from '../projects/actions';
import { planRestore, runRestore, type RestorePlan } from '../projects/backup';
import { setMotion, useMotion } from './motion';
import './settings.css';

// Must match the cache name used for samples in public/sw.js.
export const SAMPLE_CACHE = 'stagewrite-samples-v1';

const GRID_VALUES: { value: GridValue; label: string }[] = [
  { value: '1/1', label: '1/1' }, { value: '1/2', label: '1/2' }, { value: '1/4', label: '1/4' }, { value: '1/4T', label: '1/4 triplet' }, { value: '1/8', label: '1/8' },
  { value: '1/8T', label: '1/8 triplet' }, { value: '1/16', label: '1/16' }, { value: '1/16T', label: '1/16 triplet' }, { value: '1/32', label: '1/32' },
];
const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000)).toLocaleString('en-GB')} KB` : bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);

const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="set-row"><span aria-hidden>{label}</span>{children}</div>;

export function SettingsPanel({ prefs, onClose }: { prefs: Prefs; onClose: () => void }) {
  const { theme, setTheme, spelling, setSpelling } = prefs;
  const motion = useMotion();
  const master = useMaster();
  const grid = useUi((s) => s.grid);
  const snap = useUi((s) => s.snap);

  return (
    <>
      <div className="sheet-head">
        <h2>Settings</h2>
        <button type="button" className="icon-btn" aria-label="Close settings" onClick={onClose}><IconX /></button>
      </div>
      <section className="set-group">
        <h3>Appearance</h3>
        <Row label="Theme"><Seg value={theme} onChange={setTheme} label="Theme" options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></Row>
        <Row label="Motion"><Seg value={motion} onChange={setMotion} label="Motion" options={[{ value: 'system', label: 'System' }, { value: 'reduced', label: 'Reduced' }]} /></Row>
      </section>
      <section className="set-group">
        <h3>Playback</h3>
        <Row label="Monitor level">
          <span className="set-volume"><input type="range" min={0} max={100} value={Math.round(master * 100)} aria-label="Monitor level, this device only" onChange={(e) => setMaster(Number(e.target.value) / 100)} onDoubleClick={() => setMaster(MASTER_DEFAULT)} /><span className="mono">{Math.round(master * 100)}%</span></span>
        </Row>
        <OfflineSounds />
      </section>
      <section className="set-group">
        <h3>Editing</h3>
        <Row label="Note names"><Seg value={spelling} onChange={setSpelling} label="Note names" options={[{ value: 'auto', label: 'By key' }, { value: 'sharps', label: 'Sharps ♯' }, { value: 'flats', label: 'Flats ♭' }]} /></Row>
        <Row label="Note grid"><select className="select" aria-label="Note grid" value={grid} onChange={(e) => setUi({ grid: e.target.value as GridValue })}>{GRID_VALUES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}</select></Row>
        <Switch checked={snap} onChange={(v) => setUi({ snap: v })} label="Snap notes to the grid" />
      </section>
      <Storage />
      <section className="set-group">
        <h3>About</h3>
        <p className="set-note">StageWrite Studio <span className="mono">{__APP_VERSION__}</span>. Chord ideas come from built-in rules of music theory. Microphone sound is never recorded or sent.</p>
        <details className="set-licences">
          <summary>Sounds, fonts and libraries</summary>
          <ul>
            <li>Piano, bass and guitars: <Out to="https://github.com/gleitz/midi-js-soundfonts">FluidR3 GM</Out>, <Out to="https://creativecommons.org/licenses/by/3.0/us/">CC BY 3.0 US</Out></li>
            <li>Ukulele: <Out to="https://github.com/freepats/ukulele1">FreePats ukulele1</Out> by Mateusz Dąbrowski, <Out to="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</Out></li>
            <li>Drums: <Out to="https://github.com/teropa/drumkit#license">teropa/drumkit</Out>, with kick, snare and closed hi-hat by DWSD. CC BY and CC0</li>
            <li>Fonts: Fraunces, Instrument Sans, DM Mono and Bravura, SIL Open Font License 1.1</li>
            <li>React and VexFlow, MIT licence</li>
            <li><Out to={`${import.meta.env.BASE_URL}licences.txt`}>Full licence texts</Out></li>
          </ul>
        </details>
      </section>
    </>
  );
}

const Out = ({ to, children }: { to: string; children: ReactNode }) => <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>;

function Storage() {
  const { project, toast } = useStudio();
  const act = useActions();
  const unreadable = useSyncExternalStore(subscribeLibrary, unreadableCount);
  const works = useSyncExternalStore(subscribeLibrary, storageIsPersistent);
  const [used, setUsed] = useState<{ usage: number; quota: number } | null>(null);
  const [kept, setKept] = useState<boolean | null>(null);
  const [refused, setRefused] = useState(false);
  const [plan, setPlan] = useState<{ file: string; plan: RestorePlan } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const measure = () => navigator.storage?.estimate?.().then((e) => setUsed(e.usage === undefined || e.quota === undefined ? null : { usage: e.usage, quota: e.quota }), () => setUsed(null));
  useEffect(() => { void measure(); void isPersisted().then(setKept); }, []);

  const read = async (f: File | undefined) => {
    if (!f) return;
    setPlan(null); setError(null); setMessage(null);
    try { setPlan({ file: f.name, plan: await planRestore(await f.text(), project) }); } catch (e) { setError((e as Error).message); }
  };
  const restore = async () => {
    if (!plan) return;
    setBusy(true);
    const ok = await runRestore(plan.plan);
    setBusy(false);
    setPlan(null);
    if (ok) setMessage('Restored. The songs are in Projects.'); else setError('Not everything could be saved. This browser\'s storage is full or blocked.');
    void measure();
  };
  const count = plan ? plan.plan.missing.length + plan.plan.different.length + plan.plan.templates.length + plan.plan.folders.length : 0;

  return (
    <section className="set-group">
      <h3>Storage and backup</h3>
      <p className="set-note">Your songs are stored in this browser, on this device. There is no account, and nothing is sent anywhere. To move them to another device, save a backup here and restore it there.</p>
      <Row label="Space used"><output>{used ? <><span className="mono">{size(used.usage)}</span> of about <span className="mono">{size(used.quota)}</span>, sounds included</> : 'This browser does not say'}</output></Row>
      <Row label="Protection"><output>{!works ? 'Songs cannot be stored in this window' : kept ? 'On. The browser keeps your songs until you delete them' : kept === false ? 'Off. The browser may clear songs if the device runs low on space' : 'This browser does not say'}</output></Row>
      {works && kept === false && (
        <div className="set-actions"><button type="button" className="btn" onClick={() => { void askToPersist().then((r) => { setKept(r); setRefused(r !== true); }); }}>Ask the browser to keep my songs</button></div>
      )}
      {refused && !kept && <p className="set-note" role="status">The browser said no for now. Browsers often agree once a site is installed or used regularly. Until then, keep a backup.</p>}
      <div className="set-actions">
        <button type="button" className="btn" onClick={() => { void act.backUpAll(); }}>Back up all songs</button>
        <button type="button" className="btn" onClick={() => input.current?.click()}>Restore from a backup</button>
        <input ref={input} type="file" accept=".json,application/json" hidden aria-label="Backup file" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <p className="set-note">A backup holds every song, folder and template. Earlier versions of songs and deleted songs are not in it.</p>
      {error && <p className="set-note bad" role="alert">{error}</p>}
      {message && <p className="set-note" role="status">{message}</p>}
      {plan && (
        <div className="set-plan" role="group" aria-label="Restore">
          <p>{count ? `From ${plan.file}:` : `Everything in ${plan.file} is already here.`}</p>
          <ul>
            {plan.plan.missing.length > 0 && <li>{songCount(plan.plan.missing.length)} to add</li>}
            {plan.plan.different.length > 0 && <li>{songCount(plan.plan.different.length)} differ from yours. The backup's version is added beside yours.</li>}
            {count > 0 && plan.plan.same > 0 && <li>{songCount(plan.plan.same)} already here, left alone</li>}
            {plan.plan.templates.length > 0 && <li>{plan.plan.templates.length} template{plan.plan.templates.length === 1 ? '' : 's'} to add</li>}
            {plan.plan.folders.length > 0 && <li>{plan.plan.folders.length} folder{plan.plan.folders.length === 1 ? '' : 's'} to add</li>}
            {plan.plan.warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
          <div className="set-actions">{count > 0 && <button type="button" className="btn primary" disabled={busy} onClick={() => { void restore(); }}>Restore</button>}<button type="button" className="btn" disabled={busy} onClick={() => setPlan(null)}>{count ? 'Cancel' : 'OK'}</button></div>
        </div>
      )}
      {unreadable > 0 && (
        <>
          <p className="set-note">{songCount(unreadable)} could not be read. {unreadable === 1 ? 'It is' : 'They are'} still stored, untouched.</p>
          <div className="set-actions"><button type="button" className="btn" onClick={() => { void unreadableDump().then((d) => saveFile(JSON.stringify(d, null, 1), 'stagewrite-unreadable.json', FILE_KINDS.json)).then((o) => { if (o !== 'cancelled') toast('Unreadable songs exported'); }); }}>Export unreadable songs</button></div>
        </>
      )}
    </section>
  );
}

function OfflineSounds() {
  const [offline, setOffline] = useState<{ state: 'idle' | 'busy' | 'done' | 'error'; done: number }>({ state: 'idle', done: 0 });
  const total = ALL_SAMPLE_PATHS.length;
  // Say so when every sound is already here.
  useEffect(() => {
    if (!('caches' in window)) return;
    let live = true;
    void caches.open(SAMPLE_CACHE).then((c) => c.keys()).then((keys) => {
      const have = new Set(keys.map((r) => r.url));
      if (live && ALL_SAMPLE_PATHS.every((path) => have.has(new URL(SAMPLE_BASE + path, location.href).href))) setOffline((o) => (o.state === 'idle' ? { state: 'done', done: total } : o));
    }).catch(() => { /* the button still works out what is missing */ });
    return () => { live = false; };
  }, [total]);

  const cacheSounds = async () => {
    if (!('caches' in window)) { setOffline({ state: 'error', done: 0 }); return; }
    setOffline({ state: 'busy', done: 0 });
    try {
      const cache = await caches.open(SAMPLE_CACHE);
      let done = 0;
      let failed = 0;
      // A few at a time keeps phones responsive.
      const queue = [...ALL_SAMPLE_PATHS];
      const worker = async () => {
        for (let path = queue.shift(); path; path = queue.shift()) {
          const url = new URL(SAMPLE_BASE + path, location.href).href;
          try {
            if (!(await cache.match(url))) {
              const res = await fetch(url);
              if (!res.ok) throw new Error(String(res.status));
              await cache.put(url, res);
            }
          } catch { failed++; }
          setOffline({ state: 'busy', done: ++done });
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      setOffline({ state: failed ? 'error' : 'done', done });
    } catch {
      setOffline({ state: 'error', done: 0 });
    }
  };

  return (
    <>
      <Row label="Offline sounds">
        {offline.state === 'done' ? <output>All {total} sound files are on this device</output>
          : <button type="button" className="btn" onClick={() => { void cacheSounds(); }} disabled={offline.state === 'busy'}>{offline.state === 'busy' ? `Saving ${offline.done} of ${total}` : 'Save all sounds'}</button>}
      </Row>
      {offline.state !== 'done' && <p className="set-note">Instruments load the first time you play them. Save them all to play without a connection.</p>}
      {offline.state === 'error' && <p role="alert" className="set-note bad">Some sounds could not be saved. Check your connection and try again.</p>}
    </>
  );
}
