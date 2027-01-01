// ZIP archives: packages, stems and compressed scores. Sound is written as it is, because it hardly gets
// smaller, and read one at a time, so a large archive never has to fit in memory.
//
// Reading expects the worst: archives come from other people.
import { crc32 } from './crc32';

/** Beyond this, ZIP needs an extension that some programs cannot open, and browsers cannot hold the file. */
export const ARCHIVE_MAX = 2 ** 31 - 1;
const CHUNK = 4 * 2 ** 20;
const MAX_NAME = 300;

const gb = (n: number) => `${(n / 2 ** 30).toFixed(1)} GB`;
export const tooLargeMessage = (size: number) => `This would make a file of ${gb(size)}. Files are limited to 2 GB.`;
const aborted = () => new DOMException('Cancelled', 'AbortError');
/** Give the page a turn. */
const breathe = () => new Promise<void>((r) => { setTimeout(r); });

/** Go through a file a piece at a time. */
export async function eachPiece(data: Blob, piece: (bytes: Uint8Array<ArrayBuffer>) => void, signal?: AbortSignal): Promise<void> {
  for (let at = 0; at < data.size; at += CHUNK) {
    if (signal?.aborted) throw aborted();
    piece(new Uint8Array(await data.slice(at, at + CHUNK).arrayBuffer()));
    if (data.size > CHUNK) await breathe();
  }
}

/** Is this a name that stays inside the folder it is unpacked into? */
export function safePath(name: string): boolean {
  // eslint-disable-next-line no-control-regex
  if (!name || name.length > MAX_NAME || /[\u0000-\u001f\\:]/.test(name) || name.startsWith('/')) return false;
  return name.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/** A file in an archive has an ending like any other. Only the formats that ask for a file called "mimetype" are an exception. */
export type EntryName = `${string}.${string}` | 'mimetype';
interface Written { name: Uint8Array<ArrayBuffer>; crc: number; size: number; packed: number; method: 0 | 8; at: number }
/** Text gets much smaller. Null in browsers that cannot do it. */
const deflated = async (data: Blob): Promise<Blob | null> => {
  try { return await new Response(data.stream().pipeThrough(new CompressionStream('deflate-raw'))).blob(); } catch { return null; }
};

/** Builds an archive by adding one file after another. Parts are kept as blobs, which browsers move to disk. */
export class ArchiveWriter {
  private parts: BlobPart[] = [];
  private files: Written[] = [];
  private names = new Set<string>();
  private at = 0;
  private stamp: [number, number];
  constructor(date = new Date()) {
    const year = Math.min(127, Math.max(0, date.getFullYear() - 1980));
    this.stamp = [(date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1), (year << 9) | ((date.getMonth() + 1) << 5) | date.getDate()];
  }

  /** With `squeeze` it is compressed where the browser can do that, and otherwise stored like the rest. */
  async add(name: EntryName, data: Blob | Uint8Array<ArrayBuffer> | string, signal?: AbortSignal, squeeze = false): Promise<void> {
    if (!safePath(name) || this.names.has(name)) throw new Error(`The archive cannot hold a file called "${name}".`);
    if (this.files.length >= 65_000) throw new Error('There are too many files for one archive.');
    const blob = data instanceof Blob ? data : new Blob([data]), small = squeeze ? await deflated(blob) : null, body = small ?? blob;
    const encoded = new TextEncoder().encode(name);
    const total = this.at + 30 + encoded.length + body.size;
    if (total > ARCHIVE_MAX) throw new Error(tooLargeMessage(total));
    let crc = 0;
    await eachPiece(blob, (b) => { crc = crc32(b, crc); }, signal);
    this.names.add(name);
    const file: Written = { name: encoded, crc, size: blob.size, packed: body.size, method: small ? 8 : 0, at: this.at };
    this.files.push(file);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    this.describe(h, 4, file);
    this.parts.push(h.buffer, encoded, body);
    this.at = total;
  }

  /** The fields that an entry and its line in the directory have in common. */
  private describe(h: DataView, at: number, f: Written) {
    h.setUint16(at, 20, true);
    // Names are UTF-8.
    h.setUint16(at + 2, 0x0800, true);
    h.setUint16(at + 4, f.method, true);
    h.setUint16(at + 6, this.stamp[0], true); h.setUint16(at + 8, this.stamp[1], true);
    h.setUint32(at + 10, f.crc, true); h.setUint32(at + 14, f.packed, true); h.setUint32(at + 18, f.size, true);
    h.setUint16(at + 22, f.name.length, true);
  }

  finish(type = 'application/zip'): Blob {
    const from = this.at;
    let size = 0;
    const directory: BlobPart[] = [];
    for (const f of this.files) {
      const h = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x02014b50, true); h.setUint16(4, 20, true);
      this.describe(h, 6, f);
      h.setUint32(42, f.at, true);
      directory.push(h.buffer, f.name);
      size += 46 + f.name.length;
    }
    if (from + size + 22 > ARCHIVE_MAX) throw new Error(tooLargeMessage(from + size));
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.files.length, true); end.setUint16(10, this.files.length, true);
    end.setUint32(12, size, true); end.setUint32(16, from, true);
    return new Blob([...this.parts, ...directory, end.buffer], { type });
  }
}

