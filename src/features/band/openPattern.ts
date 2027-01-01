// Which pattern each track has open in the drum editor. The timeline opens the one that was clicked.
import { useSyncExternalStore } from 'react';

const open = new Map<string, string | null>(), listeners = new Set<() => void>();
export function openPattern(trackId: string, patternId: string | null) {
  if (open.get(trackId) === patternId) return;
  open.set(trackId, patternId);
  listeners.forEach((l) => l());
}
export const useOpenPattern = (trackId: string): string | null => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => open.get(trackId) ?? null);
