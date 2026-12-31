// Instruments made of several recordings: which key and how hard each file was played, read from its name, and
// how the parts share the keyboard.
import type { SoundRef, Zone } from '../../state/daw';

const LETTERS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const bare = (name: string) => name.replace(/\.[a-z0-9]{2,5}$/i, '');

/** The note in the name of a file, with C4 as middle C, or null. "Piano_C#3.wav", "viola Bb2 mf", "PadA4", "key 60". */
export function rootFromName(file: string): number | null {
  const name = bare(file);
  // A single letter inside a word is no note, unless it is a capital after a small one.
  const notes = [...name.matchAll(/(?:(?<![A-Za-z])([A-Ga-g])|(?<=[a-z])([A-G]))(#|♯|s|b|♭)?(-1|[_-]?\d)(?!\d)/g)];
  for (const m of notes.reverse()) {
    const sharp = m[3] === '#' || m[3] === '♯' || m[3] === 's' ? 1 : m[3] ? -1 : 0, octave = m[4] === '-1' ? -1 : Number(m[4].replace(/[_-]/, ''));
    const pitch = LETTERS[(m[1] ?? m[2]).toLowerCase()] + sharp + (octave + 1) * 12;
    if (pitch >= 0 && pitch <= 127) return pitch;
  }
  // A number alone is more often the place in a list than a key.
  const key = /(?:midi|note|key|root)[ _-]?(\d{1,3})(?!\d)/i.exec(name);
  return key && Number(key[1]) <= 127 ? Number(key[1]) : null;
}

const DYNAMICS = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'];
/** How hard the note was played, as a number that only means something beside the others, or null. */
export function loudFromName(file: string): number | null {
  const name = bare(file), v = /(?<![a-z])(?:v|vel|velocity)[ _-]?(\d{1,3})(?!\d)/i.exec(name) ?? /\dv(\d{1,3})(?!\d)/i.exec(name);
  if (v) return Number(v[1]);
  const word = /(?<![a-z])(ppp|pp|p|mp|mf|fff|ff|f)(?![a-z\d#♯♭])/i.exec(name);
  return word ? (DYNAMICS.indexOf(word[1].toLowerCase()) + 1) * 16 - 1 : null;
}

export const newZone = (sound: SoundRef, root = 60): Zone => ({ sound, low: 0, high: 127, soft: 0, loud: 127, root, tune: 0, gain: 1, pan: 0, loopStart: 0, loopEnd: 0 });

/** Every part reaches half way to the root notes beside its own, and the outer ones to the ends of the keyboard. */
export function spreadKeys(zones: readonly Zone[]): Zone[] {
  const roots = [...new Set(zones.map((z) => z.root))].sort((a, b) => a - b);
  return zones.map((z) => { const i = roots.indexOf(z.root); return { ...z, low: i ? Math.floor((roots[i - 1] + z.root) / 2) + 1 : 0, high: i < roots.length - 1 ? Math.floor((z.root + roots[i + 1]) / 2) : 127 }; });
}

/** New parts beside those that are there. When those share the keyboard by their root notes, all do so again. Keys that were set by hand are left alone, and a new part then has only its own key. */
export function addParts(zones: readonly Zone[], more: readonly Zone[]): Zone[] {
  const even = spreadKeys(zones).every((z, i) => z.low === zones[i].low && z.high === zones[i].high);
  return zones.length ? (even ? spreadKeys([...zones, ...more]) : [...zones, ...more.map((z) => ({ ...z, low: z.root, high: z.root }))]) : [...more];
}

export interface Take { sound: SoundRef; name: string; root: number; loud: number | null }
/** Parts from recordings: by key, and where one key has several, by loudness. */
export function partsFrom(takes: readonly Take[]): Zone[] {
  const byRoot = new Map<number, Take[]>();
  for (const t of takes) byRoot.set(t.root, [...byRoot.get(t.root) ?? [], t]);
  const zones = [...byRoot].sort((a, b) => a[0] - b[0]).flatMap(([root, same]) => {
    const order = [...same].sort((a, b) => (a.loud ?? 64) - (b.loud ?? 64) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    return order.map((t, i) => ({ ...newZone(t.sound, root), soft: Math.round((i * 128) / order.length), loud: Math.round(((i + 1) * 128) / order.length) - 1 }));
  });
  return spreadKeys(zones);
}

/** What several names have in common, as a name for all of them. */
export function commonName(files: readonly string[]): string {
  const names = files.map(bare);
  let n = 0;
  while (names.length > 1 && n < names[0].length && names.every((x) => x[n] === names[0][n])) n++;
  const cut = names.length > 1 ? names[0].slice(0, n) : names[0] ?? '';
  return cut.replace(/[\s_.-]+/g, ' ').replace(/ ?\b[A-Ga-g][#b]?\d?$/, '').trim() || 'My instrument';
}

/** Octaves that the names are off from what is heard, when the recordings agree on it. Some makers call middle C C3. */
export function octaveOff(pairs: readonly { named: number; heard: number }[]): number {
  if (!pairs.length) return 0;
  const off = Math.round((pairs[0].heard - pairs[0].named) / 12);
  return Math.abs(off) === 1 && pairs.every((p) => Math.abs(p.heard - p.named - off * 12) < 1) ? off : 0;
}
