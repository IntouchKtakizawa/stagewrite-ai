import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newClip } from '../../state/daw';
import { newProject, newTrack } from '../../state/project';
import { parseProject, type Project } from '../../state/schema';
import { ArchiveWriter, openArchive, readEntry, safePath, type EntryName } from './archive';
import { crc32 } from './crc32';

const LIMITS = { entries: 50, total: 10_000_000 };
const bytesOf = (s: string) => new TextEncoder().encode(s);

describe('archives', () => {
  const make = async (files: [string, Blob | string][]) => { const z = new ArchiveWriter(); for (const [n, d] of files) await z.add(n as EntryName, d); return z.finish(); };
  /** The archive with some bytes of its directory, or of anything else, changed. */
  const broken = async (b: Blob, change: (v: DataView, directory: number) => void) => {
    const v = new DataView(await b.arrayBuffer());
    change(v, v.getUint32(v.byteLength - 6, true));
    return new Blob([v.buffer]);
  };

  it('have the checksum everybody else computes', () => {
    expect(crc32(bytesOf('123456789'))).toBe(0xcbf43926);
    expect(crc32(bytesOf('6789'), crc32(bytesOf('12345')))).toBe(0xcbf43926);
  });
  it('come back as they were, names in any script included', async () => {
    const sound = Uint8Array.from({ length: 300_000 }, (_, i) => (i * 7) & 255);
    const zip = await make([['a.txt', 'hello'], ['audio/曲 é.wav', new Blob([sound])], ['empty', '']]);
    const all = await openArchive(zip, LIMITS);
    expect([...all.keys()]).toEqual(['a.txt', 'audio/曲 é.wav', 'empty']);
    expect(await readEntry(zip, all.get('audio/曲 é.wav')!, 1e6)).toEqual(sound);
    expect((await readEntry(zip, all.get('empty')!, 10))!.length).toBe(0);
    // Sound is stored as it is, so the size holds no surprise.
    expect(zip.size).toBeLessThan(sound.length + 600);
  });
  it('notice a single changed byte', async () => {
    const zip = await make([['x', 'some contents']]), bad = await broken(zip, (v) => v.setUint8(35, v.getUint8(35) ^ 1));
    expect(await readEntry(bad, (await openArchive(bad, LIMITS)).get('x')!, 1000)).toBeNull();
  });
  it('refuse names that lead somewhere else', async () => {
    for (const n of ['../x', '/etc/passwd', 'a/../../b', 'C:\\x', 'a\\b', 'a//b', './a', '', 'a\0b']) expect(safePath(n), JSON.stringify(n)).toBe(false);
    for (const n of ['a', 'audio/a.wav', 'a..b', '01 Song - Bass.wav']) expect(safePath(n), n).toBe(true);
    const evil = await broken(await make([['abcd', 'x']]), (v, d) => { [...'../d'].forEach((c, i) => v.setUint8(d + 46 + i, c.charCodeAt(0))); });
    const all = await openArchive(evil, LIMITS).catch(() => null);
    expect(all?.has('../d') ?? false).toBe(false);
  });
  it('refuse absurd counts and sizes before reading anything', async () => {
    const many = await make(Array.from({ length: 60 }, (_, i): [string, string] => [`f${i}`, 'x']));
    await expect(openArchive(many, LIMITS)).rejects.toThrow();
    // A directory that claims a gigabyte behind a few bytes.
    const bomb = await broken(await make([['x', 'xxxx']]), (v, d) => { v.setUint16(d + 10, 8, true); v.setUint32(d + 24, 2 ** 30, true); });
    await expect(openArchive(bomb, LIMITS)).rejects.toThrow();
  });
  it('stop unpacking at the size that was promised', async () => {
    const zeros = new Blob([new Uint8Array(5_000_000)]);
    const packed = new Uint8Array(await new Response(zeros.stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const zip = await broken(await make([['x', new Blob([packed])]]), (v, d) => { v.setUint16(d + 10, 8, true); v.setUint32(d + 24, 1000, true); v.setUint16(8, 8, true); });
    expect(await openArchive(zip, LIMITS).then((a) => readEntry(zip, a.get('x')!, 1000), () => null)).toBeNull();
  });
  it('are refused beyond 2 GB, before anything is read', async () => {
    class Huge extends Blob { override get size() { return 2 ** 31; } override slice(): Blob { throw new Error('read'); } }
    await expect(new ArchiveWriter().add('x.wav', new Huge())).rejects.toThrow('limited to 2 GB');
  });
  it('are nothing at all when they are not archives', async () => {
    for (const junk of ['', 'PK', 'PK\x03\x04junk', 'x'.repeat(70_000)]) await expect(openArchive(new Blob([junk]), LIMITS), junk.slice(0, 8)).rejects.toThrow();
  });
});

/** A little WAV file. */
const wav = (seed: number) => { const b = new Uint8Array(2044); b.set(bytesOf('RIFF')); b.set(bytesOf('WAVEfmt '), 8); for (let i = 44; i < b.length; i++) b[i] = (i * seed) & 255; return b.buffer; };
const about = (name: string) => ({ name, type: 'audio/wav', seconds: 1, sampleRate: 48000, channels: 1, source: 'recording' as const });

describe('packages', () => {
  /** A device with nothing on it. Modules are read afresh, since they remember their database. */
  const device = async () => {
    vi.resetModules();
    vi.stubGlobal('indexedDB', new IDBFactory());
    return { ...(await import('../../state/assets')), ...(await import('./package')), ...(await import('../projects/missing')) };
  };
  type Device = Awaited<ReturnType<typeof device>>;
  let one: Device, song: Project, ids: string[];
  beforeEach(async () => {
    one = await device();
    ids = [(await one.putAsset(wav(3), about('Voice.wav'))).id, (await one.putAsset(wav(5), about('Guitar.wav'))).id];
    const track = { ...newTrack('piano', 'Voice'), id: 'voice', kind: 'audio' as const };
    song = parseProject({ ...newProject(), id: 'song', name: 'Packed', tracks: [track], clips: ids.map((asset, i) => newClip({ trackId: 'voice', name: `clip ${i}`, asset, start: i * 1920, length: 1 })), markers: [{ id: 'm', tick: 960, name: 'Here' }], tempo: [{ id: 't', tick: 1920, bpm: 90 }] })!;
  });

  it('carry a song with every sound, and store nothing twice', async () => {
    const { blob, assets, missing } = await one.packSong(song);
    expect([assets, missing]).toEqual([2, []]);
    const two = await device(), shares: number[] = [];
    expect(await two.isPackage(blob)).toBe(true);
    const got = await two.readPackage(blob, { onProgress: (x) => shares.push(x) });
    expect([got.kind, got.damaged, got.missing, got.warnings]).toEqual(['song', [], [], []]);
    expect(shares.at(-1)).toBe(1);
    expect(got.songs[0]).toEqual(song);
    expect(await two.listAssets()).toEqual([]);
    await two.storeAssets(blob, got); await two.storeAssets(blob, got);
    expect((await two.listAssets()).map((a) => [a.id, a.name]).sort()).toEqual([[ids[0], 'Voice.wav'], [ids[1], 'Guitar.wav']].sort());
    expect(new Uint8Array((await two.assetBytes(ids[1]))!)).toEqual(new Uint8Array(wav(5)));
    expect((await two.findMissing(got.songs[0])).files).toEqual([]);
  });
  it('name what was missing when they were made', async () => {
    await one.deleteAssets([ids[1]]);
    const { blob, missing } = await one.packSong(song);
    expect(missing).toHaveLength(1);
    const got = await (await device()).readPackage(blob);
    expect(got.missing).toEqual(missing);
    expect(got.warnings.join()).toContain('not in the package');
  });
  it('leave out a file whose contents are not what the manifest says', async () => {
    const { blob } = await one.packSong(song), b = new Uint8Array(await blob.arrayBuffer());
    const at = new TextDecoder('latin1').decode(b).indexOf('WAVEfmt ');
    b[at + 500] ^= 255;
    const two = await device(), got = await two.readPackage(new Blob([b]));
    expect([got.assets.length, got.damaged]).toEqual([1, ['Voice.wav']]);
    await two.storeAssets(new Blob([b]), got);
    expect(await two.listAssets()).toHaveLength(1);
  });
  it('are not believed: ids come from contents, and other things are not sound', async () => {
    const { blob } = await one.packSong(song), two = await device(), entries = await openArchive(blob, LIMITS);
    const read = async (n: string) => (await readEntry(blob, entries.get(n)!, 1e7))!;
    const rebuild = async (change: (m: { assets: { id: string; file: string; sha256: string; size: number }[]; version: number }) => void, sound?: Uint8Array<ArrayBuffer>) => {
      const m = JSON.parse(new TextDecoder().decode(await read('manifest.json'))); change(m);
      const z = new ArchiveWriter();
      for (const n of entries.keys()) if (n !== 'manifest.json') await z.add(n as EntryName, new Blob([sound && n === m.assets[0].file ? sound : await read(n)]));
      await z.add('manifest.json', JSON.stringify(m));
      return z.finish();
    };
    // Somebody else's id on this sound: it must not take the place of the file that really has it.
    const liar = await rebuild((m) => { m.assets[0].id = 'f'.repeat(32); }), map = await two.storeAssets(liar, await two.readPackage(liar));
    expect([...map]).toEqual([['f'.repeat(32), ids[0]]]);
    const script = bytesOf('<script>alert(1)</script>'), wrong = await rebuild((m) => { m.assets[0].sha256 = ''; m.assets[0].size = script.length; }, script);
    expect((await two.readPackage(wrong)).damaged).toEqual(['Voice.wav']);
    await expect(two.readPackage(await rebuild((m) => { m.version = 99; }))).rejects.toThrow('newer');
    await expect(two.readPackage(new Blob(['PK\x05\x06' + '\0'.repeat(18)]))).rejects.toThrow('not a StageWrite package');
    expect(await two.isPackage(new Blob(['hello']))).toBe(false);
  });
  it('can be cancelled, on the way out and on the way in', async () => {
    const stop = AbortSignal.abort();
    await expect(one.packSong(song, { signal: stop })).rejects.toMatchObject({ name: 'AbortError' });
    const { blob } = await one.packSong(song);
    await expect(one.readPackage(blob, { signal: stop })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
