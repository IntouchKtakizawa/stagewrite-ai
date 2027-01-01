import type { KeyboardEvent } from 'react';
import { IconX } from '../../components/Icons';
import { setUi, useUi, type BrowserTab } from '../../app/studio';
import { EffectsTab } from './EffectsTab';
import { InstrumentsTab } from './InstrumentsTab';
import { SoundsTab } from './SoundsTab';
import './browser.css';

const TABS: { id: BrowserTab; label: string }[] = [{ id: 'sounds', label: 'Sounds' }, { id: 'instruments', label: 'Instruments' }, { id: 'effects', label: 'Effects' }];

/** Everything that can be put into a song, at the left of the workspace. `bare` leaves out the button that closes it, for a panel that has one. */
export function Browser({ bare = false }: { bare?: boolean }) {
  const tab = useUi((s) => s.browser) ?? 'sounds';
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = TABS.findIndex((t) => t.id === tab), to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = TABS[(to + TABS.length) % TABS.length].id;
    setUi({ browser: next });
    document.getElementById(`browser-${next}`)?.focus();
  };
  return (
    <div className="browser">
      <div className="browser-tabs">
        <div role="tablist" aria-label="Browser" data-owns-arrows onKeyDown={onKey}>{TABS.map((t) => <button key={t.id} type="button" role="tab" id={`browser-${t.id}`} aria-selected={tab === t.id} aria-controls="browser-panel" tabIndex={tab === t.id ? 0 : -1} onClick={() => setUi({ browser: t.id })}>{t.label}</button>)}</div>
        {!bare && <button type="button" className="icon-btn" aria-label="Close the browser" title="Close" onClick={() => setUi({ browser: null })}><IconX size={15} /></button>}
      </div>
      <div className="browser-body" role="tabpanel" id="browser-panel" aria-labelledby={`browser-${tab}`}>
        {tab === 'sounds' ? <SoundsTab /> : tab === 'instruments' ? <InstrumentsTab /> : <EffectsTab />}
      </div>
    </div>
  );
}
