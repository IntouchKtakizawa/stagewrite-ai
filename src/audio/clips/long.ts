// Long recordings that are read from the disk while they play. Five minutes of stereo take 115 MB once
// they are decoded, so a song with many of them does not fit in the memory of a page. Such a file is decoded once, cut
// into pieces of a few seconds and put into a database of its own. Playback then holds only the pieces
// around the playhead. The database is a cache: everything in it can be made again from the file.

export const PIECE_SECONDS = 8;
/** Bytes of pieces to hold on to, for all long recordings together. Enough for a loop on many tracks. */
const HELD = 128 * 2 ** 20;
/** Pieces that nobody used for this long are thrown away. */
const OLD_MS = 24 * 60 * 60 * 1000;

interface About { length: number; channels: number; used: number }
export interface LongSound {
  long: true;
  /** Of the whole recording. */
  duration: number;
  length: number;
  rate: number;
  /** Samples in one piece. */
  size: number;
  /** The piece if it is here now. */
  at(k: number): AudioBuffer | undefined;
  /** Null when the cache lost it. */
  load(k: number): Promise<AudioBuffer | null>;
}
export const isLong = (b: AudioBuffer | LongSound): b is LongSound => 'long' in b;

// ---------- the database ----------

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((ok, no) => {
    const req = indexedDB.open('stagewrite-pieces', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('about'); req.result.createObjectStore('pieces'); };
    req.onsuccess = () => { const db = req.result; db.onversionchange = () => { db.close(); opening = null; }; db.onclose = () => { opening = null; }; ok(db); };
    req.onerror = () => no(req.error ?? new Error('No database'));
    req.onblocked = () => no(new Error('The database is blocked'));
  }).catch((e: unknown) => { opening = null; throw e; });
  return opening;
}
async function run<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | null): Promise<T | undefined> {
  const tx = (await open()).transaction(['about', 'pieces'], mode);
  return new Promise((ok, no) => {
    const r = work(tx);
    tx.oncomplete = () => ok(r?.result);
    tx.onabort = tx.onerror = () => no(tx.error ?? new Error('The pieces could not be stored'));
  });
}
const nameOf = (asset: string, rate: number) => `${asset}|${rate}`;
const all = (name: string) => IDBKeyRange.bound([name, 0], [name, Infinity]);
const drop = (name: string) => run('readwrite', (tx) => { tx.objectStore('about').delete(name); tx.objectStore('pieces').delete(all(name)); return null; });

/** Throw away what songs that are not open left behind. */
async function tidy(keep: ReadonlySet<string>) {
  const names = await run('readonly', (tx) => tx.objectStore('about').getAllKeys());
  for (const name of (names ?? []).map(String)) {
    if (keep.has(name)) continue;
    const about = await run('readonly', (tx) => tx.objectStore('about').get(name) as IDBRequest<About | undefined>);
    if (!about || Date.now() - about.used > OLD_MS) await drop(name);
  }
}

/** The same when a song is opened, so that pieces do not take room from recordings for good. Makes no database where there is none. */
export async function tidyLong() {
  try { if ((await indexedDB.databases()).some((d) => d.name === 'stagewrite-pieces')) await tidy(new Set(sounds.keys())); } catch { /* another time */ }
}

// ---------- pieces in memory ----------

const held = new Map<string, AudioBuffer>(), coming = new Map<string, Promise<AudioBuffer | null>>();
const bytes = (b: AudioBuffer) => b.length * b.numberOfChannels * 4;
export const longBytes = () => { let n = 0; for (const b of held.values()) n += bytes(b); return n; };
function hold(key: string, b: AudioBuffer) {
  held.delete(key); held.set(key, b);
  let total = longBytes();
  for (const [k, x] of held) { if (total <= HELD || k === key) break; held.delete(k); total -= bytes(x); }
}
const sounds = new Map<string, LongSound>(), making = new Map<string, Promise<LongSound | null>>();

function sound(name: string, rate: number, about: About): LongSound {
  const size = PIECE_SECONDS * rate;
  return {
    long: true, length: about.length, duration: about.length / rate, rate, size,
    at(k) { const key = `${name}|${k}`, b = held.get(key); if (b) { held.delete(key); held.set(key, b); } return b; },
    load(k) {
      const key = `${name}|${k}`, hit = held.get(key);
      if (hit) return Promise.resolve(hit);
      let p = coming.get(key);
      if (!p) {
        p = run('readonly', (tx) => tx.objectStore('pieces').get([name, k]) as IDBRequest<Float32Array<ArrayBuffer>[] | undefined>).then((ch) => {
          // Cleared by the browser or by another tab. It is made again the next time the song starts.
          if (!ch?.length) { sounds.delete(name); return null; }
          const b = new AudioBuffer({ numberOfChannels: ch.length, length: ch[0].length, sampleRate: rate });
          ch.forEach((x, c) => b.copyToChannel(x, c));
          if (sounds.has(name)) hold(key, b);
          return b;
        }, () => null).finally(() => coming.delete(key));
        coming.set(key, p);
      }
      return p;
    },
  };
}

export const readyLong = (asset: string, rate: number) => sounds.get(nameOf(asset, rate));
/** Get a long recording ready to be read from the disk. Null when that cannot be done here, or the file is not on this device. */
export function loadLong(asset: string, rate: number, decoded: () => Promise<AudioBuffer | null>): Promise<LongSound | null> {
  const name = nameOf(asset, rate), have = sounds.get(name);
  if (have) return Promise.resolve(have);
  let p = making.get(name);
  if (!p) making.set(name, p = cut(name, rate, decoded).finally(() => making.delete(name)));
  return p;
}
async function cut(name: string, rate: number, decoded: () => Promise<AudioBuffer | null>): Promise<LongSound | null> {
  try {
    let about = await run('readonly', (tx) => tx.objectStore('about').get(name) as IDBRequest<About | undefined>);
    if (about) { const now = { ...about, used: Date.now() }; await run('readwrite', (tx) => tx.objectStore('about').put(now, name)); }
    else {
      await tidy(new Set([...sounds.keys(), name])).catch(() => { /* there may still be room */ });
      const b = await decoded();
      if (!b) return null;
      const size = PIECE_SECONDS * rate, channels = Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, c) => b.getChannelData(c));
      for (let k = 0; k * size < b.length; k++) await run('readwrite', (tx) => tx.objectStore('pieces').put(channels.map((x) => x.slice(k * size, (k + 1) * size)), [name, k]));
      // Written last: without it the pieces count for nothing.
      about = { length: b.length, channels: channels.length, used: Date.now() };
      const done = about;
      await run('readwrite', (tx) => tx.objectStore('about').put(done, name));
    }
    const s = sound(name, rate, about);
    sounds.set(name, s);
    return s;
  } catch {
    // No database, or no room in it. The caller holds the whole recording in memory instead.
    void drop(name).catch(() => { /* nothing was written */ });
    return null;
  }
}
/** Let go of what is in memory. `gone` is a file that was deleted, whose pieces go too. */
export function forgetLong(gone?: string) {
  const mine = (key: string) => gone === undefined || key.startsWith(`${gone}|`);
  for (const map of [held, sounds]) for (const key of map.keys()) if (mine(key)) map.delete(key);
  if (gone !== undefined && opening) for (const rate of [44100, 48000, 88200, 96000]) void drop(nameOf(gone, rate)).catch(() => { /* thrown away later */ });
}
