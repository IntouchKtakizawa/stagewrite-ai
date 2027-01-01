// Getting a finished file to the user: the share sheet on phones, a save dialog where the browser
// has one, and an ordinary download everywhere else.
import { endingsOf, endsRight, fileName, type FileKind } from './fileNames';

// Everything here takes a name as the user reads it and a kind, and makes the name of the file itself.

/** What became of a file, in words that go after its name: "Audio saved". */
export type SaveOutcome = 'saved' | 'shared' | 'downloaded' | 'cancelled' | `downloaded as ${string}`;

interface Writable { write(data: Blob): Promise<void>; close(): Promise<void> }
interface FileHandle { name: string; getFile(): Promise<Blob>; createWritable(): Promise<Writable>; remove?(): Promise<void> }
type PickerWindow = Window & { showSaveFilePicker?: (o: { suggestedName: string; excludeAcceptAllOption: boolean; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileHandle> };

const isAbort = (e: unknown) => (e as Error | null)?.name === 'AbortError';

/** Straight into the folder for downloads. */
export function download(data: BlobPart, name: string, kind: FileKind) {
  const url = URL.createObjectURL(new Blob([data], { type: kind.mime })), a = document.createElement('a');
  a.href = url;
  a.download = fileName(name, kind);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const fileOf = (data: BlobPart, name: string, kind: FileKind) => new File([data], fileName(name, kind), { type: kind.mime });

/** Phones and tablets share files; a mouse means there is a folder to save into. */
export function sharesFiles(name: string, kind: FileKind): boolean {
  if (typeof navigator === 'undefined' || !navigator.canShare || !matchMedia('(pointer: coarse)').matches) return false;
  try { return navigator.canShare({ files: [fileOf('', name, kind)] }); } catch { return false; }
}

export interface Destination {
  write(data: Blob): Promise<SaveOutcome>;
  /** The work was cancelled or failed: do not leave behind the empty file the save dialog made. */
  discard(): Promise<void>;
}

const fill = async (handle: FileHandle, data: Blob) => { const w = await handle.createWritable(); await w.write(data); await w.close(); };
/** Remove the file the dialog made. A file that holds something is the user's and stays. False when an empty one is left. */
async function removeEmpty(handle: FileHandle): Promise<boolean> {
  try {
    if ((await handle.getFile()).size) return true;
    if (!handle.remove) return false;
    await handle.remove();
    return true;
  } catch { return false; }
}

/**
 * Ask where the file should go. Call it straight from a click, before any slow work: browsers only
 * show the dialog right after one. Null when the user backs out.
 */
export async function chooseDestination(name: string, kind: FileKind): Promise<Destination | null> {
  const picker = (window as PickerWindow).showSaveFilePicker;
  let handle: FileHandle;
  if (!picker) return toDownloads(name, kind);
  try {
    // Without "All files" the dialog of the system is told to keep to these endings.
    handle = await picker.call(window, { suggestedName: fileName(name, kind), excludeAcceptAllOption: true, types: [{ description: kind.description, accept: { [kind.mime]: [...endingsOf(kind)] } }] });
  } catch (e) {
    // Not allowed here, for instance inside a frame: download instead.
    return isAbort(e) ? null : toDownloads(name, kind);
  }
  if (endsRight(handle.name, kind)) {
    return { async write(data) { await fill(handle, data); return 'saved'; }, async discard() { await removeEmpty(handle); } };
  }
  // The name was typed again without its ending, and then no program knows what the file is. Renaming it with
  // move() would replace another file of that name without a question. A download never does.
  const right = fileName(handle.name, kind), gone = await removeEmpty(handle);
  return {
    async write(data) {
      download(data, right, kind);
      // It cannot be taken away, so it gets the contents too: an empty file looks like a failed export.
      if (!gone) await fill(handle, data).catch(() => { /* the download has everything */ });
      return `downloaded as "${right}" to your downloads, because the name in the save dialog did not end in ${kind.extension}`;
    },
    async discard() { if (!gone) await removeEmpty(handle); },
  };
}

/** Straight into the folder for downloads, without a question. */
export const toDownloads = (name: string, kind: FileKind): Destination => ({
  write(data) { download(data, name, kind); return Promise.resolve('downloaded'); },
  discard: () => Promise.resolve(),
});

/** Open the share sheet. Must run straight from a click. Falls back to a download. */
export async function shareFile(data: Blob, name: string, kind: FileKind): Promise<SaveOutcome> {
  try { await navigator.share({ files: [fileOf(data, name, kind)] }); return 'shared'; } catch (e) {
    if (isAbort(e)) return 'cancelled';
    download(data, name, kind);
    return 'downloaded';
  }
}

/** Hand over a file that is ready now. Call from a click. */
export async function saveFile(data: string | Uint8Array<ArrayBuffer> | Blob, name: string, kind: FileKind): Promise<SaveOutcome> {
  const blob = data instanceof Blob ? data : new Blob([data], { type: kind.mime });
  if (sharesFiles(name, kind)) return shareFile(blob, name, kind);
  const to = await chooseDestination(name, kind);
  if (!to) return 'cancelled';
  try { return await to.write(blob); } catch (e) { await to.discard(); throw e; }
}

/**
 * For files that take a while to make. The place is asked for first, because browsers refuse to open the
 * dialog later on. When making the file fails or is cancelled, no empty file is left behind.
 */
export async function saveWork(name: string, kind: FileKind, make: () => Promise<Blob>): Promise<SaveOutcome> {
  const to = await chooseDestination(name, kind);
  if (!to) return 'cancelled';
  try { return await to.write(await make()); } catch (e) { await to.discard(); throw e; }
}
