// Which help is open. Kept outside React, so that a command can open it from anywhere.
import { useSyncExternalStore } from 'react';

/** 'all' is the list of topics. */
let topic: string | null = null;
const listeners = new Set<() => void>();
export const openHelp = (id: string | null) => { topic = id; listeners.forEach((l) => l()); };
export const useHelp = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => topic);
