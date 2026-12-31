// The channel that was copied last. It stays until the page closes, so it can be pasted into another song.
import { useSyncExternalStore } from 'react';
import type { StripCopy } from '../../state/mixer';

let copied: StripCopy | null = null;
const listeners = new Set<() => void>();
export function copyChannel(c: StripCopy) { copied = c; listeners.forEach((l) => l()); }
export const useCopied = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => copied);
