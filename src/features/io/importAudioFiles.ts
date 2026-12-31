// Taking in sound files, one after another. Used by the import dialog and the timeline.
import { importAudio } from '../../audio/clips/buffers';
import { keepStorage, storageRoom, type AssetInfo } from '../../state/assets';
import { StorageError } from '../../state/db';

export const AUDIO_EXTENSIONS = ['.wav', '.mp3', '.flac', '.aif', '.aiff', '.m4a', '.aac', '.ogg'];
export const AUDIO_ACCEPT = [...AUDIO_EXTENSIONS, 'audio/*'].join(',');

/** One file is held in memory as it is and once more as samples, so there has to be an end somewhere. */
export const AUDIO_FILE_MAX = 500 * 2 ** 20;
/** Left free, so songs can still be saved after a large import. */
const SPARE_ROOM = 20 * 2 ** 20;

export const sizeLabel = (bytes: number) => (bytes < 2 ** 20 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : bytes < 2 ** 30 ? `${(bytes / 2 ** 20).toFixed(1)} MB` : `${(bytes / 2 ** 30).toFixed(1)} GB`);

const TYPES: Record<string, string> = { wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac', aif: 'audio/aiff', aiff: 'audio/aiff', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg' };

/** The kind of sound in a file, by its first bytes. Null when they are not the start of a sound file. */
export function audioType(b: Uint8Array): string | null {
  const tag = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  if (tag(0) === 'RIFF' && tag(8) === 'WAVE') return 'audio/wav';
  if (tag(0) === 'fLaC') return 'audio/flac';
  if (tag(0) === 'OggS') return 'audio/ogg';
  if (tag(0) === 'FORM' && /^AIF[FC]$/.test(tag(8))) return 'audio/aiff';
  if (tag(4) === 'ftyp') return 'audio/mp4';
  if (tag(0).startsWith('ID3')) return 'audio/mpeg';
  // An ADTS or MPEG frame begins with eleven set bits. AAC has the layer bits at zero.
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return (b[1] & 0x06) === 0 ? 'audio/aac' : 'audio/mpeg';
  return null;
}

export const isAudioFile = (f: Pick<File, 'name' | 'type'>) => AUDIO_EXTENSIONS.some((e) => f.name.toLowerCase().endsWith(e)) || (f.type.startsWith('audio/') && !/midi/.test(f.type));

/** Why files of this size cannot be stored now, or null. */
export async function roomFor(bytes: number): Promise<string | null> {
  const room = await storageRoom();
  if (!room) return null;
  const left = Math.max(0, room.quota - room.used - SPARE_ROOM);
  return bytes > left ? `There is not enough room on this device: this needs ${sizeLabel(bytes)}, and there is room for ${sizeLabel(left)}. Free some space in Settings, under Storage.` : null;
}

/** A sentence for whoever chose the file. */
export function audioReason(e: unknown): string {
  if (e instanceof StorageError || (e as Error)?.name === 'QuotaExceededError') return (e as StorageError).problem === 'full' || (e as Error).name === 'QuotaExceededError' ? 'The storage on this device is full. Free some space in Settings, under Storage.' : 'The browser could not store it. Reload the page and try again.';
  if (e instanceof RangeError) return 'It is too long to open on this device.';
  return (e as Error)?.message || 'It could not be read.';
}

export interface AudioProgress { /** Files that are done. */ done: number; total: number; /** The one being read now. */ name: string }
export interface AudioImport { assets: AssetInfo[]; failed: { name: string; reason: string }[] }

/** Read, check and store sound files. A file that fails does not stop the others. */
export async function importAudioFiles(files: readonly File[], onProgress?: (p: AudioProgress) => void, signal?: AbortSignal): Promise<AudioImport> {
  const out: AudioImport = { assets: [], failed: [] };
  for (const [i, file] of files.entries()) {
    if (signal?.aborted) break;
    onProgress?.({ done: i, total: files.length, name: file.name });
    const fail = (reason: string) => { out.failed.push({ name: file.name, reason }); };
    if (!file.size) { fail('The file is empty.'); continue; }
    if (file.size > AUDIO_FILE_MAX) { fail(`It is ${sizeLabel(file.size)}. Files can have up to ${sizeLabel(AUDIO_FILE_MAX)}.`); continue; }
    try {
      const short = await roomFor(file.size);
      if (short) { fail(short); continue; }
      let bytes: ArrayBuffer;
      try { bytes = await file.arrayBuffer(); } catch { fail('It could not be read. It may have been moved or deleted.'); continue; }
      const type = audioType(new Uint8Array(bytes, 0, Math.min(16, bytes.byteLength))) ?? (file.type.startsWith('audio/') ? file.type : TYPES[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? 'audio/*');
      out.assets.push((await importAudio(bytes, file.name.slice(0, 120), type)).info);
    } catch (e) { fail(audioReason(e)); }
  }
  if (out.assets.length) void keepStorage();
  onProgress?.({ done: files.length, total: files.length, name: '' });
  return out;
}
