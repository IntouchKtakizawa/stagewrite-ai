// A song together with every sound it uses, in one file: `project.json`, the files under `audio/`, and
// `manifest.json`, which says what should be there so that anything missing or damaged can be named.
// The same kind of file also carries a backup of everything.
//
// Whatever comes in is checked: names, counts and sizes by `openArchive`, contents by their hashes, songs
// by `parseProject`. Files are stored under the id made from their contents, whatever the package says.
import { sizeLabel, audioType, roomFor } from './importAudioFiles';
import { ArchiveWriter, ARCHIVE_MAX, openArchive, readEntry, tooLargeMessage, type ArchiveEntry, type EntryName } from './archive';
import { FILE_KINDS } from './fileNames';
import { readSongsJson, songJson } from './songFiles';
import { assetBytes, audioKeys, getAsset, keepStorage, listAssets, missingAssets, putAsset, readAudio, writeAudio, type AssetInfo } from '../../state/assets';
import { assetsOf } from '../../state/daw';
import { withoutFreezes } from '../../state/freeze';
import { isObj, num, safeId, str, within, type Obj } from '../../state/parse';
import type { Project } from '../../state/schema';
import { relinkAssets, usesOf } from '../projects/missing';

export const PACKAGE_FORMAT = 'stagewrite-package';
export const PACKAGE_VERSION = 1;
export const { extension: PACKAGE_EXTENSION, mime: PACKAGE_TYPE } = FILE_KINDS.package;

const MAX_ENTRIES = 20_000;
/** Largest text file in a package, and largest sound. */
const MAX_JSON = 256 * 2 ** 20, MAX_AUDIO = 1024 * 2 ** 20;
const MAX_SOUND_ENTRY = 20_000;

type Kind = 'song' | 'library';
interface PackedAsset { id: string; name: string; type: string; size: number; /** 64 hex digits, or '' where the browser that made the package could not hash. */ sha256: string; seconds: number; sampleRate: number; channels: number; source: string; file: string }
/** An entry of My Sounds, as it is stored. */
interface PackedSound { key: string; value: Obj }
interface Manifest {
  format: typeof PACKAGE_FORMAT; version: number; app: string; created: string; kind: Kind; name: string;
  assets: PackedAsset[];
  /** Files the song uses that were not on the device when the package was made. */
  missing: { id: string; name: string }[];
  sounds: PackedSound[];
}

export interface Work { signal?: AbortSignal; /** 0..1 */ onProgress?: (share: number) => void }
const stopIf = (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); };
const appVersion = () => (typeof __APP_VERSION__ === 'undefined' ? '' : __APP_VERSION__);

