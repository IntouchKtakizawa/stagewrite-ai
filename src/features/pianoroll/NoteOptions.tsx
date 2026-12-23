import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { NumberField } from '../../components/NumberField';
import { Switch } from '../../components/ui';
import { LengthSelect } from './LengthSelect';
import { setRoll, useRoll } from './store';

interface Props { anchor: DOMRect; opener: RefObject<HTMLElement | null>; gridLabel: string; count: number; showLength: boolean; onQuantise: () => void; onClose: (refocus: boolean) => void }

/** How Quantise behaves. Settings apply to the Q key too. */
export function NoteOptions({ anchor, opener, gridLabel, count, showLength, onQuantise, onClose }: Props) {
  const r = useRoll();
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const top = anchor.bottom + 4 + el.offsetHeight <= innerHeight - 8 ? anchor.bottom + 4 : Math.max(8, anchor.top - el.offsetHeight - 4);
    setAt({ left: Math.max(8, Math.min(anchor.left, innerWidth - el.offsetWidth - 8)), top });
  }, [anchor]);
  const placed = at !== null;
  useEffect(() => { if (placed) ref.current?.focus({ preventScroll: true }); }, [placed]);
  useEffect(() => {
    const down = (e: PointerEvent) => { const at = e.target as Node; if (!ref.current?.contains(at) && !opener.current?.contains(at)) onClose(false); };
    const away = () => onClose(false);
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('resize', away);
    return () => { document.removeEventListener('pointerdown', down, true); window.removeEventListener('resize', away); };
  }, [onClose, opener]);

  return createPortal(
    <div ref={ref} className="menu pr-options" role="dialog" aria-label="Quantise options" tabIndex={-1} style={at ? { left: at.left, top: at.top } : { visibility: 'hidden' }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(true); } }}>
      {showLength && <label className="prop"><span className="label">New notes</span><LengthSelect /></label>}
      <div className="prop"><span className="label">Strength</span><NumberField label="Quantise strength" value={r.strength} min={5} max={100} step={5} format={(v) => `${v}%`} onChange={(strength) => setRoll({ strength })} /></div>
      <div className="prop"><span className="label">Swing</span><NumberField label="Quantise swing" value={r.swing} min={0} max={100} step={5} format={(v) => `${v}%`} onChange={(swing) => setRoll({ swing })} /></div>
      <Switch label="Note ends too" checked={r.ends} onChange={(ends) => setRoll({ ends })} />
      <button type="button" className="btn primary block" disabled={!count} onClick={() => { onQuantise(); onClose(true); }}>{count ? `Quantise to ${gridLabel}` : 'Select notes to quantise'}</button>
    </div>, document.body);
}
