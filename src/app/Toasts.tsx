import { useCallback, useEffect, useRef, useState } from 'react';
import { IconX } from '../components/Icons';
import { uid } from '../music/theory';
import { useSaid } from './announce';
import type { ToastAction, ToastFn } from './studio';

interface Item { id: string; msg: string; action?: ToastAction; stay?: boolean }

export function useToasts() {
  const [toasts, setToasts] = useState<Item[]>([]);
  const toast: ToastFn = useCallback((msg, action, stay) => {
    // The same message twice in a row is one message that is still true.
    setToasts((t) => [...t.filter((x) => x.msg !== msg).slice(-2), { id: uid(), msg, action, stay }]);
  }, []);
  const dismiss = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  /** Take away a message that is no longer true. */
  const untoast = useCallback((msg: string) => setToasts((t) => (t.some((x) => x.msg === msg) ? t.filter((x) => x.msg !== msg) : t)), []);
  return { toasts, toast, untoast, dismiss };
}

function Toast({ item, dismiss }: { item: Item; dismiss: (id: string) => void }) {
  const [held, setHeld] = useState(false);
  const { id, msg, action, stay } = item;
  // Time stops while the pointer or focus is on the message, so there is always time to reach its button.
  useEffect(() => {
    if (held || stay) return;
    const t = setTimeout(() => dismiss(id), Math.max(action ? 8000 : 4000, msg.length * 80));
    return () => clearTimeout(t);
  }, [held, stay, id, msg, action, dismiss]);
  return (
    <div className="toast" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <span>{msg}</span>
      {action && <button type="button" onClick={() => { action.run(); dismiss(id); }}>{action.label}</button>}
      {stay && <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(id)}><IconX size={16} /></button>}
    </div>
  );
}

/** The same words twice in a row are a new node, so they are read twice. */
function Said() {
  const { text, n } = useSaid();
  return <div className="sr-only" role="status" aria-live="polite" data-said>{text && <span key={n}>{text}</span>}</div>;
}

export function Toasts({ toasts, dismiss }: { toasts: Item[]; dismiss: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // In the top layer, so a message is not hidden by the dialog that caused it. The layer is a stack, so it is raised again for each new message.
  const last = toasts.at(-1)?.id;
  useEffect(() => {
    const el = ref.current;
    if (!el?.showPopover) return;
    if (el.matches(':popover-open') && document.querySelector('dialog[open]')) el.hidePopover();
    if (!el.matches(':popover-open')) el.showPopover();
  }, [last]);
  return (
    <>
    <div className="toasts" ref={ref} popover="manual" role="status" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => <Toast key={t.id} item={t} dismiss={dismiss} />)}
    </div>
    <Said />
    </>
  );
}