async function sha256(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> {
  if (!globalThis.crypto?.subtle) return '';
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const ENDINGS: Record<string, string> = { 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/flac': 'flac', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/aiff': 'aiff', 'audio/mp4': 'm4a', 'audio/aac': 'aac' };
/** From the name only when it is one of a sound file: what follows the dot in "Take 1.2" is not. */
const endingOf = (a: Pick<AssetInfo, 'name' | 'type'>) => /\.(wave?|flac|mp3|m4a|mp4|aac|ogg|oga|opus|aiff?|aifc|webm|caf)$/i.exec(a.name)?.[1].toLowerCase() ?? ENDINGS[a.type] ?? 'bin';

// ---------- writing ----------

export interface PackageResult { blob: Blob; assets: number; /** Names of files that are not on this device, so the package lacks them. */ missing: string[] }

/** My Sounds that stand for one of these files. */
async function soundsFor(ids: ReadonlySet<string>): Promise<PackedSound[]> {
  const out: PackedSound[] = [];
  for (const key of await audioKeys('sounds')) {
    const value = await readAudio<unknown>('sounds', key);
    const text = isObj(value) ? JSON.stringify(value) : '';
    if (text && text.length < MAX_SOUND_ENTRY && [...ids].some((id) => key === id || text.includes(id))) out.push({ key, value: value as Obj });
  }
  return out;
}

async function pack(kind: Kind, name: string, json: string, wanted: readonly string[], missing: Manifest['missing'], { signal, onProgress }: Work): Promise<PackageResult> {
  const infos = (await Promise.all(wanted.map((id) => getAsset(id)))).filter((a): a is AssetInfo => !!a);
  const total = infos.reduce((n, a) => n + a.size, 0) + json.length;
  // Known before anything is read, so nobody waits for minutes to be told.
  if (total > ARCHIVE_MAX) throw new Error(tooLargeMessage(total));
  const zip = new ArchiveWriter(), assets: PackedAsset[] = [];
  await zip.add(kind === 'song' ? 'project.json' : 'library.json', json, signal);
  let done = 0;
  for (const [i, a] of infos.entries()) {
    stopIf(signal);
    const bytes = await assetBytes(a.id);
    if (!bytes) { missing.push({ id: a.id, name: a.name }); continue; }
    const file: EntryName = `audio/${/^[\w-]+$/.test(a.id) ? a.id : `file-${i + 1}`}.${endingOf(a)}`;
    await zip.add(file, new Blob([bytes]), signal);
    assets.push({ id: a.id, name: a.name, type: a.type, size: bytes.byteLength, sha256: await sha256(bytes), seconds: a.seconds, sampleRate: a.sampleRate, channels: a.channels, source: a.source, file });
    done += a.size;
    onProgress?.(done / Math.max(1, total));
  }
  const manifest: Manifest = { format: PACKAGE_FORMAT, version: PACKAGE_VERSION, app: appVersion(), created: new Date().toISOString(), kind, name, assets, missing, sounds: await soundsFor(new Set(assets.map((a) => a.id))) };
  await zip.add('manifest.json', JSON.stringify(manifest, null, 1), signal);
  stopIf(signal);
  onProgress?.(1);
  return { blob: zip.finish(PACKAGE_TYPE), assets: assets.length, missing: missing.map((m) => m.name) };
}

/** One song with everything it plays. */
export async function packSong(p: Project, work: Work = {}): Promise<PackageResult> {
  const used = [...assetsOf(withoutFreezes(p))], gone = new Set(await missingAssets(used));
  return pack('song', p.name, songJson(p), used.filter((id) => !gone.has(id)), [...gone].map((id) => ({ id, name: usesOf(p, id).name })), work);
}

/** Everything: the JSON of a full backup, and every sound file on this device whether a song uses it or not. */
export async function packLibrary(json: string, work: Work = {}): Promise<PackageResult> {
  const { songs } = readSongsJson(json, true);
  const have = new Set((await listAssets()).filter((a) => a.source !== 'freeze').map((a) => a.id)), missing = new Map<string, string>();
  const gone = new Set(await missingAssets(new Set([...have, ...songs.flatMap((s) => [...assetsOf(s)])])));
  for (const s of songs) for (const id of assetsOf(s)) if (gone.has(id)) missing.set(id, usesOf(s, id).name);
  return pack('library', 'Everything', json, [...have].filter((id) => !gone.has(id)), [...missing].map(([id, name]) => ({ id, name })), work);
}

// ---------- reading ----------

export interface PackageContents {
  kind: Kind;
  songs: Project[];
  /** Text of the backup inside a library package. */
  json: string;
  /** Sound files that arrived whole. */
  assets: { about: PackedAsset; entry: ArchiveEntry }[];
  /** Names of files that are damaged, or that the package lists but does not have. */
  damaged: string[];
  /** Names of files that were already missing when the package was made. */
  missing: string[];
  sounds: PackedSound[];
  warnings: string[];
  /** Bytes of sound. */
  size: number;
}

function parseAsset(x: unknown): PackedAsset | null {
  if (!isObj(x)) return null;
  const id = safeId(x.id), file = typeof x.file === 'string' ? x.file : '', size = num(x.size);
  if (!id || !file.startsWith('audio/') || size === undefined || size < 0) return null;
  const type = typeof x.type === 'string' && /^[\w.+-]{1,60}\/[\w.+*-]{1,60}$/.test(x.type) ? x.type : 'application/octet-stream';
  return {
    id, file, size, type, name: str(x.name, 120, 'Audio file'), sha256: typeof x.sha256 === 'string' && /^[0-9a-f]{64}$/.test(x.sha256) ? x.sha256 : '',
    seconds: within(x.seconds, 0, 360_000, 0), sampleRate: within(x.sampleRate, 1000, 768_000, 48000), channels: Math.round(within(x.channels, 1, 64, 2)), source: str(x.source, 20, 'package'),
  };
}
function parseSound(x: unknown): PackedSound | null {
  const key = isObj(x) ? safeId(x.key) : null, value = isObj(x) ? x.value : null;
  return key && isObj(value) && JSON.stringify(value).length < MAX_SOUND_ENTRY ? { key, value } : null;
}
const listNames = (names: readonly string[]) => (names.length > 6 ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more` : names.join(', '));

/** Does this archive claim to be a package? Cheap enough to ask of any ZIP. */
export async function isPackage(file: Blob): Promise<boolean> {
  try { return (await openArchive(file, { entries: MAX_ENTRIES, total: ARCHIVE_MAX })).has('manifest.json'); } catch { return false; }
}

/** Read a package and check every file in it. Nothing is stored. Throws an Error with a message for the user. */
export async function readPackage(file: Blob, { signal, onProgress }: Work = {}): Promise<PackageContents> {
  const entries = await openArchive(file, { entries: MAX_ENTRIES, total: ARCHIVE_MAX });
  const text = async (name: string) => {
    const e = entries.get(name);
    const b = e && await readEntry(file, e, MAX_JSON, signal);
    if (!b) throw new Error(e ? `This package is damaged: ${name} cannot be read.` : 'This is not a StageWrite package.');
    return new TextDecoder().decode(b);
  };
  let m: Obj;
  const written = await text('manifest.json');
  try { const x: unknown = JSON.parse(written); if (!isObj(x) || x.format !== PACKAGE_FORMAT) throw new Error(); m = x; } catch { throw new Error('This is not a StageWrite package.'); }
  if ((num(m.version) ?? 0) > PACKAGE_VERSION) throw new Error('This package was made by a newer StageWrite. Reload the page to update, then try again.');
  const kind: Kind = m.kind === 'library' ? 'library' : 'song';
  const json = await text(kind === 'song' ? 'project.json' : 'library.json');
  const { songs, warnings } = readSongsJson(json, kind === 'library');
  const listed = Array.isArray(m.assets) ? m.assets.slice(0, MAX_ENTRIES) : [];
  const unnamed = listed.length - listed.map(parseAsset).filter(Boolean).length;
  const wanted = listed.map(parseAsset).filter((a): a is PackedAsset => a !== null);
  const out: PackageContents = { kind, songs, json, assets: [], damaged: [], missing: [], sounds: [], warnings: [...warnings], size: 0 };
  const total = wanted.reduce((n, a) => n + a.size, 0);
  let done = 0;
  for (const about of wanted) {
    stopIf(signal);
    const entry = entries.get(about.file);
    const bytes = entry && entry.size === about.size ? await readEntry(file, entry, MAX_AUDIO, signal) : null;
    const hash = bytes && about.sha256 ? await sha256(bytes) : '';
    // Something that calls itself sound has to start like a sound file.
    const right = !!bytes && (!hash || hash === about.sha256) && (!about.type.startsWith('audio/') || audioType(bytes.subarray(0, 16)) !== null);
    if (right) { out.assets.push({ about, entry: entry! }); out.size += about.size; } else out.damaged.push(about.name);
    done += about.size;
    onProgress?.(done / Math.max(1, total));
  }
  // Whatever the package says or leaves out, what counts is what the songs need.
  const whole = new Set(out.assets.map((a) => a.about.id)), told = new Set(wanted.map((a) => a.id));
  const needed = new Map<string, string>();
  for (const s of songs) for (const id of assetsOf(s)) if (!whole.has(id) && !told.has(id)) needed.set(id, usesOf(s, id).name);
  // A file may be on this device already.
  for (const id of await missingAssets(needed.keys())) out.missing.push(needed.get(id)!);
  out.sounds = (Array.isArray(m.sounds) ? m.sounds.slice(0, MAX_ENTRIES) : []).map(parseSound).filter((s): s is PackedSound => s !== null && [...whole].some((id) => s.key === id || JSON.stringify(s.value).includes(id)));
  if (out.damaged.length) out.warnings.push(`${out.damaged.length === 1 ? 'One sound file is' : `${out.damaged.length} sound files are`} damaged and will be left out: ${listNames(out.damaged)}.`);
  if (unnamed) out.warnings.push(`${unnamed} ${unnamed === 1 ? 'entry' : 'entries'} of the package could not be read.`);
  if (out.missing.length) out.warnings.push(`${out.missing.length === 1 ? 'One sound file is' : `${out.missing.length} sound files are`} not in the package: ${listNames(out.missing)}. The clips stay in place, and you can put the files back later.`);
  return out;
}

/**
 * Store the sound files of a package. Files that are here already are not stored twice. Returns the ids
 * that turned out different from what the package said, for `relinkAssets`. When it is cancelled, the
 * files stored so far stay: another song may already use them. "Find unused files" lists them.
 */
export async function storeAssets(file: Blob, pack: PackageContents, { signal, onProgress }: Work = {}): Promise<Map<string, string>> {
  const gone = new Set(await missingAssets(pack.assets.map((a) => a.about.id)));
  const short = await roomFor(pack.assets.reduce((n, a) => n + (gone.has(a.about.id) ? a.about.size : 0), 0));
  if (short) throw new Error(short);
  const ids = new Map<string, string>();
  let done = 0;
  for (const { about, entry } of pack.assets) {
    stopIf(signal);
    const { name, type, seconds, sampleRate, channels } = about;
    const bytes = await readEntry(file, entry, MAX_AUDIO, signal);
    if (!bytes) throw new Error(`"${name}" could not be read again. The package may have been moved or changed.`);
    const info = await putAsset(bytes.buffer, { name, type, seconds, sampleRate, channels, source: 'package' });
    if (info.id !== about.id) ids.set(about.id, info.id);
    done += about.size;
    onProgress?.(done / Math.max(1, pack.size));
  }
  const taken = new Set(await audioKeys('sounds'));
  const rows = pack.sounds.map((s): ['sounds', string, unknown] => {
    let text = JSON.stringify(s.value);
    for (const [from, to] of ids) if (/^\w{16,80}$/.test(from)) text = text.replaceAll(from, to);
    return ['sounds', ids.get(s.key) ?? s.key, JSON.parse(text)];
  }).filter(([, key]) => !taken.has(key));
  if (rows.length) await writeAudio(rows);
  if (pack.assets.length) void keepStorage();
  return ids;
}

export const relinked = (songs: readonly Project[], ids: ReadonlyMap<string, string>) => (ids.size ? songs.map((s) => relinkAssets(s, ids)) : [...songs]);
export { sizeLabel };
