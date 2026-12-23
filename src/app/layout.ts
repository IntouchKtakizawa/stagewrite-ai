// Which of the three layouts is showing. The same queries are used in tokens.css and shell.css: keep them in step.
import { useSyncExternalStore } from 'react';

/** Phones either way up. A phone on its side is wide enough for the desktop layout but far too low. */
export const PHONE = '(max-width: 767px), (max-width: 1023px) and (max-height: 499px)';
/** Room for the arrangement above an editor, but not for the inspector beside them. */
const NARROW = '(max-width: 1099px)';

export type Layout = 'phone' | 'tablet' | 'desk';
const has = (q: string) => typeof matchMedia !== 'undefined' && matchMedia(q).matches;
const read = (): Layout => (has(PHONE) ? 'phone' : has(NARROW) ? 'tablet' : 'desk');

let layout = read();
const listeners = new Set<() => void>();
export const getLayout = () => layout;
export const onLayout = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useLayout = (): Layout => useSyncExternalStore(onLayout, getLayout);

if (typeof matchMedia !== 'undefined') {
  const check = () => { const next = read(); if (next !== layout) { layout = next; listeners.forEach((l) => l()); } };
  for (const q of [PHONE, NARROW]) matchMedia(q).addEventListener('change', check);
}
