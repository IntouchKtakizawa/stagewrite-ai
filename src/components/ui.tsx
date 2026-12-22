import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconX } from './Icons';

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, desc }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc?: string }) {
  return (
    <div className="switch-row">
      <div><div className="t">{label}</div>{desc && <div className="d">{desc}</div>}</div>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)} />
    </div>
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
      d.focus();
      document.documentElement.classList.add('modal-open');
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onCancel = (e: Event) => { e.preventDefault(); closeRef.current(); };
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

/** Render "Cmaj7" as C + superscript quality for nicer typography. */
export function ChordName({ symbol }: { symbol: string }) {
  // Only a note name after the slash is a bass note; "C6/9" keeps "6/9" as its quality.
  const m = /^([A-G][#b]?)(.*?)(\/[A-G][#b]?)?$/.exec(symbol);
  if (!m) return <>{symbol}</>;
  const [, root, q, slash] = m;
  const prettyRoot = root.replace('#', '♯').replace('b', '♭');
  const minor = q.startsWith('m') && !q.startsWith('maj');
  const rest = (minor ? q.slice(1) : q).replace(/b(5|9|13)/g, '♭$1').replace(/#(5|9|11)/g, '♯$1');
  return (
    <>
      {prettyRoot}
      {minor && <span>m</span>}
      {rest && <sup>{rest}</sup>}
      {slash && <span className="slash-bass">{slash.replace('#', '♯').replace(/([A-G])b/, '$1♭')}</span>}
    </>
  );
}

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
