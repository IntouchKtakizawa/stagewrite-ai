// What a song uses that a level has no controls for. It is heard all the same, so the workspace says that it is there.
import type { Project } from '../state/project';
import { shows, type Level } from './levels';

export interface HiddenUse { names: string[]; /** The lowest level that has controls for all of it. */ level: Level }

const uses: { name: string; level: Level; in: (p: Project) => boolean }[] = [
  { name: 'effects', level: 'studio', in: (p) => Object.entries(p.strips).some(([id, s]) => id !== 'master' && s.inserts.length) },
  { name: 'sends', level: 'studio', in: (p) => Object.values(p.strips).some((s) => s.sends.length) },
  { name: 'automation', level: 'studio', in: (p) => p.automation.some((l) => l.on && l.points.length) },
  { name: 'buses', level: 'advanced', in: (p) => p.buses.length > 0 },
  { name: 'mastering', level: 'advanced', in: (p) => !!p.strips.master?.inserts.length },
  { name: 'tempo changes', level: 'advanced', in: (p) => p.tempo.length > 0 },
  { name: 'frozen tracks', level: 'advanced', in: (p) => Object.keys(p.freezes).length > 0 },
];

export function hiddenUse(p: Project, level: Level): HiddenUse | null {
  const found = uses.filter((u) => !shows(level, u.level) && u.in(p));
  return found.length ? { names: found.map((u) => u.name), level: found.some((u) => u.level === 'advanced') ? 'advanced' : 'studio' } : null;
}
export const listed = (names: readonly string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

const KEY = 'sw5:told-hidden', KEEP = 200;
const told = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
/** Said once for each song on this device. */
export const wasTold = (id: string) => told().includes(id);
export function noteTold(id: string) { try { localStorage.setItem(KEY, JSON.stringify([...told().filter((x) => x !== id), id].slice(-KEEP))); } catch { /* said again next time */ } }
