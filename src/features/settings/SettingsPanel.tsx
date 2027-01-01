import { useEffect, useState, type ReactNode } from 'react';
import type { Prefs } from '../../app/Dialogs';
import { setUi, useStudio, useUi } from '../../app/studio';
import { useRecording } from '../../app/recording';
import { changeQuality } from '../../app/health/fix';
import { OutputDevice } from '../../app/health/OutputDevice';
import { openHealth } from '../../app/health/store';
import { ALL_SAMPLE_PATHS, engine, SAMPLE_BASE } from '../../audio/engine';
import { LIBRARY } from '../../audio/library/catalogue';
import { LICENCE_NAMES, mustCredit } from '../../audio/library/facts';
import { SAMPLE_CACHE } from '../../audio/library/packs';
import { setQuality, useQuality, type Sounds } from '../../audio/quality';
import { Seg, Switch } from '../../components/ui';
import { IconX } from '../../components/Icons';
import type { GridValue } from '../../music/timing';
import { MASTER_DEFAULT, setMaster, useMaster } from '../band/master';
import { setMotion, useMotion } from './motion';
import { Row } from './Row';
import { PackManager } from '../instruments/Packs';
import { Storage } from './Storage';
import './settings.css';

const SOUNDS: { value: Sounds; label: string; about: string }[] = [
  { value: 'light', label: 'Lightweight', about: 'Plays from the fewest recordings of each instrument, for older phones and computers.' },
  { value: 'balanced', label: 'Balanced', about: 'Plays from more recordings where an instrument has them, with moderate use of memory.' },
  { value: 'high', label: 'High', about: 'Plays from every recording an instrument has.' },
  { value: 'studio', label: 'Studio', about: 'Plays from every recording and keeps twice as many in memory as High, so less is loaded again.' },
];

const GRID_VALUES: { value: GridValue; label: string }[] = [
  { value: '1/1', label: '1/1' }, { value: '1/2', label: '1/2' }, { value: '1/4', label: '1/4' }, { value: '1/4T', label: '1/4 triplet' }, { value: '1/8', label: '1/8' },
  { value: '1/8T', label: '1/8 triplet' }, { value: '1/16', label: '1/16' }, { value: '1/16T', label: '1/16 triplet' }, { value: '1/32', label: '1/32' },
];

