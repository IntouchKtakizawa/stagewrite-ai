import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem {
  id: string;
  label: ReactNode;
  hint?: string;
  icon?: ReactNode;
  disabled?: boolean;
  checked?: boolean;
  danger?: boolean;
  /** Draw a rule above this item. */
  rule?: boolean;
  run: () => void;
}

interface PopupProps { items: MenuItem[]; anchor: DOMRect; label: string; onClose: (refocus: boolean) => void; onSide?: (dir: 1 | -1) => void }

/** A menu at a point or under a button. Arrow keys, Home, End, type-ahead, Escape and outside clicks work. */
export function MenuPopup({ items, anchor, label, onClose, onSide }: PopupProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const typed = useRef({ text: '', at: 0 });

  useLayoutEffect(() => {
    const el = ref.current!;
    const w = el.offsetWidth, h = el.offsetHeight;
    const below = anchor.bottom + 4 + h <= innerHeight - 8;
    setAt({ left: Math.max(8, Math.min(anchor.left, innerWidth - w - 8)), top: below ? anchor.bottom + 4 : Math.max(8, anchor.top - h - 4) });
  }, [anchor, items.length]);
  useEffect(() => { if (at) ref.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true }); }, [at]);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(false); };
    const away = () => onClose(false);
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('blur', away);
    window.addEventListener('resize', away);
    return () => { document.removeEventListener('pointerdown', down, true); window.removeEventListener('blur', away); window.removeEventListener('resize', away); };
  }, [onClose]);

  const onKey = (e: KeyboardEvent) => {
    const buttons = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const go = (n: number) => { e.preventDefault(); buttons[(n + buttons.length) % buttons.length]?.focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(buttons.length - 1);
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(true); }
    else if (e.key === 'ArrowRight' && onSide) onSide(1);
    else if (e.key === 'ArrowLeft' && onSide) onSide(-1);
    else if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const hit = buttons.findIndex((b) => b.textContent?.trim().toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) go(hit);
    }
    e.stopPropagation();
  };

  return createPortal(
    <div ref={ref} className="menu" role="menu" aria-label={label} onKeyDown={onKey} style={at ? { left: at.left, top: at.top } : { visibility: 'hidden' }}>
      {items.map((m) => (
        <button key={m.id} type="button" role={m.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={m.checked}
          className={`menu-item ${m.rule ? 'rule' : ''} ${m.danger ? 'danger' : ''}`} disabled={m.disabled} tabIndex={-1}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') e.currentTarget.focus({ preventScroll: true }); }}
          onClick={() => { onClose(true); m.run(); }}>
          <span className="menu-tick" aria-hidden>{m.checked ? '✓' : m.icon}</span>
          <span className="menu-label">{m.label}</span>
          {m.hint && <span className="menu-hint">{m.hint}</span>}
        </button>
      ))}
    </div>, document.body);
}

/** A button that opens a menu. */
export function MenuButton({ items, label, children, className = 'icon-btn', title }: { items: MenuItem[]; label: string; children: ReactNode; className?: string; title?: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  return (
    <>
      <button ref={btn} type="button" className={className} aria-label={label} title={title ?? label} aria-haspopup="menu" aria-expanded={!!anchor}
        onClick={() => setAnchor((a) => (a ? null : btn.current!.getBoundingClientRect()))}>{children}</button>
      {anchor && <MenuPopup items={items} anchor={anchor} label={label} onClose={(refocus) => { setAnchor(null); if (refocus) btn.current?.focus(); }} />}
    </>
  );
}
