import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { IconChevron } from './Icons';

export interface MenuItem {
  id: string;
  label: ReactNode;
  hint?: string;
  icon?: ReactNode;
  disabled?: boolean;
  /** Why it is disabled, shown under the label. */
  why?: string;
  checked?: boolean;
  danger?: boolean;
  /** Draw a rule above this item. */
  rule?: boolean;
  /** A submenu. It takes the place of this menu, which works at any screen size. */
  items?: MenuItem[];
  run?: () => void;
}

interface PopupProps {
  /** The button that opened it. Pressing that again closes the menu through its own click. */
  opener?: RefObject<HTMLElement | null>;
  items: MenuItem[]; anchor: DOMRect; label: string; onClose: (refocus: boolean) => void; onSide?: (dir: 1 | -1) => void;
  /** Which item starts focused. With 'menu', none is until an arrow key is pressed, as when a menu is opened with a mouse. */
  start?: 'first' | 'last' | 'menu';
}

/** A menu at a point or under a button. Arrow keys, Home, End, type-ahead, Escape and outside clicks work. */
export function MenuPopup({ items, anchor, label, onClose, onSide, start = 'first', opener }: PopupProps) {
  const [before] = useState(() => document.activeElement);
  /** Closing from the keyboard, or by choosing something, puts the focus back where it was. */
  const leave = () => { if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true }); onClose(true); };
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const [path, setPath] = useState<string[]>([]);
  const typed = useRef({ text: '', at: 0 });
  /** The item to focus after moving between menus. */
  const target = useRef<string>(start);

  let shown = items;
  let title: ReactNode = null;
  for (const id of path) { const m = shown.find((x) => x.id === id); if (!m?.items) break; shown = m.items; title = m.label; }
  const open = (id: string) => { target.current = 'first'; setPath([...path, id]); };
  const back = () => { target.current = path[path.length - 1]; setPath(path.slice(0, -1)); };

  const depth = path.length;
  useLayoutEffect(() => {
    const el = ref.current!;
    const w = el.offsetWidth, h = el.offsetHeight;
    const below = anchor.bottom + 4 + h <= innerHeight - 8;
    setAt({ left: Math.max(8, Math.min(anchor.left, innerWidth - w - 8)), top: below ? anchor.bottom + 4 : Math.max(8, anchor.top - h - 4) });
  }, [anchor, items.length, depth]);
  const placed = at !== null;
  useEffect(() => {
    if (!placed) return;
    const buttons = [...ref.current!.querySelectorAll<HTMLElement>('[data-item]')];
    const t = target.current;
    const el = t === 'menu' ? ref.current : t === 'last' ? buttons.at(-1) : buttons.find((b) => b.dataset.item === t) ?? buttons.find((b) => b.ariaDisabled !== 'true') ?? ref.current;
    el?.focus({ preventScroll: true });
  }, [placed, depth]);
  useEffect(() => {
    const down = (e: PointerEvent) => { const at = e.target as Node; if (!ref.current?.contains(at) && !opener?.current?.contains(at)) onClose(false); };
    const away = () => onClose(false);
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('blur', away);
    window.addEventListener('resize', away);
    return () => { document.removeEventListener('pointerdown', down, true); window.removeEventListener('blur', away); window.removeEventListener('resize', away); };
  }, [onClose, opener]);

  const pick = (m: MenuItem) => {
    if (m.disabled) return;
    if (m.items) { open(m.id); return; }
    leave();
    m.run?.();
  };

  const onKey = (e: KeyboardEvent) => {
    const buttons = [...ref.current!.querySelectorAll<HTMLButtonElement>('button')];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const go = (n: number) => { e.preventDefault(); buttons[(n + buttons.length) % buttons.length]?.focus(); };
    const here = shown.find((m) => m.id === buttons[i]?.dataset.item);
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i < 0 ? -1 : i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(buttons.length - 1);
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); if (e.key === 'Escape' && depth) back(); else leave(); }
    else if (e.key === 'ArrowRight' && here?.items) { e.preventDefault(); open(here.id); }
    else if (e.key === 'ArrowLeft' && depth) { e.preventDefault(); back(); }
    else if (e.key === 'ArrowRight' && onSide) onSide(1);
    else if (e.key === 'ArrowLeft' && onSide) onSide(-1);
    else if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const hit = buttons.findIndex((b) => b.querySelector('.menu-label')?.textContent?.trim().toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) go(hit);
    }
    e.stopPropagation();
  };

  return createPortal(
    <div ref={ref} className="menu" role="menu" aria-label={typeof title === 'string' ? title : label} tabIndex={-1} onKeyDown={onKey} style={at ? { left: at.left, top: at.top } : { visibility: 'hidden' }}>
      {depth > 0 && (
        <button type="button" role="menuitem" className="menu-item menu-back" tabIndex={-1} aria-label="Back" onClick={back}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') e.currentTarget.focus({ preventScroll: true }); }}>
          <span className="menu-tick" aria-hidden><IconChevron size={14} style={{ rotate: '180deg' }} /></span><span className="menu-label">{title}</span>
        </button>
      )}
      {shown.map((m, i) => (
        <button key={m.id} data-item={m.id} type="button" role={m.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={m.checked} aria-haspopup={m.items ? 'menu' : undefined}
          className={`menu-item ${m.rule && i ? 'rule' : ''} ${m.danger ? 'danger' : ''}`} aria-disabled={m.disabled || undefined} tabIndex={-1}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') e.currentTarget.focus({ preventScroll: true }); }}
          onClick={() => pick(m)}>
          <span className="menu-tick" aria-hidden>{m.checked ? '✓' : m.icon}</span>
          <span className="menu-label">{m.label}{m.disabled && m.why && <small>{m.why[0].toUpperCase() + m.why.slice(1)}</small>}</span>
          {m.items ? <span className="menu-hint" aria-hidden><IconChevron size={14} /></span> : m.hint && <span className="menu-hint">{m.hint}</span>}
        </button>
      ))}
    </div>,
    // The page behind a modal dialog cannot be used, so a menu opened from a dialog belongs inside it.
    document.querySelector('dialog[open]') ?? document.body);
}

/** A button that opens a menu. */
export function MenuButton({ items, label, children, className = 'icon-btn', title }: { items: MenuItem[]; label: string; children: ReactNode; className?: string; title?: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<{ anchor: DOMRect; byKey: boolean } | null>(null);
  return (
    <>
      <button ref={btn} type="button" className={className} aria-label={label} title={title ?? label} aria-haspopup="menu" aria-expanded={!!open}
        onClick={(e) => setOpen(open ? null : { anchor: btn.current!.getBoundingClientRect(), byKey: e.detail === 0 })}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); e.stopPropagation(); setOpen({ anchor: btn.current!.getBoundingClientRect(), byKey: true }); } }}>{children}</button>
      {open && <MenuPopup opener={btn} items={items} anchor={open.anchor} label={label} start={open.byKey ? 'first' : 'menu'} onClose={(refocus) => { setOpen(null); if (refocus) btn.current?.focus(); }} />}
    </>
  );
}
