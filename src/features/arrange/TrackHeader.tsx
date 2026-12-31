import { useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { setUi, useStudio } from '../../app/studio';
import { arm, disarm, useRecording } from '../../app/recording';
import { MenuButton, MenuPopup } from '../../components/Menu';
import { IconMore } from '../../components/Icons';
import { LIMITS } from '../../state/project';
import type { Channel } from '../band/channels';
import { Fader } from '../band/Fader';
import { InlineName } from '../band/InlineName';
import { hasChannelMeters, useMeter } from '../band/meters';
import type { useChannelActions } from '../band/useChannelActions';

interface Props {
  channel: Channel;
  selected: boolean;
  compact: boolean;
  renaming: boolean;
  dragging: boolean;
  onRename: (id: string | null) => void;
  actions: ReturnType<typeof useChannelActions>;
  onDragStart: (e: PointerEvent, id: string) => void;
}

function HeaderMeter({ id }: { id: string }) {
  return <i className="arr-head-meter" ref={useMeter(id)} aria-hidden />;
}

export const BAND_LEVELS: Record<string, number> = { chords: 0.8, bass: 0.75, drums: 0.7, click: 0.5 };

export function TrackHeader({ channel: c, selected, compact, renaming, dragging, onRename, actions: a, onDragStart }: Props) {
  const { openDialog } = useStudio();
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const armed = useRecording((s) => s.armed === c.id), busy = useRecording((s) => s.status === 'recording' || s.status === 'saving');
  const select = () => setUi({ trackId: c.id });
  const startRename = () => { if (!c.band) onRename(c.id); };
  const openMenu = (e: MouseEvent) => {
    e.preventDefault();
    select();
    // A context menu from the keyboard has no pointer position.
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : new DOMRect(r.left + 12, r.bottom - 12, 0, 0));
  };
  const items = () => a.menuItems(c.id, startRename, compact);

  return (
    <div className={`arr-head ${selected ? 'selected' : ''} ${dragging ? 'dragging' : ''} ${c.mute ? 'muted' : ''}`} style={{ '--c': c.colour } as CSSProperties} role="group" aria-label={c.name} data-channel={c.id}
      onContextMenu={openMenu} onPointerDown={(e) => { if (!c.band && !(e.target as Element).closest('button:not(.arr-head-name), input, .fader')) onDragStart(e, c.id); }}>
      <i className="arr-head-colour" />
      {renaming
        ? <InlineName value={c.name} max={LIMITS.trackName} label="Track name" onDone={(name) => { if (name) a.rename(c.id, name); onRename(null); }} />
        : (
          <button type="button" className="arr-head-name" aria-pressed={selected} aria-haspopup={compact ? 'menu' : undefined} title={compact ? c.name : c.band ? `${c.name}: follows the chords` : `${c.name}. Double-click to rename, drag to reorder`}
            onClick={(e) => { select(); if (compact) setMenu(e.currentTarget.getBoundingClientRect()); }} onDoubleClick={compact ? undefined : startRename}>
            <span>{c.name}</span>{compact && <small>{c.sound}</small>}
          </button>
        )}
      <span className="arr-ms">
        <button type="button" className="ms mute" aria-pressed={c.mute} aria-label={`Mute ${c.name}`} title="Mute" onClick={() => a.toggle(c.id, 'mute')}>M</button>
        <button type="button" className="ms solo" aria-pressed={c.solo} aria-label={`Solo ${c.name}`} title="Solo" onClick={() => a.toggle(c.id, 'solo')}>S</button>
        {c.kind === 'audio' && <button type="button" className="ms arm" aria-pressed={armed} disabled={busy} aria-label={`Arm ${c.name} for recording`} title="Arm for recording" onClick={() => { if (armed) disarm(); else void arm(c.id); }}>R</button>}
      </span>
      {!compact && (
        <>
          {c.kind === 'audio' ? <button type="button" className="arr-head-sound" title="Recording input" onClick={() => openDialog('recording')}><span>{c.sound}</span></button> : <MenuButton className="arr-head-sound" label={`${c.name} sound: ${c.sound}`} title={c.sound} items={a.soundItems(c.id)}><span>{c.sound}</span></MenuButton>}
          <Fader value={c.volume} reset={BAND_LEVELS[c.id] ?? 0.8} label={`${c.name} volume`} onPreview={(v) => a.previewVolume(c.id, v)} onCommit={(v, key) => a.setVolume(c.id, v, key)} />
          <MenuButton className="arr-head-more" label={`${c.name} menu`} title="More" items={items()}><IconMore size={16} /></MenuButton>
        </>
      )}
      {hasChannelMeters() && <HeaderMeter id={c.id} />}
      {menu && <MenuPopup items={items()} anchor={menu} label={`${c.name} menu`} onClose={() => setMenu(null)} />}
    </div>
  );
}
