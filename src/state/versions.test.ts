// Which automatic versions are kept, and for how long.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newProject } from './project';
import type { Project } from './schema';

const DAY = 86_400_000, NOW = new Date(2026, 10, 20, 18).getTime();
beforeEach(() => {
  const store = new Map<string, string>();
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); }, key: () => null, length: 0 });
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('navigator', { locks: { query: async () => ({ held: [] }), request: async () => {} } });
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => { vi.useRealTimers(); });

const song = (n: number): Project => ({ ...newProject(), id: 'song', createdAt: 1, updatedAt: 2, notes: `line ${n}` });
/** Save a version at each of these times, oldest first, and tell which are left. */
async function after(times: number[]) {
  const lib = await import('./library');
  await lib.initLibrary();
  for (const [i, at] of times.entries()) { vi.setSystemTime(at); expect(await lib.addSnapshot(song(i), 'Automatic')).toBe(true); }
  return (await lib.listSnapshots('song')).map((s) => s.at).sort((a, b) => a - b);
}

it('keeps the last twenty, however old the ones before them are', async () => {
  const times = Array.from({ length: 20 }, (_, i) => NOW - 800 * DAY + i * 1000);
  expect(await after(times)).toEqual(times);
});

it('keeps one of each day for a month and one of each week for a year, when many more have come since', async () => {
  // Three a day for 400 days, then a day of work.
  const old = Array.from({ length: 400 }, (_, i) => [9, 12, 17].map((h) => new Date(2026, 10, 20 - 400 + i, h).getTime())).flat();
  const today = Array.from({ length: 20 }, (_, i) => NOW + i * 1000), kept = await after([...old, ...today]);
  expect(kept.slice(-20)).toEqual(today);
  const rest = kept.slice(0, -20);
  expect(rest.every((t) => new Date(t).getHours() === 17)).toBe(true);
  const month = rest.filter((t) => NOW - t < 31 * DAY), year = rest.filter((t) => NOW - t >= 31 * DAY);
  expect(month).toHaveLength(30);
  expect(year.length).toBeGreaterThanOrEqual(47);
  expect(year.length).toBeLessThanOrEqual(50);
  // Never more than nine days without a version, where weeks meet days.
  for (let i = 1; i < rest.length; i++) expect(rest[i] - rest[i - 1]).toBeLessThan(9 * DAY);
}, 60_000);

it('never lets go of a version with a name', async () => {
  const lib = await import('./library');
  await lib.initLibrary();
  vi.setSystemTime(NOW - 3000 * DAY);
  await lib.addSnapshot(song(0), 'First take', 'named');
  for (let i = 0; i < 30; i++) { vi.setSystemTime(NOW - i); await lib.addSnapshot(song(i + 1), 'Automatic'); }
  expect((await lib.listSnapshots('song')).filter((s) => s.kind === 'named').map((s) => s.label)).toEqual(['First take']);
}, 30_000);
