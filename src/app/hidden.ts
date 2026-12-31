// What a song uses that a level has no controls for. It is heard all the same, so the workspace says that it is there.
import { isAutomated, masterReset } from '../state/mixer';
import { channelVolume, setChannelVolume, toggleChannel, type Project } from '../state/project';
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

export interface Silence { text: string; /** What the button does. */ label: string; fix: (p: Project) => Project }
/** About -46 dB, which is as good as nothing. */
const FAINT = 0.005;
/** Something that only the mixer shows, and that keeps the song or a part of it from being heard. */
export function silenceIn(p: Project, level: Level): Silence | null {
  if (shows(level, 'studio')) return null;
  const down = (id: string) => channelVolume(p, id) < FAINT && !isAutomated(p, id, 'volume');
  if (down('master')) return { text: 'The master is turned all the way down, so nothing is heard.', label: 'Turn it up', fix: (q) => setChannelVolume(q, 'master', masterReset(q)) };
  const solo = p.buses.find((b) => b.solo);
  if (solo) return { text: `Only what goes through the bus ${solo.name} is heard, because it is on solo.`, label: 'Turn solo off', fix: (q) => p.buses.reduce((r, b) => (r.buses.some((x) => x.id === b.id && x.solo) ? toggleChannel(r, b.id, 'solo') : r), q) };
  const fed = (id: string) => Object.values(p.strips).some((s) => s.output === id || s.sends.some((x) => x.bus === id && x.level > 0));
  const muted = p.buses.find((b) => b.mute && fed(b.id));
  if (muted) return { text: `What goes through the bus ${muted.name} is not heard, because it is muted.`, label: 'Unmute it', fix: (q) => (q.buses.some((b) => b.id === muted.id && b.mute) ? toggleChannel(q, muted.id, 'mute') : q) };
  const low = p.buses.find((b) => fed(b.id) && down(b.id));
  return low ? { text: `What goes through the bus ${low.name} is not heard, because it is turned all the way down.`, label: 'Turn it up', fix: (q) => setChannelVolume(q, low.id, 1) } : null;
}

const KEY = 'sw5:told-hidden', KEEP = 200;
const told = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
/** Said once for each song on this device. */
export const wasTold = (id: string) => told().includes(id);
export function noteTold(id: string) { try { localStorage.setItem(KEY, JSON.stringify([...told().filter((x) => x !== id), id].slice(-KEEP))); } catch { /* said again next time */ } }
