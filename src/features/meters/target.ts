// The loudness that the user measures against, on the meters and on the Mastering page. It is kept on this device.
import { useSyncExternalStore } from 'react';

const KEY = 'sw5:loudness-target';
export const TARGETS = [{ value: -14, label: '−14, streaming' }, { value: -16, label: '−16, podcasts' }, { value: -23, label: '−23, television' }];
const read = () => { try { const v = Number(localStorage.getItem(KEY)); return TARGETS.some((t) => t.value === v) ? v : -14; } catch { return -14; } };

let target: number | null = null;
const listeners = new Set<() => void>();
export const useTarget = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => (target ??= read()));
export function chooseTarget(v: number) { target = v; try { localStorage.setItem(KEY, `${v}`); } catch { /* kept until the page closes */ } listeners.forEach((l) => l()); }