export function SettingsPanel({ prefs, onClose }: { prefs: Prefs; onClose: () => void }) {
  const { theme, setTheme, spelling, setSpelling } = prefs;
  const motion = useMotion(), { openDialog } = useStudio();
  const master = useMaster();
  const grid = useUi((s) => s.grid);
  const snap = useUi((s) => s.snap);
  const quality = useQuality(), busy = useRecording((r) => r.status === 'recording' || r.status === 'saving');

  // The output stays as it is, so playback goes on while the other recordings arrive.
  const changeSounds = (sounds: Sounds) => { setQuality({ sounds }); if (engine.playing) void engine.fetchAgain(); };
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
        <Row label="Output"><OutputDevice /></Row>
        <Row label="Input"><button type="button" className="btn" onClick={() => openDialog('recording')}>Recording input…</button></Row>
        <Row label="Detail while playing"><Seg value={quality.detail} onChange={(detail) => changeQuality({ detail })} label="Detail while playing" options={[{ value: 'full', label: 'Full' }, { value: 'light', label: 'Light' }]} /></Row>
        <Row label="Sound buffer"><Seg value={quality.buffer} onChange={(buffer) => changeQuality({ buffer })} label="Sound buffer" options={[{ value: 'interactive', label: 'Short' }, { value: 'balanced', label: 'Medium' }, { value: 'playback', label: 'Long' }]} /></Row>
        <OutputDelay />
        <p className="set-note">{busy ? 'These can be changed once the recording has ended.' : 'If playback crackles, choose Light or a longer buffer. Light plays distortion with less precision and fewer notes at once. A long buffer makes keys and monitoring answer later. Exports are always made in full.'}</p>
        <Row label="Audio health"><button type="button" className="btn" onClick={() => { onClose(); setUi({ mode: 'studio' }); openHealth(); }}>Dropouts, delay and memory</button></Row>
        <OfflineSounds />
      </section>
      <section className="set-group">
        <h3>Recorded instruments</h3>
        <Row label="Quality"><Seg value={quality.sounds} onChange={changeSounds} label="Quality of recorded instruments" options={SOUNDS.map(({ value, label }) => ({ value, label }))} /></Row>
        <p className="set-note" role="status">{SOUNDS.find((s) => s.value === quality.sounds)!.about} Exports always use everything.</p>
        <PackManager />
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
        <p className="set-note">StageWrite Studio <span className="mono">{__APP_VERSION__}</span>. Chord ideas come from built-in rules of music theory. Recordings stay on this device, and sound from the microphone is never sent anywhere.</p>
        <details className="set-licences">
          <summary>Sounds, fonts and libraries</summary>
          <ul>
            <li>Piano, bass and guitars: <Out to="https://github.com/gleitz/midi-js-soundfonts">FluidR3 GM</Out>, <Out to="https://creativecommons.org/licenses/by/3.0/us/">CC BY 3.0 US</Out></li>
            <li>Recorded electric piano: samples are from <Out to="https://github.com/sfzinstruments/jlearman.jRhodes3d">jRhodes3d - https://github.com/sfzinstruments/jlearman.jRhodes3d</Out> by Jeffrey Learman, <Out to="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Out>, shortened, tuned and levelled for this app. Your songs need no credit for it</li>
            <li>Recorded clean guitar: <Out to="https://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html">FreePats</Out>, CC0 1.0</li>
            <li>Recorded drums: <Out to="https://github.com/sfzinstruments/virtuosity_drums">Virtuosity Drums</Out>. Claps and shaker: <Out to="https://github.com/sgossner/VCSL">VCSL</Out>. Both CC0 1.0</li>
            {LIBRARY.map((i) => <li key={i.id}>{i.name}: <Out to={i.source.url}>{i.source.title}</Out> by {i.source.author}. {mustCredit(i) ? <Out to={`https://creativecommons.org/licenses/by/${i.source.licence.slice(6)}/`}>{LICENCE_NAMES[i.source.licence]}</Out> : LICENCE_NAMES[i.source.licence]}. {i.source.changes}{i.source.credit && mustCredit(i) ? ` ${i.source.credit}` : ''}</li>)}
            <li>Ukulele: <Out to="https://github.com/freepats/ukulele1">FreePats ukulele1</Out> by Mateusz Dąbrowski, <Out to="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</Out></li>
            <li>Drums: <Out to="https://github.com/teropa/drumkit#license">teropa/drumkit</Out>, with kick, snare and closed hi-hat by DWSD, <Out to="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</Out>. The others CC0</li>
            <li>Fonts: Fraunces, Instrument Sans, DM Mono and Bravura, SIL Open Font License 1.1</li>
            <li>React and VexFlow, MIT licence</li>
            <li><Out to={`${import.meta.env.BASE_URL}licences.txt`}>Full licence texts</Out></li>
          </ul>
        </details>
      </section>
    </>
  );
}

/** What the browser made of the buffer that was asked for. Some take no notice of it, which shows here. */
function OutputDelay() {
  const read = () => { const { ctx } = engine; return ctx && ctx.state === 'running' ? Math.round(((ctx.baseLatency || 0) + (ctx.outputLatency || 0)) * 1000) : null; };
  const [ms, setMs] = useState(read);
  useEffect(() => { const t = setInterval(() => setMs(read()), 500); return () => clearInterval(t); }, []);
  return ms === null ? null : <Row label="Output delay"><output data-output-delay>{ms < 1 ? 'under 1 ms' : `${ms} ms`}</output></Row>;
}

const Out = ({ to, children }: { to: string; children: ReactNode }) => <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>;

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
      <Row label="Basic sounds">
        {offline.state === 'done' ? <output>All {total} files are on this device</output>
          : <button type="button" className="btn" onClick={() => { void cacheSounds(); }} disabled={offline.state === 'busy'}>{offline.state === 'busy' ? `Saving ${offline.done} of ${total}` : 'Save for offline'}</button>}
      </Row>
      {offline.state !== 'done' && <p className="set-note">The sounds from before version 6 load the first time you play them. Save them to play without a connection. Recorded instruments are saved one by one below.</p>}
      {offline.state === 'error' && <p role="alert" className="set-note bad">Some sounds could not be saved. Check your connection and try again.</p>}
    </>
  );
}
