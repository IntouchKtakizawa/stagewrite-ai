import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconX } from './Icons';

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode; title?: string; disabled?: boolean }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} title={o.title} disabled={o.disabled} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, desc }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc?: string }) {
  return (
    // A label, so that a click on the words counts as well.
    <label className="switch-row">
      <span><span className="t">{label}</span>{desc && <span className="d">{desc}</span>}</span>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)} />
    </label>
  );
}

/**
 * Bottom sheet (side panel on desktop) built on the native modal <dialog>: the browser moves
 * focus inside, keeps Tab inside, makes the page behind inert and closes on Escape. Focus
 * returns to whatever opened it.
 */
export function Sheet({ open, onClose, children, label, className = 'sheet' }: { open: boolean; onClose: () => void; children: ReactNode; label: string; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
      // React's autoFocus runs before the dialog is shown, when nothing in it can take the focus.
      (d.querySelector<HTMLElement>('[data-autofocus]') ?? d).focus();
      document.documentElement.classList.add('modal-open');
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    // Leaving the system's file chooser sends the same event from the file field, which is no reason to close.
    const onCancel = (e: Event) => { if (e.target !== d) return; e.preventDefault(); closeRef.current(); };
    const onClosed = () => {
      document.documentElement.classList.remove('modal-open');
      const el = opener.current as HTMLElement | null;
      if (el && el.isConnected && typeof el.focus === 'function') el.focus();
    };
    // Clicks on the backdrop land on the dialog element itself.
    // Both ends of the click must: selecting text in a field can end outside the dialog.
    let pressed: EventTarget | null = null;
    const onDown = (e: PointerEvent) => { pressed = e.target; };
    const onClick = (e: MouseEvent) => { if (e.target === d && pressed === d) closeRef.current(); };
    d.addEventListener('pointerdown', onDown);
    d.addEventListener('cancel', onCancel);
    d.addEventListener('close', onClosed);
    d.addEventListener('click', onClick);
    return () => { d.removeEventListener('pointerdown', onDown); d.removeEventListener('cancel', onCancel); d.removeEventListener('close', onClosed); d.removeEventListener('click', onClick); };
  }, []);

  return (
    <dialog ref={ref} className={className} aria-label={label} tabIndex={-1}>
      <div className="sheet-body">
        <div className="sheet-grip" aria-hidden />
        {open && children}
      </div>
    </dialog>
  );
}

/** A centred dialog with a title bar. `bare` leaves the title for screen readers only. */
export function Dialog({ open, onClose, title, children, size = '', bare }: { open: boolean; onClose: () => void; title: string; children: ReactNode; size?: '' | 'wide'; bare?: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} label={title} className={`dialog ${size} ${bare ? 'bare' : ''}`}>
      {!bare && <header className="dialog-head"><h2>{title}</h2><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><IconX size={18} /></button></header>}
      {children}
    </Sheet>
  );
}

export { Sym as ChordName } from './Sym';

export const prettySymbol = (s: string) => s.replace(/([A-G])#/g, '$1♯').replace(/([A-G])b/g, '$1♭');

/** Track a media query (for layouts that need a different component structure, not just CSS). */
export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}
