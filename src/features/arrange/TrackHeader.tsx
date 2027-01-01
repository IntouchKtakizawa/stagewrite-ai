import { useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { useShows, useStudio } from '../../app/studio';
import { arm, disarm, isArmed, useRecording } from '../../app/recording';
import { MenuButton, MenuPopup } from '../../components/Menu';
import { IconMore } from '../../components/Icons';
import { LIMITS } from '../../state/project';
import type { Channel } from '../band/channels';
import { Fader } from '../band/Fader';
import { InlineName } from '../band/InlineName';
import { TrackIcon } from '../band/icons';
import { hasChannelMeters, useMeter } from '../band/meters';
import { InputEdge } from '../record/InputMeter';
import { howOf, useHold, type Chosen } from '../band/selection';
import type { useChannelActions } from '../band/useChannelActions';
import { laneOf, stripOf } from '../../state/mixer';
import { openInsert } from '../mixer/inserts';
import { showLine, useAutomation } from '../mixer/useAutomation';

interface Props {
  channel: Channel;
  selected: boolean;
  compact: boolean;
  renaming: boolean;
  dragging: boolean;
  onRename: (id: string | null) => void;
  actions: ReturnType<typeof useChannelActions>;
  chosen: Chosen;
  /** The colour of the folder it is in. */
  folder?: string;
  onDragStart: (e: PointerEvent, id: string) => void;
}

function HeaderMeter({ id }: { id: string }) {
  return <canvas className="arr-head-meter" ref={useMeter(id)} aria-hidden />;
}

/** The same fader as in the mixer: a line that moves it is seen here, and a hand can take it over. */
function HeaderFader({ channel: c, actions: a }: { channel: Channel; actions: ReturnType<typeof useChannelActions> }) {
  const line = useAutomation(c.id, 'volume');
  return <Fader value={line.value ?? c.volume} reset={BAND_LEVELS[c.id] ?? 0.8} label={`${c.name} volume`} held={line.held} onPreview={(v) => { if (!line.move(v)) a.previewVolume(c.id, v); }} onCommit={(v, key) => { if (!line.tap(v)) a.setVolume(c.id, v, key); }} onLetGo={line.letGo} />;
}

/** What is done to the sound of a track with controls that the level hides. It is heard, so it is named, and leads there. The menu of the track says the same. */
function HiddenBadge({ channel: c }: { channel: Channel }) {
  const { project: p } = useStudio(), inserts = stripOf(p, c.id).inserts, line = laneOf(p, c.id, 'volume');
  if (inserts.length) { const text = `${inserts.length} effect${inserts.length === 1 ? '' : 's'}`; return <button type="button" className="arr-head-badge" aria-label={`${c.name} has ${text}. Show them`} title="Heard, but shown only in Studio. Click to open" onClick={() => openInsert(c.id, inserts[0].id)}>{text}</button>; }
  return line?.on ? <button type="button" className="arr-head-badge" aria-label={`The volume of ${c.name} is automated. Show the line`} title="A line moves this fader. Click to see it" onClick={() => showLine(p.id, c.id, 'volume')}>Automated</button> : null;
}

export const BAND_LEVELS: Record<string, number> = { chords: 0.8, bass: 0.75, drums: 0.7, click: 0.5 };

export function TrackHeader({ channel: c, selected, compact, renaming, dragging, onRename, actions: a, chosen, folder, onDragStart }: Props) {
  const { openDialog } = useStudio(), studio = useShows('studio');
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const armed = useRecording((s) => isArmed(s, c.id)), busy = useRecording((s) => s.status === 'recording' || s.status === 'saving');
  const picked = chosen.has(c.id), several = compact && chosen.ids.length > 0;
  const select = () => { if (!picked) chosen.choose(c.id, 'only'); };
  const hold = useHold(() => chosen.choose(c.id, picked ? 'only' : 'toggle'));
  const startRename = () => onRename(c.id);
  const openMenu = (e: MouseEvent) => {
    e.preventDefault();
    if (hold.byTouch(e)) return;
    select();
    // A context menu from the keyboard has no pointer position.
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : new DOMRect(r.left + 12, r.bottom - 12, 0, 0));
  };
  const items = () => a.menuItems(c.id, startRename, compact);

  return (
    <div className={`arr-head ${selected || picked ? 'selected' : ''} ${picked ? 'picked' : ''} ${folder ? 'inside' : ''} ${dragging ? 'dragging' : ''} ${c.mute ? 'muted' : ''}`} style={{ '--c': c.colour, ...(folder ? { '--folder': folder } : {}) } as CSSProperties} role="group" aria-label={c.name} data-channel={c.id}
      {...hold.handlers} onContextMenu={openMenu} onPointerDown={(e) => { hold.handlers.onPointerDown(e); if (!(e.target as Element).closest('button:not(.arr-head-name), input, .fader')) onDragStart(e, c.id); }}>
      <i className="arr-head-colour" />
      {renaming
        ? <InlineName value={c.name} max={LIMITS.trackName} label="Track name" onDone={(name) => { if (name) a.rename(c.id, name); onRename(null); }} />
        : (
          <button type="button" className="arr-head-name" aria-pressed={several ? picked : selected || picked} aria-haspopup={compact && selected && !several ? 'menu' : undefined} title={compact ? c.name : `${c.name}${c.band ? ', follows the chords' : ''}. Double-click to rename, drag to reorder. Shift, Cmd or Ctrl and a click choose several`}
            onClick={(e) => { if (hold.skip()) return; const how = howOf(e); if (several || how !== 'only') { chosen.choose(c.id, several && how === 'only' ? 'toggle' : how); return; } chosen.choose(c.id, 'only'); if (compact && selected) setMenu(e.currentTarget.getBoundingClientRect()); }} onDoubleClick={compact ? undefined : startRename}>
            <span>{compact && <TrackIcon id={c.icon} size={13} />}{c.name}</span>{compact && <small>{c.sound}</small>}
          </button>
        )}
      <span className="arr-ms">
        <button type="button" className="ms mute" aria-pressed={c.mute} aria-label={`Mute ${c.name}`} title="Mute" onClick={() => a.toggle(c.id, 'mute')}>M</button>
        <button type="button" className="ms solo" aria-pressed={c.solo} aria-label={`Solo ${c.name}`} title="Solo" onClick={() => a.toggle(c.id, 'solo')}>S</button>
        {c.kind === 'audio' && <button type="button" className="ms arm" aria-pressed={armed} disabled={busy} aria-label={`Arm ${c.name} for recording`} title="Arm for recording. Shift, Cmd or Ctrl and a click add it to another armed track" onClick={(e) => { if (armed) disarm(c.id); else void arm(c.id, { add: e.shiftKey || e.metaKey || e.ctrlKey }); }}>R</button>}
      </span>
      {!compact && (
        <>
          {c.kind === 'audio' ? <button type="button" className="arr-head-sound" title="Recording input" onClick={() => openDialog('recording')}><TrackIcon id={c.icon} /><span>{c.sound}</span></button> : <MenuButton className="arr-head-sound" label={`${c.name} sound: ${c.sound}`} title={c.sound} items={a.soundItems(c.id)}><TrackIcon id={c.icon} /><span>{c.sound}</span></MenuButton>}
          {!studio && <HiddenBadge channel={c} />}
          <HeaderFader channel={c} actions={a} />
          <MenuButton className="arr-head-more" label={`${c.name} menu`} title="More" items={items()}><IconMore size={16} /></MenuButton>
        </>
      )}
      {armed ? <InputEdge trackId={c.id} /> : hasChannelMeters() && <HeaderMeter id={c.id} />}
      {menu && <MenuPopup items={items()} anchor={menu} label={`${c.name} menu`} onClose={() => setMenu(null)} />}
    </div>
  );
}
