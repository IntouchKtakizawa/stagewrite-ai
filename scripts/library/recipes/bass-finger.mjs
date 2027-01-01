import { from, keyOf } from '../karoryfer.mjs';
const SHA = '6e7d674cdb41be7a54dbccb15472401ad01099b9', at = from('black-and-blue-basses', SHA);
// The files are named an octave above what sounds: `e2` is the low E, key 28.
const KEYS = ['b1', 'db2', 'e2', 'g2', 'bb2', 'db3', 'e3', 'g3', 'bb3', 'db4', 'e4', 'g4', 'bb4', 'db5', 'e5'];
// The lowest frets were not quite silenced in the recordings of ghost notes, so those that still ring are left out.
const GHOSTS = ['d2', 'e2', 'g2', 'a2', 'db3', 'e3', 'g3', 'bb3', 'db4', 'e4', 'g4', 'bb4', 'db5', 'e5'];
/** The layer that was recorded, the loudness it answers to, and the quality each of its takes belongs to. */
const LAYERS = [['p', [1, 32], [2, 3]], ['mp', [33, 64], [3, 3]], ['mf', [65, 96], [1, 3]], ['f', [97, 127], [2, 3]]];
const note = (n) => ({ midi: keyOf(n, 1) });

export default {
  rev: 1, channels: 1, keepOdd: 0.4,
  files: [
    ...LAYERS.flatMap(([v, vel, tiers]) => KEYS.flatMap((n) => tiers.map((tier, i) => ({ url: at(`darkblack/reg/darkblack_${n}_${v}_rr${i + 1}`), ...note(n), vel, tier })))),
    ...KEYS.flatMap((n) => [1, 2].map((i) => ({ url: at(`darkblack/stac/darkblack_${n}_stac_rr${i}`), ...note(n), art: 'staccato', tier: i }))),
    ...[['p', [1, 63]], ['f', [64, 127]]].flatMap(([v, vel]) => GHOSTS.flatMap((n) => [1, 2].map((i) => ({ url: at(`darkblack/ghost/darkblack_${n}_ghost_${v}_rr${i}`), ...note(n), vel, art: 'ghost', tier: v === 'f' ? i : 2 + (i > 1) })))),
    ...KEYS.flatMap((n) => [1, 2].map((i) => ({ url: at(`darkblack/rel/darkblack_${n}_rel_rr${i}`), ...note(n), art: 'release', tier: 1 + i }))),
  ],
  // The recordings are faded from four and a half seconds on.
  defaults: { lowStart: true, seconds: 4.6, fadeOut: 0.6, tuneAt: 0.3 },
  arts: { staccato: { tune: 'sustain', against: [97, 127], seconds: 0.9, fadeOut: 0.15 }, ghost: { tune: 'sustain', against: [97, 127], seconds: 0.5, fadeOut: 0.15 }, release: { seconds: 0.5, fadeOut: 0.15 } },
  info: {
    name: 'Fingered bass', short: 'Finger bass', family: 'bass', about: 'A five-string Washburn AB-95 played with the fingers. Stopped notes and ghost notes are recordings of their own.',
    tags: ['electric', 'rock', 'pop', 'funk', 'soul'], range: [23, 64], home: 33, strings: [23, 28, 33, 38, 43], like: 'bass', gm: 33, limits: 'A note lasts four and a half seconds at most.',
  },
  source: { title: 'Black And Blue Basses', author: 'Karoryfer Lecolds', url: 'https://github.com/sfzinstruments/karoryfer.black-and-blue-basses', version: SHA.slice(0, 12), licence: 'CC0-1.0', changes: 'The black bass at every third key, two of four takes, tuned, shortened, evened out and stored as 16-bit FLAC.' },
  sound: { level: -2.5, release: 0.12, sense: 22, releaseLevel: -3, voices: 8, mono: 'all' },
};
