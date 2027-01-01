// The kinds of file the app writes, and the one place where files get their names. Nothing is saved without a
// kind from this table, so nothing is saved without its ending.
import { SOUND_FORMATS } from '../../audio/encode/formats';

export type Ending = `.${string}`;
interface Kind { description: string; mime: string; extension: Ending; /** Other endings that are right for the same contents. */ aliases?: readonly Ending[] }

export const FILE_KINDS = {
  ...SOUND_FORMATS,
  midi: { description: 'MIDI file', mime: 'audio/midi', extension: '.mid', aliases: ['.midi'] },
  musicxml: { description: 'MusicXML score', mime: 'application/vnd.recordare.musicxml+xml', extension: '.musicxml', aliases: ['.xml'] },
  mxl: { description: 'Compressed MusicXML score', mime: 'application/vnd.recordare.musicxml', extension: '.mxl' },
  zip: { description: 'ZIP archive', mime: 'application/zip', extension: '.zip' },
  package: { description: 'StageWrite package', mime: 'application/vnd.stagewrite+zip', extension: '.stagewrite' },
  chart: { description: 'Text file', mime: 'text/plain', extension: '.txt' },
  json: { description: 'StageWrite file', mime: 'application/json', extension: '.json' },
} as const satisfies Record<string, Kind>;
/** Only rows of the table. */
export type FileKind = (typeof FILE_KINDS)[keyof typeof FILE_KINDS];

export const endingsOf = (kind: FileKind): readonly Ending[] => [kind.extension, ...((kind as Kind).aliases ?? [])];
/** Does this name say what is in the file? */
export const endsRight = (name: string, kind: FileKind) => endingsOf(kind).some((e) => name.toLowerCase().endsWith(e) && name.length > e.length);

/** Endings that are taken for one. Anything else after a dot belongs to the name, as in "Mix v1.2". */
const KNOWN = new Set<string>([...Object.values(FILE_KINDS).flatMap(endingsOf), '.aif', '.aiff', '.aifc', '.mp4', '.aac', '.oga', '.webm', '.wma', '.caf', '.kar', '.rmi', '.pdf']);

/** Bytes of a whole name. Disks take 255, and browsers add " (1)" or an ending of their own while they write. */
const MAX_BYTES = 180;
const bytes = (s: string) => new TextEncoder().encode(s).length;
/** The letters as they are read: a mark is never parted from what it stands on. */
const letters = (s: string): string[] => (typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter().segment(s), (x) => x.segment) : s.match(/\P{M}\p{M}*/gu) ?? []);
function cut(s: string, room: number): string {
  if (bytes(s) <= room) return s;
  let out = '', left = room;
  for (const l of letters(s)) { left -= bytes(l); if (left < 0) break; out += l; }
  return out;
}

/** Take out what Windows, macOS or Linux refuse in a name, and what makes one look like another. Spaces at the ends stay. */
const clean = (s: string) => s.normalize('NFC')
  .replace(/\s+/g, ' ')
  // Control characters, halves of characters, and marks that turn the direction of writing. Joiners stay: Persian, Hindi and emoji need them.
  .replace(/[\p{Cc}\p{Cs}\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu, '')
  .replace(/["<>?*]/g, '')
  .replace(/[\\/|:]+(\s?)/g, (_, space: string) => (space ? ' - ' : '-'))
  .replace(/ {2,}/g, ' ');
/** Dots and spaces at the end vanish on Windows, and a dot in front hides a file elsewhere. */
const trim = (s: string) => s.replace(/^[\s.]+|[\s.]+$/g, '');
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[0-9¹²³])\s*(\.|$)/i;

function withoutEnding(s: string): string {
  for (let name = trim(s); ;) {
    const at = name.lastIndexOf('.');
    if (at < 0 || !KNOWN.has(name.slice(at).toLowerCase())) return name;
    name = trim(name.slice(0, at));
  }
}

/** A name for a file or folder that every system takes, without an ending. */
export function safeName(name: string, room = MAX_BYTES, fallback = 'Song'): string {
  // Edges that are only there because of a forbidden character, as in "../x", are not turned into dashes.
  const safe = trim(cut(withoutEnding(clean(name.replace(/^[\s.\\/|:]+|[\s.\\/|:]+$/g, ''))), room)) || fallback;
  return RESERVED.test(safe) ? `_${safe}` : safe;
}

/**
 * The name of a file: what the user calls it, what this file is of it, such as " (Vocals)", and the one ending
 * that fits its contents. Of a long name the first part gives way. A name that went through this stays as it is.
 */
export function fileName<K extends FileKind>(name: string, kind: K, suffix = ''): `${string}${K['extension']}` {
  const tail = cut(clean(suffix), MAX_BYTES / 2).trimEnd();
  const whole = `${safeName(name, MAX_BYTES - bytes(tail) - kind.extension.length)}${tail}`;
  return `${tail ? safeName(whole) : whole}${kind.extension}`;
}

/** File names for the parts of a song, in order and never the same twice. */
export function partNames<K extends FileKind>(parts: readonly { name: string }[], song: string, kind: K): `${string}${K['extension']}`[] {
  const digits = Math.max(2, String(parts.length).length);
  return parts.map((s, i) => fileName(`${String(i + 1).padStart(digits, '0')} ${safeName(song)}`, kind, ` - ${safeName(s.name, MAX_BYTES, 'Part')}`));
}
