import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  anchor: DOMRect; label: string; children: ReactNode;
  /** The keyboard was used to leave, so the focus goes back to where it was. */
  onClose: (refocus: boolean) => void;
  /** Whether pressing the pointer there closes it. Everywhere outside, unless told otherwise. */
  leaves?: (at: Element) => boolean;
}

/** A small panel under a button of the toolbar. The rest of the studio stays in use. */
export function Popover({ anchor, label, children, onClose, leaves }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const latest = useRef({ onClose, leaves });
  useLayoutEffect(() => { latest.current = { onClose, leaves }; });
  useLayoutEffect(() => {
    const el = ref.current!;
    const place = () => {
      const top = anchor.bottom + 4 + el.offsetHeight <= innerHeight - 8 ? anchor.bottom + 4 : Math.max(8, anchor.top - el.offsetHeight - 4);
      setAt({ left: Math.max(8, Math.min(anchor.left, innerWidth - el.offsetWidth - 8)), top });
    };
    place();
    // Its height depends on what is chosen in it.
    const o = new ResizeObserver(place);
    o.observe(el);
    return () => o.disconnect();
  }, [anchor]);
  const placed = at !== null;
  useEffect(() => { if (placed) ref.current?.focus({ preventScroll: true }); }, [placed]);
  useEffect(() => {
    const down = (e: PointerEvent) => { const to = e.target as Element, { onClose, leaves } = latest.current; if (!ref.current?.contains(to) && (leaves?.(to) ?? true)) onClose(false); };
    const away = () => latest.current.onClose(false);
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('resize', away);
    return () => { document.removeEventListener('pointerdown', down, true); window.removeEventListener('resize', away); };
  }, []);

  return createPortal(
    <div ref={ref} className="menu pr-options" role="dialog" aria-label={label} tabIndex={-1} style={at ? { left: at.left, top: at.top } : { visibility: 'hidden' }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(true); } }}>{children}</div>, document.body);
}
