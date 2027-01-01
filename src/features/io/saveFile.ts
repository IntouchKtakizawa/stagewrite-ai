// Getting a finished file to the user: the share sheet on phones, a save dialog where the browser
// has one, and an ordinary download everywhere else.
import { download } from '../../audio/midi';

export interface FileKind { description: string; mime: string; extension: string }
export type SaveOutcome = 'saved' | 'shared' | 'downloaded' | 'cancelled';

interface Writable { write(data: Blob): Promise<void>; close(): Promise<void> }
interface FileHandle { createWritable(): Promise<Writable>; remove?(): Promise<void> }
type PickerWindow = Window & { showSaveFilePicker?: (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileHandle> };

const isAbort = (e: unknown) => (e as Error | null)?.name === 'AbortError';

/** Phones and tablets share files; a mouse means there is a folder to save into. */
export function sharesFiles(name: string, kind: FileKind): boolean {
  if (typeof navigator === 'undefined' || !navigator.canShare || !matchMedia('(pointer: coarse)').matches) return false;
  try { return navigator.canShare({ files: [new File([''], name, { type: kind.mime })] }); } catch { return false; }
}

export interface Destination {
  write(data: Blob): Promise<SaveOutcome>;
  /** The work was cancelled or failed: do not leave behind the empty file the save dialog made. */
  discard(): Promise<void>;
}

/**
 * Ask where the file should go. Call it straight from a click, before any slow work: browsers only
 * show the dialog right after one. Null when the user backs out.
 */
export async function chooseDestination(name: string, kind: FileKind): Promise<Destination | null> {
  const picker = (window as PickerWindow).showSaveFilePicker;
  if (picker) {
    try {
      const handle = await picker.call(window, { suggestedName: name, types: [{ description: kind.description, accept: { [kind.mime]: [kind.extension] } }] });
      return {
        async write(data) { const w = await handle.createWritable(); await w.write(data); await w.close(); return 'saved'; },
        async discard() { try { await handle.remove?.(); } catch { /* An empty file is all that is left. */ } },
      };
    } catch (e) {
      if (isAbort(e)) return null;
      // Not allowed here, for instance inside a frame: download instead.
    }
  }
  return toDownloads(name, kind);
}

/** Straight into the folder for downloads, without a question. */
export const toDownloads = (name: string, kind: FileKind): Destination => ({
  write(data) { download(data, name, kind.mime); return Promise.resolve('downloaded'); },
  discard: () => Promise.resolve(),
});

/** Open the share sheet. Must run straight from a click. Falls back to a download. */
export async function shareFile(data: Blob, name: string, kind: FileKind): Promise<SaveOutcome> {
  try { await navigator.share({ files: [new File([data], name, { type: kind.mime })] }); return 'shared'; } catch (e) {
    if (isAbort(e)) return 'cancelled';
    download(data, name, kind.mime);
    return 'downloaded';
  }
}

/** Hand over a file that is ready now. Call from a click. */
export async function saveFile(data: string | Uint8Array<ArrayBuffer> | Blob, name: string, kind: FileKind): Promise<SaveOutcome> {
  const blob = data instanceof Blob ? data : new Blob([data], { type: kind.mime });
  if (sharesFiles(name, kind)) return shareFile(blob, name, kind);
  const to = await chooseDestination(name, kind);
  return to ? to.write(blob) : 'cancelled';
}

export const FILE_KINDS = {
  midi: { description: 'MIDI file', mime: 'audio/midi', extension: '.mid' },
  musicxml: { description: 'MusicXML score', mime: 'application/vnd.recordare.musicxml+xml', extension: '.musicxml' },
  wav: { description: 'WAV audio', mime: 'audio/wav', extension: '.wav' },
  flac: { description: 'FLAC audio', mime: 'audio/flac', extension: '.flac' },
  m4a: { description: 'M4A audio', mime: 'audio/mp4', extension: '.m4a' },
  opus: { description: 'Opus audio', mime: 'audio/ogg', extension: '.opus' },
  zip: { description: 'ZIP archive', mime: 'application/zip', extension: '.zip' },
  package: { description: 'StageWrite package', mime: 'application/vnd.stagewrite+zip', extension: '.stagewrite' },
  chart: { description: 'Text file', mime: 'text/plain', extension: '.txt' },
  json: { description: 'StageWrite file', mime: 'application/json', extension: '.json' },
} as const satisfies Record<string, FileKind>;

/**
 * For files that take a while to make. The place is asked for first, because browsers refuse to open the
 * dialog later on. When making the file fails or is cancelled, no empty file is left behind.
 */
export async function saveWork(name: string, kind: FileKind, make: () => Promise<Blob>): Promise<SaveOutcome> {
  const to = await chooseDestination(name, kind);
  if (!to) return 'cancelled';
  try { return await to.write(await make()); } catch (e) { await to.discard(); throw e; }
}
