import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { dbText, gainToPos, nudgeDb, posToGain } from './taper';

interface Props {
  value: number;
  /** Level a double-click goes back to. */
  reset: number;
  label: string;
  vertical?: boolean;
  /** Called while dragging, to be heard at once. */
  onPreview: (v: number) => void;
  /** Called once when the drag ends, and for every key press. `key` joins key presses into one undo step. */
  onCommit: (v: number, key?: string) => void;
  /** Called with the level being shown, also in the middle of a drag. */
  onShow?: (v: number | null) => void;
  /** The hand is off it, whether it was moved or not. */
  onLetGo?: () => void;
  /** Why it cannot be moved now, such as a line that moves it instead. */
  held?: string;
}

/**
 * A level control with a console taper. The drag is kept here and written to the song on release,
 * so it is always one undo step however long it takes.
 */
export function Fader({ value, reset, label, vertical, onPreview, onCommit, onShow, onLetGo, held }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<{ at: number; from: number; moved: boolean; across: number } | null>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const show = (v: number | null) => { setDraft(v); onShow?.(v); };

  /** The two clicks of a double-click are one undo step. */
  const gesture = useRef({ at: 0, id: '' });
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button || held) return;
    const cap = (e.target as Element).closest('.fader-cap');
    // On a touch screen only the cap grabs, so the strip can still be swiped past.
    if (e.pointerType === 'touch' && !cap) return;
    e.preventDefault();
    const box = el.current!;
    box.focus({ preventScroll: true });
    if (e.timeStamp - gesture.current.at > 500) gesture.current.id = `level-${label}-${e.timeStamp}`;
    gesture.current.at = e.timeStamp;
    box.setPointerCapture(e.pointerId);
    const r = box.getBoundingClientRect();
    let from = gainToPos(value);
    if (!cap) {
      from = vertical ? (r.bottom - e.clientY) / r.height : (e.clientX - r.left) / r.width;
      const v = posToGain(from);
      show(v); onPreview(v);
    }
    drag.current = { at: vertical ? e.clientY : e.clientX, from, moved: !cap, across: vertical ? e.clientX : e.clientY };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const size = vertical ? el.current!.clientHeight : el.current!.clientWidth;
    if (!d.moved && e.pointerType === 'touch') {
      // Which way a finger goes is known after some pixels. Across the fader it passes by, and nothing changes.
      const along = Math.abs((vertical ? e.clientY : e.clientX) - d.at), across = Math.abs((vertical ? e.clientX : e.clientY) - d.across);
      if (Math.max(along, across) < 6) return;
      if (across > along) { cancel(); return; }
      d.at = vertical ? e.clientY : e.clientX;
    }
    const delta = (vertical ? d.at - e.clientY : e.clientX - d.at) / size;
    if (!d.moved && e.pointerType !== 'touch' && Math.abs(delta * size) < 2) return;
    d.moved = true;
    const v = posToGain(d.from + delta * (e.shiftKey ? 0.2 : 1));
    show(v); onPreview(v);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved && draft !== null && draft !== value) onCommit(draft, gesture.current.id);
    show(null);
    if (d) onLetGo?.();
  };
  const cancel = () => { if (drag.current) { drag.current = null; onPreview(value); show(null); onLetGo?.(); } };
  const key = (e: KeyboardEvent) => {
    if (held) return;
    const by = { ArrowUp: 0.5, ArrowRight: 0.5, ArrowDown: -0.5, ArrowLeft: -0.5, PageUp: 3, PageDown: -3 }[e.key];
    const v = by !== undefined ? nudgeDb(value, by) : e.key === 'Home' ? 0 : e.key === 'End' ? 1 : null;
    if (v === null) return;
    e.preventDefault();
    if (v !== value) onCommit(v, `level-${label}`);
  };

  return (
    <div ref={el} className={`fader ${vertical ? 'vertical' : ''} ${held ? 'held' : ''}`} aria-disabled={held ? true : undefined} role="slider" tabIndex={0} aria-label={label} aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(gainToPos(shown) * 100)} aria-valuetext={dbText(shown)} title={held ?? `${label}: ${dbText(shown)}. Double-click to reset`}
      style={{ '--pos': gainToPos(shown) } as CSSProperties} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
      onDoubleClick={() => { if (held) return; drag.current = null; show(null); if (value !== reset) onCommit(reset, gesture.current.id); }} onKeyDown={key}>
      <i className="fader-track" /><i className="fader-cap" />
    </div>
  );
}
