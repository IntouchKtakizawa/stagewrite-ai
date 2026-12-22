// Reads one file out of a ZIP archive: enough for compressed MusicXML (.mxl).

const LIMIT = 64 * 1024 * 1024;
const DAMAGED = 'This .mxl file is damaged, so it cannot be opened.';

/** False in browsers without raw DEFLATE, where .mxl files are not offered. */
export const canUnzip: boolean = (() => { try { return typeof DecompressionStream !== 'undefined' && !!new DecompressionStream('deflate-raw'); } catch { return false; } })();

interface Entry { name: string; method: number; at: number; size: number }

function entries(b: Uint8Array): Entry[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // The directory is found from the end of the file, before a comment of up to 64 KB.
  let end = b.length - 22;
  while (end >= 0 && end > b.length - 65_600 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error(DAMAGED);
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const out: Entry[] = [];
  for (let i = 0; i < count; i++) {
    if (at + 46 > b.length || v.getUint32(at, true) !== 0x02014b50) throw new Error(DAMAGED);
    const nameLength = v.getUint16(at + 28, true);
    out.push({ name: new TextDecoder().decode(b.subarray(at + 46, at + 46 + nameLength)), method: v.getUint16(at + 10, true), size: v.getUint32(at + 20, true), at: v.getUint32(at + 42, true) });
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}

async function read(b: Uint8Array, e: Entry): Promise<Uint8Array> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (e.at + 30 > b.length || v.getUint32(e.at, true) !== 0x04034b50) throw new Error(DAMAGED);
  const from = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true);
  if (from + e.size > b.length) throw new Error(DAMAGED);
  const data = b.slice(from, from + e.size);
  if (e.method === 0) return data;
  if (e.method !== 8) throw new Error(DAMAGED);
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      // A tiny archive can unpack to gigabytes.
      if (size > LIMIT) { void reader.cancel(); throw new RangeError(); }
      parts.push(value as Uint8Array<ArrayBuffer>);
    }
  } catch (err) { throw new Error(err instanceof RangeError ? 'The score in this .mxl file is too large.' : DAMAGED); }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** Decode XML bytes in the encoding they start with. */
export function decodeXml(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  const declared = /encoding=["']([\w-]+)["']/.exec(String.fromCharCode(...b.subarray(0, 200)))?.[1];
  try { return new TextDecoder(declared ?? 'utf-8').decode(b); } catch { return new TextDecoder().decode(b); }
}

/** The score inside a compressed MusicXML file. */
export async function scoreFromMxl(b: Uint8Array): Promise<string> {
  const all = entries(b);
  const get = async (name: string) => { const e = all.find((x) => x.name === name); return e ? decodeXml(await read(b, e)) : null; };
  const container = await get('META-INF/container.xml');
  const listed = container && /<rootfile[^>]*full-path=["']([^"']+)["']/.exec(container)?.[1];
  const score = (listed && await get(listed)) || await get(all.find((x) => /\.(musicxml|xml)$/i.test(x.name) && !x.name.startsWith('META-INF/'))?.name ?? '');
  if (!score) throw new Error('This .mxl file has no score in it.');
  return score;
}
