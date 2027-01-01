// Which recordings answer to a note. Pure, and the same for loading, playback and export.
import type { Articulation } from '../../state/performance';
import { hash01 } from '../hash';
import type { LibraryZone } from './types';

export interface Ask {
  pitch: number;
  /** 0..1, how hard it is played. */
  vel: number;
  /** Counts the notes of this key. See NotePlay.rr. */
  rr?: number;
  art?: LibraryZone['art'];
  string?: number;
  stroke?: 'down' | 'up';
  /** Best quality that may be used. 3 when missing. */
  tier?: 1 | 2 | 3;
  /** Of a layer with one take, every other note is that of the key beside it: see LibrarySound.borrow. */
  borrow?: boolean;
}
export interface Pick { zone: LibraryZone; /** Share of the sound, as a gain. */ gain: number }

/**
 * How much faster than it was recorded a recording is played for a key. In tenths of a cent, which nobody hears, so
 * that the same pitch is always the same number: recordings that were made for a pitch are found by it.
 */
export const speedOf = (z: LibraryZone, pitch: number, tune = 0) => 2 ** (Math.round((pitch - z.root + (z.tune ?? 0) + tune) * 1000) / 12000);

/** What is played where an instrument has no recording of a way of playing. Ends at `sustain`. */
const NEAREST: Partial<Record<Articulation, readonly Articulation[]>> = {
  legato: [], staccato: ['spiccato'], spiccato: ['staccato'], pizzicato: ['staccato', 'spiccato'], tremolo: [], marcato: [], mute: ['dead'], dead: ['mute'], slap: [], harmonic: [], ghost: [], rim: [], brush: [], soft: [],
};
const NOISES: ReadonlySet<string> = new Set(['release', 'pedal-down', 'pedal-up', 'fret', 'slide']);
export const isNoise = (z: LibraryZone) => z.art !== undefined && NOISES.has(z.art);

/** Loudness, out of 127, on each side of the border between two layers in which both are heard. */
const BLEND = 6;
/** Semitones from a key to the recording it borrows, at most. Further away it is another sound. */
const BORROW = 4;

interface Layer { lo: number; hi: number; takes: LibraryZone[] }
interface Index { arts: Set<string>; layers: Map<string, Layer[]> }
const indexes = new WeakMap<readonly LibraryZone[], Index>();
const indexOf = (zones: readonly LibraryZone[]): Index => {
  let x = indexes.get(zones);
  if (!x) indexes.set(zones, x = { arts: new Set(zones.map((z) => z.art ?? 'sustain')), layers: new Map() });
  return x;
};

/** The way of playing that is used when `art` is asked for, or undefined when a noise was not recorded. */
export function artFor(zones: readonly LibraryZone[], art: LibraryZone['art'] = 'sustain'): LibraryZone['art'] | undefined {
  const { arts } = indexOf(zones);
  if (arts.has(art)) return art;
  if (NOISES.has(art)) return undefined;
  return NEAREST[art as Articulation]?.find((a) => arts.has(a)) ?? (arts.has('sustain') ? 'sustain' : ([...arts].find((a) => !NOISES.has(a)) as Articulation | undefined));
}

