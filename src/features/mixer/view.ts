// How the mixer looks on this device, and which channels are picked for a group. Not part of the song.
import { useSyncExternalStore } from 'react';

interface View { wide: boolean; /** Strips that differ from the rest. */ turned: ReadonlySet<string>; picked: ReadonlySet<string>; page: 'strips' | 'mastering' }
const KEY = 'sw4:strips';
let view: View = { wide: (() => { try { return localStorage.getItem(KEY) !== 'narrow'; } catch { return true; } })(), turned: new Set(), picked: new Set(), page: 'strips' };
const listeners = new Set<() => void>();
export const getView = () => view;
export function setView(patch: Partial<View>) { view = { ...view, ...patch }; listeners.forEach((l) => l()); }
export const useView = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getView);

export function setAllWide(wide: boolean) { setView({ wide, turned: new Set() }); try { localStorage.setItem(KEY, wide ? 'wide' : 'narrow'); } catch { /* kept until the page closes */ } }
const toggled = (set: ReadonlySet<string>, id: string) => { const next = new Set(set); if (!next.delete(id)) next.add(id); return next; };
export const turnStrip = (id: string) => setView({ turned: toggled(view.turned, id) });
export const pick = (id: string) => setView({ picked: toggled(view.picked, id) });
export const isWide = (v: View, id: string) => v.wide !== v.turned.has(id);
