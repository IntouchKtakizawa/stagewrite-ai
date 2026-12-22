// A small promise wrapper over IndexedDB, with an in-memory stand-in for when there is none.
// Failures carry a reason, because "storage is full" and "another tab was updated" need
// different advice.

export type StoreName = 'songs' | 'snapshots' | 'meta';
const DB_NAME = 'stagewrite3';
const DB_VERSION = 1;
const STORES: StoreName[] = ['songs', 'snapshots', 'meta'];
/** How long to wait for other tabs to let go of the database before starting without it. */
const OPEN_TIMEOUT_MS = 6000;

/**
 * none: this browser has no database, or blocks it. blocked: another tab is holding it.
 * outdated: a newer StageWrite has taken it over. unreadable: it opened but could not be read.
 * full: no room. closed: the browser dropped the connection. failed: anything else.
 */
export type StorageProblem = 'none' | 'blocked' | 'outdated' | 'unreadable' | 'full' | 'closed' | 'failed';

export class StorageError extends Error {
  problem: StorageProblem;
  constructor(problem: StorageProblem, cause?: unknown) {
    super(`Storage: ${problem}`, { cause });
    this.name = 'StorageError';
    this.problem = problem;
  }
}

export interface Row { key: string; value: unknown }
/** Decide what to write from what is stored now. `undefined` leaves the record alone, `null` deletes it. */
export type Decide = (current: unknown) => unknown;
export interface Change { store: StoreName; key: string; decide: Decide }

export interface Db {
  /** False when nothing is written to disk. */
  persistent: boolean;
  /** Why there is no disk behind this database, if there is none. */
  problem: StorageProblem | null;
  /** Every record, or only those whose key starts with `prefix`. */
  all(store: StoreName, prefix?: string): Promise<Row[]>;
  keys(store: StoreName, prefix?: string): Promise<string[]>;
  get(store: StoreName, key: string): Promise<unknown>;
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  remove(store: StoreName, key: string): Promise<void>;
  /**
   * Read and write several records as one step that no other tab can come between. If any part
   * fails, none of it is kept.
   */
  change(changes: Change[]): Promise<void>;
}

export function memoryDb(problem: StorageProblem | null = 'none'): Db {
  const stores = Object.fromEntries(STORES.map((s) => [s, new Map<string, unknown>()])) as Record<StoreName, Map<string, unknown>>;
  const pick = (s: StoreName, prefix = '') => [...stores[s]].filter(([k]) => k.startsWith(prefix));
  const change = async (changes: Change[]) => {
    for (const { store, key, decide } of changes) {
      const next = decide(stores[store].get(key));
      if (next === null) stores[store].delete(key); else if (next !== undefined) stores[store].set(key, structuredClone(next));
    }
  };
  return {
    persistent: false,
    problem,
    all: async (s, prefix) => pick(s, prefix).map(([key, value]) => ({ key, value })),
    keys: async (s, prefix) => pick(s, prefix).map(([key]) => key),
    get: async (s, k) => stores[s].get(k),
    put: (store, key, value) => change([{ store, key, decide: () => value }]),
    remove: (store, key) => change([{ store, key, decide: () => null }]),
    change,
  };
}

const done = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const nameOf = (e: unknown) => (e as { name?: string } | null)?.name;
const reason = (e: unknown): StorageProblem => (nameOf(e) === 'QuotaExceededError' ? 'full' : nameOf(e) === 'InvalidStateError' ? 'closed' : 'failed');

function connect(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    let settled = false;
    const finish = (fn: () => void) => { if (!settled) { settled = true; clearTimeout(timer); fn(); } };
    const timer = setTimeout(() => finish(() => no(new StorageError('blocked'))), OPEN_TIMEOUT_MS);
    let req: IDBOpenDBRequest;
    try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { finish(() => no(new StorageError('none', e))); return; }
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    // A tab that gives up must not hold the database open for the others.
    req.onsuccess = () => { if (settled) req.result.close(); else finish(() => ok(req.result)); };
    req.onerror = () => finish(() => no(new StorageError(nameOf(req.error) === 'VersionError' ? 'outdated' : 'none', req.error)));
  });
}

const range = (prefix?: string) => (prefix ? IDBKeyRange.bound(prefix, `${prefix}\uffff`) : null);

export async function openDb(): Promise<Db> {
  // Some browsers throw, or answer null, when storage is switched off.
  try { if (typeof indexedDB === 'undefined' || !indexedDB) return memoryDb(); } catch { return memoryDb(); }
  let db: IDBDatabase;
  /** A newer version took over: this tab must not open the database again. */
  let outdated = false;
  const adopt = (d: IDBDatabase) => {
    db = d;
    d.onversionchange = (e) => {
      // Let a newer version in another tab upgrade instead of blocking it. A null version is a deletion.
      if (e.newVersion !== null) outdated = true;
      d.close();
    };
  };
  try { adopt(await connect()); } catch (e) { return memoryDb(e instanceof StorageError ? e.problem : 'none'); }

  /** Run a transaction, opening the database again once if the browser had dropped it. */
  const run = async <T,>(mode: IDBTransactionMode, stores: StoreName[], work: (tx: IDBTransaction) => T | Promise<T>): Promise<T> => {
    const begin = () => db.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    let tx: IDBTransaction;
    try { tx = begin(); } catch (e) {
      if (outdated) throw new StorageError('outdated', e);
      if (nameOf(e) !== 'InvalidStateError') throw new StorageError(reason(e), e);
      adopt(await connect());
      tx = begin();
    }
    return work(tx);
  };

  const change = (changes: Change[]) => run<void>('readwrite', [...new Set(changes.map((c) => c.store))], (tx) => new Promise<void>((ok, no) => {
    let thrown: unknown;
    tx.oncomplete = () => ok();
    tx.onabort = () => no(thrown ?? new StorageError(reason(tx.error), tx.error));
    for (const { store, key, decide } of changes) {
      const o = tx.objectStore(store);
      const r = o.get(key);
      r.onsuccess = () => {
        try {
          const next = decide(r.result);
          if (next === null) o.delete(key); else if (next !== undefined) o.put(next, key);
        } catch (e) { thrown = new StorageError(reason(e), e); tx.abort(); }
      };
    }
  }));

  return {
    persistent: true,
    problem: null,
    all: (s, prefix) => run('readonly', [s], async (tx) => {
      const o = tx.objectStore(s);
      const [keys, values] = await Promise.all([done(o.getAllKeys(range(prefix))), done(o.getAll(range(prefix)) as IDBRequest<unknown[]>)]);
      return keys.map((k, i) => ({ key: String(k), value: values[i] }));
    }),
    keys: (s, prefix) => run('readonly', [s], async (tx) => (await done(tx.objectStore(s).getAllKeys(range(prefix)))).map(String)),
    get: (s, k) => run('readonly', [s], (tx) => done(tx.objectStore(s).get(k) as IDBRequest<unknown>)),
    put: (store, key, value) => change([{ store, key, decide: () => value }]),
    remove: (store, key) => change([{ store, key, decide: () => null }]),
    change,
  };
}
