import { useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { MenuButton, MenuPopup } from '../../components/Menu';
import { IconChevron, IconMore } from '../../components/Icons';
import type { Channel } from '../band/channels';
import { Fader } from '../band/Fader';
import { InlineName } from '../band/InlineName';
import { useMeter } from '../band/meters';
import type { Chosen } from '../band/selection';
import type { useChannelActions } from '../band/useChannelActions';

interface Props {
  channel: Channel;
  /** The selected track is folded away in it, or all of it is chosen. */
  selected: boolean;
  compact: boolean; renaming: boolean; dragging: boolean; target: boolean;
  onRename: (id: string | null) => void;
  actions: ReturnType<typeof useChannelActions>;
  chosen: Chosen;
  onDragStart: (e: PointerEvent, id: string) => void;
}
const BusMeter = ({ id }: { id: string }) => <canvas className="arr-head-meter" ref={useMeter(id)} aria-hidden />;

/** The row of a folder: folds it, and mutes, solos and levels what is in it. */
export function StackHeader({ channel: c, selected, compact, renaming, dragging, target, onRename, actions: a, chosen, onDragStart }: Props) {
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const members = c.members!, items = () => a.menuItems(c.id, () => onRename(c.id));
  const openMenu = (e: MouseEvent) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu(e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : new DOMRect(r.left + 12, r.bottom - 12, 0, 0)); };
  /** With a bus, that is what is muted and soloed. Without one, every track in the folder is. */
  const set = (what: 'mute' | 'solo') => a.setAll(c.bus ? [c.bus] : members, what, !c[what]);
  const contents = `everything in ${c.name}`;
  return (
    <div className={`arr-head stack ${selected ? 'selected' : ''} ${dragging ? 'dragging' : ''} ${target ? 'target' : ''} ${c.mute ? 'muted' : ''}`} style={{ '--c': c.colour } as CSSProperties} role="group" aria-label={`Folder ${c.name}`} data-stack={c.id}
      onContextMenu={openMenu} onPointerDown={(e) => { if (!(e.target as Element).closest('button:not(.arr-head-name), input, .fader')) onDragStart(e, c.id); }}>
      <i className="arr-head-colour" />
      <button type="button" className="arr-fold" aria-expanded={!c.closed} aria-label={`${c.closed ? 'Unfold' : 'Fold'} ${c.name}`} title={c.closed ? 'Unfold' : 'Fold'} onClick={() => a.fold(c.id, !c.closed)}><IconChevron size={compact ? 16 : 13} /></button>
      {renaming
        ? <InlineName value={c.name} max={40} label="Folder name" onDone={(name) => { if (name) a.rename(c.id, name); onRename(null); }} />
        : (
          <button type="button" className="arr-head-name" aria-haspopup={compact ? 'menu' : undefined} title={compact ? c.name : `${c.name}. Click to choose its tracks, double-click to rename, drag to reorder`}
            onClick={(e) => { if (compact) setMenu(e.currentTarget.getBoundingClientRect()); else chosen.all(members); }} onDoubleClick={compact ? undefined : () => onRename(c.id)}>
            <span>{c.name}</span>{compact && <small>{c.sound}</small>}
          </button>
        )}
      <span className="arr-ms">
        <button type="button" className="ms mute" aria-pressed={c.mute} aria-label={`Mute ${contents}`} title="Mute the folder" onClick={() => set('mute')}>M</button>
        <button type="button" className="ms solo" aria-pressed={c.solo} aria-label={`Solo ${contents}`} title="Solo the folder" onClick={() => set('solo')}>S</button>
      </span>
      {!compact && (
        <>
          <span className="arr-head-count">{c.sound}</span>
          {c.bus && <Fader value={c.volume} reset={1} label={`${c.name} volume`} onPreview={(v) => a.previewVolume(c.bus!, v)} onCommit={(v, key) => a.setVolume(c.bus!, v, key)} />}
          <MenuButton className="arr-head-more" label={`${c.name} menu`} title="More" items={items()}><IconMore size={16} /></MenuButton>
        </>
      )}
      {c.bus && <BusMeter id={c.bus} />}
      {menu && <MenuPopup items={items()} anchor={menu} label={`${c.name} menu`} onClose={() => setMenu(null)} />}
    </div>
  );
}
