// Which help is open. Kept outside React, so that a command can open it from anywhere.
import { useSyncExternalStore } from 'react';

/** The topic 'all' is the list of them. `asked` counts, so that asking again brings the focus back. */
let now: { topic: string | null; asked: number } = { topic: null, asked: 0 };
const listeners = new Set<() => void>();
export const openTopic = () => now.topic;
export const openHelp = (topic: string | null) => { now = { topic, asked: now.asked + 1 }; listeners.forEach((l) => l()); };
export const useHelp = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => now);
