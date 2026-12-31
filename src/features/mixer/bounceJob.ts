// The one bounce that may be running, so it can be followed and cancelled from anywhere.
import { useSyncExternalStore } from 'react';

export interface BounceJob { name: string; share: number; cancel: () => void }
let job: BounceJob | null = null;
const listeners = new Set<() => void>();
const set = (next: BounceJob | null) => { job = next; listeners.forEach((l) => l()); };
export const useBounceJob = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => job);

/** Runs `work` unless another bounce is running. Gives null when it was cancelled or could not start. */
export async function runBounce<T>(name: string, work: (signal: AbortSignal, onProgress: (share: number) => void) => Promise<T>): Promise<T | null> {
  if (job) return null;
  const stop = new AbortController();
  set({ name, share: 0, cancel: () => stop.abort() });
  try { return await work(stop.signal, (share) => { if (job) set({ ...job, share }); }); }
  catch (e) { if (stop.signal.aborted) return null; throw e; }
  finally { set(null); }
}