const some = <T>(all: T[], fits: (x: T) => boolean) => { const good = all.filter(fits); return good.length ? good : all; };
/** The layers for a key, softest first. Everything but the loudness and the take is settled here. */
function layersFor(zones: readonly LibraryZone[], q: Ask): Layer[] {
  const art = artFor(zones, q.art);
  if (!art) return [];
  const tier = q.tier ?? 3, { layers } = indexOf(zones), key = `${art}|${q.pitch}|${q.string ?? ''}|${q.stroke ?? ''}|${tier}|${q.borrow ?? ''}`, known = layers.get(key);
  if (known) return known;
  let all = zones.filter((z) => (z.art ?? 'sustain') === art);
  all = some(all, (z) => (z.tier ?? 1) <= tier);
  if (q.stroke) all = some(all, (z) => z.stroke === q.stroke); else all = some(all, (z) => z.stroke !== 'up');
  // The same key sounds different on another string. One recorded further away than a few frets does not count.
  if (q.string !== undefined) all = some(all, (z) => z.string === q.string && Math.abs(z.root - q.pitch) <= 4);
  const around = all, inside = all.filter((z) => q.pitch >= z.lo && q.pitch <= z.hi);
  if (inside.length && q.string === undefined) all = inside;
  // Several strings can cover a key: one recording point is chosen, never a mix of them.
  const away = (z: LibraryZone) => Math.abs(z.root - q.pitch), near = Math.min(...all.map(away));
  const nearest = all.filter((z) => away(z) === near), home = nearest.reduce((a, z) => ((z.root - a.root || (z.string ?? 0) - (a.string ?? 0)) < 0 ? z : a), nearest[0]);
  // Takes of one point may have been recorded on their own set of keys, so each layer looks for its nearest.
  const out: Layer[] = [], spans = [...new Map(all.map((z) => [`${z.vlo ?? 1}-${z.vhi ?? 127}`, [z.vlo ?? 1, z.vhi ?? 127] as const])).values()].sort((a, b) => a[0] - b[0]);
  for (const [lo, hi] of spans) {
    const mine = all.filter((z) => (z.vlo ?? 1) === lo && (z.vhi ?? 127) === hi && (home?.string === undefined || z.string === home.string)), close = Math.min(...mine.map(away));
    if (!mine.length) continue;
    const at = mine.filter((z) => away(z) === close), root = Math.min(...at.map((z) => z.root));
    const takes = at.filter((z) => z.root === root).sort((a, b) => (a.rr ?? 0) - (b.rr ?? 0));
    if (q.borrow && takes.length === 1 && !NOISES.has(art)) {
      const beside = around.filter((z) => z.root !== root && (z.vlo ?? 1) === lo && (z.vhi ?? 127) === hi && z.string === takes[0].string && z.stroke === takes[0].stroke && away(z) <= BORROW);
      if (beside.length) takes.push(beside.reduce((a, z) => ((away(z) - away(a) || z.root - a.root || (z.rr ?? 0) - (a.rr ?? 0)) < 0 ? z : a)));
    }
    out.push({ lo, hi, takes });
  }
  layers.set(key, out);
  return out;
}

/**
 * The take for the note number `count`. All takes come round before one returns, in an order that changes, and
 * never the same one twice in a row: a plain choice at random repeats itself once in every few notes.
 */
export function takeOf(count: number, n: number, salt: number): number {
  if (n < 2) return 0;
  if (n === 2) return count % 2;
  const order = (round: number) => Array.from({ length: n }, (_, i) => i).sort((a, b) => hash01(salt, round, a) - hash01(salt, round, b));
  const round = Math.floor(count / n), now = order(round);
  // Only the first two change places, so the last of a round is always as it was drawn.
  if (round > 0 && now[0] === order(round - 1)[n - 1]) [now[0], now[1]] = [now[1], now[0]];
  return now[count % n];
}

export function pick(zones: readonly LibraryZone[], q: Ask): Pick[] {
  const layers = layersFor(zones, q);
  if (!layers.length) return [];
  const v = Math.min(127, Math.max(1, q.vel * 127)), count = Math.max(0, Math.round(q.rr ?? 0));
  const take = (l: Layer): LibraryZone => l.takes[takeOf(count, l.takes.length, q.pitch)];
  let i = layers.findIndex((l) => v <= l.hi + 0.5);
  if (i < 0) i = layers.length - 1;
  const here = layers[i], up = layers[i + 1], down = layers[i - 1];
  const blend = (other: Layer, share: number): Pick[] => {
    const a = take(here), b = take(other);
    return a.file === b.file ? [{ zone: a, gain: 1 }] : [{ zone: a, gain: Math.cos(share * Math.PI / 2) }, { zone: b, gain: Math.sin(share * Math.PI / 2) }];
  };
  // Half of each at the border, so that going over it changes nothing suddenly.
  if (up && here.hi + 0.5 - v < BLEND) return blend(up, 0.5 * (1 - (here.hi + 0.5 - v) / BLEND));
  if (down && v - (down.hi + 0.5) < BLEND) return blend(down, 0.5 * (1 - (v - (down.hi + 0.5)) / BLEND));
  return [{ zone: take(here), gain: 1 }];
}

/** Where in its layer a loudness lies, 0 for its softest and 1 for its hardest. */
export const placeIn = (z: LibraryZone, vel: number) => { const lo = z.vlo ?? 1, hi = z.vhi ?? 127; return Math.min(1, Math.max(0, (vel * 127 - lo) / Math.max(1, hi - lo))); };
