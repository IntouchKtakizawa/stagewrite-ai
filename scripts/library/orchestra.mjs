// What the recipes of the orchestra and the drums share: the names of the files of their makers, as they stand at a
// fixed commit, and how a name is read.
import { readFileSync } from 'node:fs';

const makers = JSON.parse(readFileSync(new URL('./orchestra-files.json', import.meta.url), 'utf8'));
const SEMI = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
/** Key that a name like `A#2` or `eb3` means, when C4 is 60. */
export const keyOf = (n) => { const [, l, s, o] = n.match(/^([a-g])([#b]?)(\d)$/i); return SEMI[l.toLowerCase()] + (s === '#' ? 1 : s === 'b' ? -1 : 0) + 12 * (Number(o) + 1); };
export const shaOf = (maker) => makers[maker].sha;
/** Files of a folder, each with what `read` finds in its name. Those of which it says nothing are left out. */
export const folder = (maker, path, read) => makers[maker].files[path].flatMap((name) => {
  const found = read(name);
  return found ? [{ url: `https://raw.githubusercontent.com/${makers[maker].repo}/${makers[maker].sha}/${[...path.split('/'), name].map(encodeURIComponent).join('/')}`, ...found }] : [];
});
/** Key, layer and take of names such as `Violas_spic_A3_v1_rr2.wav`. `up` is what has to be added to the key. */
export const named = (up = 0) => (name) => { const m = name.match(/_([A-G]#?\d)_v(\d)(?:_r*(\d))?/i); return m ? { midi: keyOf(m[1]) + up, v: Number(m[2]), rr: Number(m[3] ?? 1) - 1 } : null; };
/**
 * Strokes on one pad. `layers` lists, from the softest, the numbers of the recordings or layers that belong to it.
 * The layer `first` is there in every quality, with two takes; then come the others, and last the remaining takes.
 */
export function pad(midi, files, layers, { first = layers.length - 2, now = 2, ...more } = {}) {
  const width = 127 / layers.length, at = Math.max(0, first);
  return layers.flatMap((numbers, k) => files.filter((f) => numbers.includes(f.v)).sort((a, b) => a.v - b.v || a.rr - b.rr)
    .map((f, i) => ({ url: f.url, midi, vel: [Math.round(k * width) + 1, Math.round((k + 1) * width)], rr: i, tier: i >= 2 ? 3 : k === at && i < now ? 1 : 2, ...more })));
}
/**
 * Notes of one way of playing. `layers` says for the number of each recorded layer which strengths it answers to
 * and from which quality on; further takes come one quality later. `skip` names recordings that are not fit for use.
 */
export const tones = (files, layers, { skip, ...more } = {}) => files.filter((f) => layers[f.v] && !skip?.test(decodeURIComponent(f.url)))
  .map(({ url, midi, v, rr = 0, ...own }) => { const [lo, hi, tier = 1] = layers[v]; return { url, midi, vel: [lo, hi], rr, tier: Math.min(3, tier + rr), ...own, ...more }; });

/** How a held note is cut from its recording, how a tremble is, and how short ones are. */
export const held = (more) => ({ slow: true, speak: 0.05, seconds: 12, tuneOver: [0.3, 2.5], heard: [0.25, 1], loop: { hold: true, from: 0.7, most: 3.2, to: 5.5 }, ...more });
export const trembling = (more) => held({ tuneOver: [0.2, 2.5], loop: { hold: true, from: 0.6, most: 3, to: 4.6, solo: false }, ...more });
export const short = (seconds = 0.7, more) => ({ seconds, fadeOut: seconds * 0.35, tuneOver: [0.04, 0.3], heard: [0.005, 0.2], ...more });
export const plucked = (seconds = 1.3, more) => short(seconds, { tuneOver: [0.05, 0.4], strike: 0.012, ...more });
export const vsco = (changes) => ({ title: 'VSCO 2 Community Edition', author: 'Versilian Studios, recorded by Sam Gossner and Simon Dalzell', url: 'https://github.com/sgossner/VSCO-2-CE', version: shaOf('V').slice(0, 12), licence: 'CC0-1.0', credit: 'VSCO 2 Community Edition by Versilian Studios', changes: `${changes} Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits.` });
