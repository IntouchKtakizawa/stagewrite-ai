import { useState } from 'react';
import { ALL_SAMPLE_PATHS, SAMPLE_BASE } from '../audio/engine';
import { Seg } from './ui';
import { IconDownload, IconX } from './Icons';

export type ThemePref = 'system' | 'dark' | 'light';
export type Spelling = 'auto' | 'sharps' | 'flats';

// Must match the cache name used for samples in public/sw.js.
export const SAMPLE_CACHE = 'stagewrite-samples-v1';

interface Props {
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  spelling: Spelling;
  onSpelling: (s: Spelling) => void;
  onClose: () => void;
}

export function SettingsPanel({ theme, onTheme, spelling, onSpelling, onClose }: Props) {
  const [offline, setOffline] = useState<{ state: 'idle' | 'busy' | 'done' | 'error'; done: number }>({ state: 'idle', done: 0 });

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
      <div className="sheet-head">
        <h2 style={{ fontSize: 30 }}>Settings</h2>
        <button className="icon-btn" aria-label="Close settings" onClick={onClose}><IconX /></button>
      </div>
      <section>
        <h3 id="set-theme">Theme</h3>
        <Seg value={theme} onChange={onTheme} label="Theme" options={[{ value: 'system', label: 'Auto' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
      </section>
      <section>
        <h3>Note names</h3>
        <Seg value={spelling} onChange={onSpelling} label="Note spelling" options={[{ value: 'auto', label: 'By key' }, { value: 'sharps', label: 'Sharps ♯' }, { value: 'flats', label: 'Flats ♭' }]} />
      </section>
      <section>
        <h3>Offline sounds</h3>
        <p className="muted" style={{ fontSize: 13.5, marginBottom: 10 }}>
          Instruments download the first time you play them. Save all {ALL_SAMPLE_PATHS.length} sound files now so every instrument works without a connection.
        </p>
        <button className="btn sm" onClick={cacheSounds} disabled={offline.state === 'busy'}>
          <IconDownload size={16} /> {offline.state === 'busy' ? `Saving ${offline.done} of ${ALL_SAMPLE_PATHS.length}…` : offline.state === 'done' ? 'All sounds saved' : 'Save all sounds for offline'}
        </button>
        {offline.state === 'error' && <p role="alert" style={{ color: 'var(--bad)', fontSize: 13.5, marginTop: 8 }}>Some sounds could not be saved. Check your connection and try again.</p>}
        {offline.state === 'done' && <p role="status" className="muted" style={{ fontSize: 13.5, marginTop: 8 }}>Every instrument now works offline.</p>}
      </section>
      <section>
        <h3>About</h3>
        <p className="muted" style={{ fontSize: 13.5 }}>
          StageWrite {__APP_VERSION__}. Chord ideas come from built-in music-theory rules. There are no accounts or servers: your songs,
          settings and microphone audio stay on this device, and fonts and sounds are served from this site only.
        </p>
        <p className="muted" style={{ fontSize: 13.5, marginTop: 8 }}>
          Sampled instruments: FluidR3 GM (CC BY 3.0), FreePats ukulele (CC0), teropa/drumkit (CC BY / CC0).
        </p>
      </section>
    </>
  );
}
