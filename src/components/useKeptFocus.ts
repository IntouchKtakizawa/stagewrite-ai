import { useLayoutEffect, useRef, type FocusEvent } from 'react';

const OPEN = ':is(button, select, input, [tabindex="0"]):not(:disabled)';
/**
 * For controls that take each other's place. When the one with the focus goes away or is switched off, the focus moves
 * to what is there now and not to the top of the page: to what has `data-next-focus`, or else to the first control.
 * `beyond` finds one elsewhere for a part of the page that goes away as a whole.
 */
export function useKeptFocus<T extends HTMLElement>(beyond?: string) {
  const box = useRef<T>(null), last = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const was = last.current, at = document.activeElement;
    // Somebody who has moved on is left alone.
    if (was && (!was.isConnected || was.matches(':disabled')) && (!at || at === document.body || at === was)) {
      const next = box.current?.querySelector<HTMLElement>(`[data-next-focus]${OPEN}`) ?? box.current?.querySelector<HTMLElement>(OPEN) ?? (beyond ? document.querySelector<HTMLElement>(beyond) : null);
      next?.focus({ preventScroll: true });
    }
    last.current = document.activeElement && box.current?.contains(document.activeElement) ? document.activeElement : null;
  });
  return { ref: box, onFocusCapture: (e: FocusEvent) => { last.current = e.target; }, onBlurCapture: () => { last.current = null; } };
}
