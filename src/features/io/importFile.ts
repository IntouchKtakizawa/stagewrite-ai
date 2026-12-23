// Any file a song can come from, read into songs that have not been saved yet.
import type { Project } from '../../state/schema';
import { readSongsJson } from './songFiles';
import { canUnzip, decodeXml, scoreFromMxl } from './zip';

export type ImportKind = 'midi' | 'musicxml' | 'stagewrite';
export interface ImportResult { kind: ImportKind; songs: Project[]; warnings: string[] }

export const IMPORT_EXTENSIONS = ['.mid', '.midi', '.musicxml', '.xml', ...(canUnzip ? ['.mxl'] : []), '.json'];
export const IMPORT_ACCEPT = [...IMPORT_EXTENSIONS, 'audio/midi', 'audio/x-midi', 'application/json', 'application/vnd.recordare.musicxml+xml', ...(canUnzip ? ['application/vnd.recordare.musicxml'] : [])].join(',');

const MAX_BYTES = 100 * 1024 * 1024;

/** Read a file without saving anything. Throws an Error with a message for the user. */
export async function readImportFile(file: File): Promise<ImportResult> {
  if (file.size > MAX_BYTES) throw new Error('This file is too large to be a song.');
  if (!file.size) throw new Error('This file is empty.');
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { throw new Error('This file could not be read. It may have been moved or deleted.'); }
  // Go by what is in the file: names and types are often wrong, above all on phones.
  const start = String.fromCharCode(...bytes.subarray(0, 4));
  if (start === 'MThd' || start === 'RIFF' || /\.(mid|midi|rmi|kar)$/i.test(file.name)) {
    const { importMidi } = await import('../../audio/midiImport');
    const { project, warnings } = importMidi(bytes, file.name);
    return { kind: 'midi', songs: [project], warnings };
  }
  if (start.startsWith('PK')) {
    if (!canUnzip) throw new Error('This browser cannot open compressed scores. Save the score as uncompressed MusicXML (.musicxml) instead.');
    return score(await scoreFromMxl(bytes), file.name);
  }
  const text = decodeXml(bytes);
  const first = text.replace(/^\uFEFF/, '').trimStart()[0];
  if (first === '<') return score(text, file.name);
  if (first === '{' || first === '[') return { kind: 'stagewrite', ...readSongsJson(text) };
  throw new Error(`StageWrite cannot read this kind of file. Choose a ${IMPORT_EXTENSIONS.join(', ')} file.`);
}

async function score(xml: string, fileName: string): Promise<ImportResult> {
  const { fromMusicXml } = await import('./musicxmlBridge');
  const { project: song, warnings } = await fromMusicXml(xml);
  const untitled = !song.name.trim() || ['Untitled song', 'Imported score'].includes(song.name);
  return { kind: 'musicxml', songs: [untitled ? { ...song, name: fileName.replace(/\.[^.]+$/, '').slice(0, 80) || 'Imported score' } : song], warnings };
}
