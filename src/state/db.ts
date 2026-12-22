// A small promise wrapper over IndexedDB, with an in-memory stand-in when the browser has none
// (private windows in some browsers, tests).

export type StoreName = 'songs' | 'snapshots' | 'meta';
const DB_NAME = 'stagewrite3';
const DB_VERSION = 1;

export interface Db {
  /** False when nothing is written to disk. */
  persistent: boolean;
  all(store: StoreName): Promise<{ key: string; value: unknown }[]>;
  get(store: StoreName, key: string): Promise<unknown>;
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  remove(store: StoreName, key: string): Promise<void>;
}

export function memoryDb(): Db {
  const stores: Record<StoreName, Map<string, unknown>> = { songs: new Map(), snapshots: new Map(), meta: new Map() };
  return {
    persistent: false,
    all: async (s) => [...stores[s]].map(([key, value]) => ({ key, value })),
    get: async (s, k) => stores[s].get(k),
    put: async (s, k, v) => { stores[s].set(k, structuredClone(v)); },
    remove: async (s, k) => { stores[s].delete(k); },
  };
}

const done = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

export async function openDb(): Promise<Db> {
  if (typeof indexedDB === 'undefined') return memoryDb();
  let db: IDBDatabase;
  try {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const s of ['songs', 'snapshots', 'meta'] as const) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    db = await done(req);
  } catch { return memoryDb(); }
  // Let a newer version in another tab upgrade instead of blocking it.
  db.onversionchange = () => db.close();
  const write = (s: StoreName, fn: (o: IDBObjectStore) => void) => new Promise<void>((ok, no) => {
    const tx = db.transaction(s, 'readwrite');
    tx.oncomplete = () => ok();
    tx.onerror = () => no(tx.error);
    tx.onabort = () => no(tx.error);
    fn(tx.objectStore(s));
  });
  return {
    persistent: true,
    async all(s) {
      const o = db.transaction(s, 'readonly').objectStore(s);
      const [keys, values] = await Promise.all([done(o.getAllKeys()), done(o.getAll() as IDBRequest<unknown[]>)]);
      return keys.map((k, i) => ({ key: String(k), value: values[i] }));
    },
    get: (s, k) => done(db.transaction(s, 'readonly').objectStore(s).get(k) as IDBRequest<unknown>),
    put: (s, k, v) => write(s, (o) => { o.put(v, k); }),
    remove: (s, k) => write(s, (o) => { o.delete(k); }),
  };
}
