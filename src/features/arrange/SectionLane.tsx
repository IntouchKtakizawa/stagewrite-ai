import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { MenuPopup } from '../../components/Menu';
import { IconMore, IconPlus } from '../../components/Icons';
import { useTransport } from '../../app/transport';
import { LIMITS } from '../../state/project';
import { InlineName } from '../band/InlineName';
import { dropEdge, dropIndex, visible, type SectionBlock, type Span } from './layout';
import { onSecondFinger } from './useClipDrag';
import type { useSectionActions } from './useSectionActions';

interface Props {
  blocks: SectionBlock[];
  names: string[];
  active: number;
  ppt: number;
  span: Span;
  total: number;
  actions: ReturnType<typeof useSectionActions>;
  renaming: boolean;
  onRename: (on: boolean) => void;
  onLength: (index: number) => void;
  onLoop: (index: number) => void;
  onOpen: (index: number) => void;
  /** Touch: tapping the open section again shows its menu. */
  compact: boolean;
}

/** Section markers under the ruler: click to open, drag to reorder, pull the right edge to repeat. */
export function SectionLane({ blocks, names, active, ppt, span, total, actions, renaming, onRename, onLength, onLoop, onOpen, compact }: Props) {
  const lane = useRef<HTMLDivElement>(null);
  const drag = useRef<{ index: number; x: number; moved: boolean } | null>(null);
  const pull = useRef<{ block: SectionBlock } | null>(null);
  const [drop, setDrop] = useState<{ from: number; to: number } | null>(null);
  const [repeats, setRepeats] = useState<{ index: number; repeat: number } | null>(null);
  const [menu, setMenu] = useState<{ index: number; anchor: DOMRect } | null>(null);
  const playing = useTransport((s) => (s.pos ? s.pos.sectionIndex : -1));

  // An undo or a delete during a drag changes what the numbers in it mean, so the drag ends there.
  const order = blocks.map((b) => b.id).join();
  useEffect(() => { drag.current = null; pull.current = null; setDrop(null); setRepeats(null); }, [order]);

  useEffect(() => onSecondFinger(() => { drag.current = null; setDrop(null); }), []);

  const tick = (e: PointerEvent) => (e.clientX - lane.current!.getBoundingClientRect().left) / ppt;
  const onDown = (e: PointerEvent, index: number) => {
    // A finger scrolls over sections. Only the open one moves with it.
    if (e.button || (e.pointerType === 'touch' && (!e.isPrimary || index !== active))) return;
    drag.current = { index, x: e.clientX, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.abs(e.clientX - d.x) < 6)) return;
    d.moved = true;
    setDrop({ from: d.index, to: dropIndex(blocks, d.index, tick(e)) });
  };
  const onUp = () => {
    if (drag.current && drop && drop.from !== drop.to) actions.move(drop.from, drop.to);
    drag.current = null;
    setDrop(null);
  };

  const pullDown = (e: PointerEvent, block: SectionBlock) => {
    if (e.button) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pull.current = { block };
    setRepeats({ index: block.index, repeat: block.repeat });
  };
  const pullMove = (e: PointerEvent) => {
    if (!pull.current) return;
    const { block } = pull.current;
    setRepeats({ index: block.index, repeat: Math.min(LIMITS.repeat, Math.max(1, Math.round((tick(e) - block.start) / block.pass))) });
  };
  const pullUp = () => {
    if (pull.current && repeats) actions.repeat(repeats.index, repeats.repeat - pull.current.block.repeat);
    pull.current = null;
    setRepeats(null);
  };

  const onKey = (e: KeyboardEvent, index: number) => {
    const to = e.altKey || e.metaKey || e.ctrlKey ? -1 : e.key === 'ArrowRight' ? index + 1 : e.key === 'ArrowLeft' ? index - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? blocks.length - 1 : -1;
    if (to < 0 || to >= blocks.length) return;
    e.preventDefault();
    actions.select(to);
    requestAnimationFrame(() => lane.current?.querySelector<HTMLElement>(`[data-section="${to}"] .arr-section-name`)?.focus());
  };
  const openMenu = (e: MouseEvent, index: number) => {
    e.preventDefault();
    actions.select(index);
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ index, anchor: e.type === 'contextmenu' && e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : r });
  };

  const seen = visible(blocks, span, (b) => b.end);
  // The open section stays reachable by keyboard while it is scrolled out of view.
  const list = seen.some((b) => b.index === active) || !blocks[active] ? seen : [...seen, blocks[active]];
  return (
    <div ref={lane} className="arr-sections" role="group" aria-label="Sections">
      {list.map((b) => {
        const n = repeats?.index === b.index ? repeats.repeat : b.repeat;
        const width = b.pass * n * ppt;
        const on = b.index === active;
        const name = names[b.index];
        return (
          <div key={b.id} data-section={b.index} className={`arr-section ${on ? 'active' : ''} ${playing === b.index ? 'playing' : ''} ${drop?.from === b.index ? 'dragging' : ''} ${repeats?.index === b.index ? 'pulling' : ''}`}
            style={{ left: b.start * ppt, width, '--pass': `${b.pass * ppt}px` } as CSSProperties} onContextMenu={(e) => openMenu(e, b.index)}>
            {on && renaming
              ? <InlineName value={name} max={LIMITS.sectionName} label="Section name" onDone={(v) => { if (v) actions.rename(b.index, v); onRename(false); }} />
              : (
                <button type="button" className="arr-section-name" aria-pressed={on} tabIndex={on ? 0 : -1} data-owns-arrows aria-label={`${name}${n > 1 ? `, plays ${n} times` : ''}`}
                  title={`${name}${n > 1 ? ` ×${n}` : ''}. Drag to move, double-click to rename`}
                  onPointerDown={(e) => onDown(e, b.index)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; setDrop(null); }}
                  aria-haspopup={compact && on ? 'menu' : undefined} onClick={(e) => { if (compact && on) openMenu(e, b.index); else actions.select(b.index); }} onDoubleClick={compact ? undefined : () => { actions.select(b.index); onRename(true); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onOpen(b.index); } else onKey(e, b.index); }}>
                  <span>{name}</span>{n > 1 && width > 44 && <em>×{n}</em>}
                </button>
              )}
            {width > 58 && <button type="button" className="arr-section-more" tabIndex={on ? 0 : -1} aria-label={`${name} menu`} title="Section menu" aria-haspopup="menu" onClick={(e) => openMenu(e, b.index)}><IconMore size={14} /></button>}
            <i className="arr-section-pull" title="Drag to repeat" onPointerDown={(e) => pullDown(e, b)} onPointerMove={pullMove} onPointerUp={pullUp} onPointerCancel={() => { pull.current = null; setRepeats(null); }} />
          </div>
        );
      })}
      {drop && drop.from !== drop.to && <i className="arr-drop" style={{ left: dropEdge(blocks, drop.from, drop.to) * ppt }} />}
      <button type="button" className="arr-section-add" style={{ left: total * ppt + 6 }} disabled={actions.full} title={actions.full ? `A song can have ${LIMITS.sections} sections` : 'Add section'} aria-label="Add section" onClick={actions.add}><IconPlus size={14} /></button>
      {menu && <MenuPopup items={actions.menuItems(menu.index, { rename: () => onRename(true), length: () => onLength(menu.index), loop: () => onLoop(menu.index) })} anchor={menu.anchor} label={`${names[menu.index]} menu`} onClose={() => setMenu(null)} />}
    </div>
  );
}
