import { useSyncExternalStore } from 'react';

// Short words for screen readers about what a key or button just did, where the screen shows it and nothing says it.

export interface Said { text: string; n: number }
let said: Said = { text: '', n: 0 };
const listeners = new Set<() => void>();
const show = (text: string) => { said = { text, n: said.n + 1 }; listeners.forEach((l) => l()); };

let gone: ReturnType<typeof setTimeout> | undefined;
export function announce(text: string) {
  show(text);
  // It is news and not a state, so it is not left behind for somebody who reads through the page later.
  clearTimeout(gone);
  gone = setTimeout(() => show(''), 6000);
}
export const useSaid = (): Said => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => said);