// ---------- reading ----------

export interface ArchiveEntry { name: string; size: number; packed: number; method: number; crc: number; at: number }
export interface ArchiveLimits { entries: number; /** Bytes of everything once unpacked. */ total: number }

const DAMAGED = 'This file is damaged or was cut short, so it cannot be opened.';
const HOSTILE = 'This file is not put together in a way that can be trusted, so it was not opened.';
const LOCKED = 'This file is locked with a password. Unpack it first, then choose the files in it.';

function oldName(letters: Uint8Array<ArrayBuffer>): string {
  try { return new TextDecoder('shift_jis', { fatal: true }).decode(letters); } catch { return new TextDecoder('windows-1252').decode(letters); }
}

/** List what is in an archive, and refuse one that is damaged, oversized or tries to trick whoever unpacks it. */
export async function openArchive(file: Blob, limits: ArchiveLimits): Promise<Map<string, ArchiveEntry>> {
  if (file.size > ARCHIVE_MAX) throw new Error(`This file is ${gb(file.size)}. Files above 2 GB cannot be opened.`);
  const from = Math.max(0, file.size - 65_557);
  const end = new DataView(await file.slice(from).arrayBuffer());
  let e = end.byteLength - 22;
  while (e >= 0 && end.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error(DAMAGED);
  const count = end.getUint16(e + 10, true), size = end.getUint32(e + 12, true), start = end.getUint32(e + 16, true);
  if (count > limits.entries) throw new Error(`This file holds ${count} files, more than can be opened at once.`);
  if (start + size > from + e) throw new Error(DAMAGED);
  const d = new DataView(await file.slice(start, start + size).arrayBuffer());
  const out = new Map<string, ArchiveEntry>(), spans: [number, number][] = [];
  const text = new TextDecoder('utf-8', { fatal: true });
  let at = 0, total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > d.byteLength || d.getUint32(at, true) !== 0x02014b50) throw new Error(DAMAGED);
    const flags = d.getUint16(at + 8, true), nameLength = d.getUint16(at + 28, true), next = at + 46 + nameLength + d.getUint16(at + 30, true) + d.getUint16(at + 32, true);
    if (next > d.byteLength) throw new Error(DAMAGED);
    let name: string;
    const letters = new Uint8Array(d.buffer, at + 46, nameLength);
    // Older programs write names in the alphabet of their computer, and do not say which.
    try { name = text.decode(letters); } catch { if (flags & 0x0800) throw new Error(HOSTILE); name = oldName(letters); }
    const entry: ArchiveEntry = { name, method: d.getUint16(at + 10, true), crc: d.getUint32(at + 16, true), packed: d.getUint32(at + 20, true), size: d.getUint32(at + 24, true), at: d.getUint32(at + 42, true) };
    at = next;
    if (name.endsWith('/') && !entry.size && safePath(name.slice(0, -1))) continue;
    if (flags & 1) throw new Error(LOCKED);
    // Packed in a way browsers cannot read, twice the same name, or a name that leads out of the folder.
    if ((entry.method !== 0 && entry.method !== 8) || (entry.method === 0 && entry.size !== entry.packed) || !safePath(name) || out.has(name)) throw new Error(HOSTILE);
    if (entry.at + 30 + entry.packed > start) throw new Error(DAMAGED);
    total += entry.size;
    if (total > limits.total) throw new Error(`Unpacked, this file would take more than ${gb(limits.total)}, so it was not opened.`);
    spans.push([entry.at, entry.at + 30 + entry.packed]);
    out.set(name, entry);
  }
  // Entries that share their bytes let a small file unpack to an enormous one.
  spans.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i++) if (spans[i][0] < spans[i - 1][1]) throw new Error(HOSTILE);
  return out;
}

/** Read one file. Null when its contents are not what they were when the archive was made. */
export async function readEntry(file: Blob, e: ArchiveEntry, limit: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer> | null> {
  if (e.size > limit) throw new Error(`"${e.name}" in this file is too large.`);
  const h = new DataView(await file.slice(e.at, e.at + 30).arrayBuffer());
  if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) return null;
  const from = e.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), packed = file.slice(from, from + e.packed);
  if (packed.size !== e.packed) return null;
  const out = new Uint8Array(e.size);
  let at = 0, crc = 0;
  const take = (b: Uint8Array) => { if (at + b.length > out.length) throw new RangeError('more than it said'); out.set(b, at); at += b.length; crc = crc32(b, crc); };
  if (e.method === 0) await eachPiece(packed, take, signal);
  else {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open compressed packages. Update it and try again.');
    const reader = packed.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    try {
      for (;;) {
        if (signal?.aborted) throw aborted();
        const { done, value } = await reader.read();
        if (done) break;
        take(value);
      }
    } catch (err) {
      void reader.cancel().catch(() => { /* it has failed already */ });
      if ((err as Error)?.name === 'AbortError') throw err;
      return null;
    }
  }
  return at === out.length && crc === e.crc ? out : null;
}
