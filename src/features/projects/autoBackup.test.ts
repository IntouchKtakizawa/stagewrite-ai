// Copies in a folder: what is due, and what stays. The folder is one made up here.
import 'fake-indexeddb/auto';
import { beforeAll, expect, it, vi } from 'vitest';
import { newProject } from '../../state/project';
import type { Project } from '../../state/schema';
import { COPIES, copyName, copySong, due, tailOf } from './autoBackup';

class Dir {
  kind = 'directory' as const;
  items = new Map<string, Dir | File1>();
  name: string;
  constructor(name: string) { this.name = name; }
  async *entries() { yield* [...this.items]; }
  async getDirectoryHandle(n: string) { if (!this.items.has(n)) this.items.set(n, new Dir(n)); return this.items.get(n) as Dir; }
  async getFileHandle(n: string) { if (!this.items.has(n)) this.items.set(n, new File1()); return this.items.get(n) as File1; }
  async removeEntry(n: string) { if (!this.items.delete(n)) throw new DOMException('gone', 'NotFoundError'); }
}
let full = false;
class File1 {
  kind = 'file' as const;
  size = 0;
  async createWritable() {
    return { write: async (b: Blob) => { if (full) throw new DOMException('full', 'QuotaExceededError'); this.size = b.size; }, close: async () => {}, abort: async () => {} };
  }
}
const folder = (d: Dir) => d as unknown as FileSystemDirectoryHandle;
const song = (name: string, id = 'abcdef123456'): Project => ({ ...newProject(), id, name });
const files = (d: Dir) => [...d.items.keys()].sort();

beforeAll(() => { vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {}, key: () => null, length: 0 }); });

it('copies a song that has changed, and one that was copied within the hour later', () => {
  const now = 1e12, p = { ...song('A'), updatedAt: 5 };
  expect(due([p], {}, now)).toEqual([p]);
  expect(due([p], { [p.id]: { edit: 5, at: 0 } }, now)).toEqual([]);
  expect(due([p], { [p.id]: { edit: 4, at: now - 60_000 } }, now)).toEqual([]);
  expect(due([p], { [p.id]: { edit: 4, at: now - 60_000 } }, now, true)).toEqual([p]);
  expect(due([p], { [p.id]: { edit: 4, at: now - 3_600_000 } }, now)).toEqual([p]);
});

it('keeps the last copies of a song, also when it is renamed, and touches nothing else in the folder', async () => {
  const root = new Dir('Backups'), at = (m: number) => new Date(2027, 0, 1, 14, m);
  await copySong(folder(root), song('Night bus'), at(0));
  const [name] = files(root), place = root.items.get(name) as Dir;
  expect(name).toBe('Night bus-abcdef12');
  await place.getFileHandle('my own notes.txt');
  await place.getFileHandle('Night bus.stagewrite');
  for (let m = 1; m < 5; m++) await copySong(folder(root), song('Day bus'), at(m));
  await copySong(folder(root), song('Day bus', 'other'), at(9));
  expect(files(root)).toEqual(['Day bus-other', 'Night bus-abcdef12']);
  const copies = [2, 3, 4].map((m) => copyName(at(m)));
  expect(copies).toHaveLength(COPIES);
  expect(files(place)).toEqual([...copies, 'Night bus.stagewrite', 'my own notes.txt']);
  expect((place.items.get(copies[0]) as File1).size).toBeGreaterThan(100);
});

it('goes on in a folder from before, which was named in another way', async () => {
  const root = new Dir('Backups'), before = new Dir('night-bus-abcdef12');
  root.items.set(before.name, before);
  await copySong(folder(root), song('Night bus'));
  expect([files(root), before.items.size]).toEqual([['night-bus-abcdef12'], 1]);
  expect(['abcdef123456', 'Ab_C-9xyzq', 'x', ''].map(tailOf)).toEqual(['-abcdef12', '-ab_c-9xy', '-x', '-song']);
});

it('keeps the older copies when a new one cannot be written, and leaves no half of it', async () => {
  const root = new Dir('Backups'), at = (m: number) => new Date(2027, 0, 1, 14, m);
  for (let m = 0; m < 3; m++) await copySong(folder(root), song('A'), at(m));
  full = true;
  await expect(copySong(folder(root), song('A'), at(3))).rejects.toMatchObject({ name: 'QuotaExceededError' });
  full = false;
  expect(files(root.items.get(files(root)[0]) as Dir)).toEqual([0, 1, 2].map((m) => copyName(at(m))));
});
