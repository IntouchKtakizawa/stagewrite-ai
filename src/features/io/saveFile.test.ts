// The save dialog of the browser, and what the user typed in it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FILE_KINDS } from './fileNames';
import { chooseDestination, saveFile, saveWork } from './saveFile';

interface Made { name: string; data: Blob | null; removed: boolean }
let downloads: string[], file: Made, asked: { suggestedName: string; types: { accept: Record<string, string[]> }[] };

const picker = (fn: (o: typeof asked) => Promise<unknown>) => vi.stubGlobal('window', { showSaveFilePicker: fn });
/** A dialog in which the user changes the name to this. */
function dialog(typed: string, { canRemove = true, holds = 0 } = {}) {
  file = { name: typed, data: null, removed: false };
  const handle = {
    name: typed,
    getFile: () => Promise.resolve(new File([file.data ?? new Uint8Array(holds)], typed)),
    createWritable: () => Promise.resolve({ write: (b: Blob) => { file.data = b; return Promise.resolve(); }, close: () => Promise.resolve() }),
    remove: () => { if (!canRemove) return Promise.reject(new DOMException('No', 'NotAllowedError')); file.removed = true; return Promise.resolve(); },
    // It would replace another file of that name without a question, so it must not be used.
    move: () => { throw new Error('move() was used'); },
  };
  picker((o) => { asked = o; return Promise.resolve(handle); });
}

beforeEach(() => {
  downloads = [];
  const link = { href: '', download: '', click() { downloads.push(this.download); }, remove() {} };
  vi.stubGlobal('document', { createElement: () => link, body: { appendChild() {} } });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('the save dialog', () => {
  it('is asked for the full name, with the endings that fit', async () => {
    dialog('My Song.wav');
    expect(await saveFile('x', 'My Song', FILE_KINDS.wav)).toBe('saved');
    expect(asked.suggestedName).toBe('My Song.wav');
    expect(Object.values(asked.types[0].accept)[0][0]).toBe('.wav');
    expect([file.data?.size, file.removed, downloads]).toEqual([1, false, []]);
  });
  it.each(['My Song', 'My Song.mp3', 'My Song v1.2', 'My Song.'])('a file called %s is replaced by a download with the right ending', async (typed) => {
    dialog(typed);
    const outcome = await saveFile('x', 'Other', FILE_KINDS.wav), name = typed === 'My Song v1.2' ? 'My Song v1.2.wav' : 'My Song.wav';
    expect(downloads).toEqual([name]);
    expect(file.removed).toBe(true);
    expect(outcome).toBe(`downloaded as "${name}" to your downloads, because the name in the save dialog did not end in .wav`);
  });
  it.each([['LOUD.WAV', FILE_KINDS.wav], ['a.midi', FILE_KINDS.midi], ['a.xml', FILE_KINDS.musicxml]] as const)('takes %s as it is', async (typed, kind) => {
    dialog(typed);
    expect(await saveFile('x', 'a', kind)).toBe('saved');
    expect(downloads).toEqual([]);
  });
  it('fills the file it cannot remove, so that none is left empty', async () => {
    dialog('My Song', { canRemove: false });
    expect(await saveFile('xyz', 'My Song', FILE_KINDS.wav)).toContain('downloaded as "My Song.wav"');
    expect([downloads, file.data?.size]).toEqual([['My Song.wav'], 3]);
  });
  it('never removes a file that holds something', async () => {
    dialog('Thesis', { holds: 9 });
    await saveFile('x', 'My Song', FILE_KINDS.wav);
    expect([file.removed, file.data, downloads]).toEqual([false, null, ['Thesis.wav']]);
  });
  it('leaves nothing behind when the work fails or is cancelled', async () => {
    for (const typed of ['My Song.wav', 'My Song']) {
      dialog(typed);
      await expect(saveWork('My Song', FILE_KINDS.wav, () => Promise.reject(new Error('stop')))).rejects.toThrow('stop');
      expect([file.removed, downloads]).toEqual([true, []]);
    }
  });
  it('downloads where the dialog is not allowed, and does nothing when it is closed', async () => {
    picker(() => Promise.reject(new DOMException('No', 'SecurityError')));
    expect(await saveFile('x', 'My Song', FILE_KINDS.flac)).toBe('downloaded');
    picker(() => Promise.reject(new DOMException('No', 'AbortError')));
    expect(await chooseDestination('My Song', FILE_KINDS.flac)).toBeNull();
    expect(downloads).toEqual(['My Song.flac']);
  });
  it('asks Chrome only for types and endings that it accepts', async () => {
    for (const kind of Object.values(FILE_KINDS)) {
      dialog(`a${kind.extension}`);
      await saveFile('x', 'a', kind);
      for (const [mime, endings] of Object.entries(asked.types[0].accept)) {
        expect(mime).toMatch(/^[a-z]+\/[a-z0-9.+-]+$/);
        for (const e of endings) expect(e).toMatch(/^\.[a-z0-9+.]{0,14}[a-z0-9+]$/);
      }
    }
  });
});
