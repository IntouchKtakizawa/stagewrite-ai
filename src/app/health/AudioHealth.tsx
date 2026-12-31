import { lazy, Suspense, useEffect } from 'react';
import { Sheet } from '../../components/ui';
import { useCommands } from '../commands';
import { useTransport } from '../transport';
import { closeHealth, openHealth, useHealth, watchPlayback } from './store';
import './health.css';

const HealthPanel = lazy(() => import('./HealthPanel'));

/** Watches playback and says so when it skips. Nothing is shown while all is well. */
export function AudioHealth({ small = false }: { small?: boolean }) {
  const playing = useTransport((s) => s.status === 'playing'), drops = useHealth((s) => s.drops), open = useHealth((s) => s.open);
  useEffect(() => (playing ? watchPlayback() : undefined), [playing]);
  useCommands([{ id: 'play.health', label: 'Audio health…', menu: 'Playback', group: 'health', run: openHealth }]);
  return (
    <>
      <span role="status" className="health-slot">
        {drops.trouble && <button type="button" className="btn health-chip" aria-label="Playback is skipping. See what helps" title="Playback is skipping. See what helps" onClick={openHealth}>{small ? '!' : 'Skipping'}</button>}
      </span>
      <Sheet open={open} onClose={closeHealth} label="Audio health" className="sheet health">
        {open && <Suspense fallback={null}><HealthPanel /></Suspense>}
      </Sheet>
    </>
  );
}
