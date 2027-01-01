import { from, keyOf } from '../karoryfer.mjs';
const SHA = '6e7d674cdb41be7a54dbccb15472401ad01099b9', at = from('black-and-blue-basses', SHA);
// The files are named an octave above what sounds: `e2` is the low E, key 28.
const KEYS = ['b1', 'db2', 'e2', 'g2', 'bb2', 'db3', 'e3', 'g3', 'bb3', 'db4', 'e4', 'g4', 'bb4', 'db5'];
/** The layer that was recorded, the loudness it answers to, and the quality each of its takes belongs to. */
const LAYERS = [['f', [1, 63], [2, 3]], ['ff', [64, 127], [1, 2, 3, 3]]];

export default {
  rev: 1, channels: 1, keepOdd: 0.4,
  files: LAYERS.flatMap(([v, vel, tiers]) => KEYS.flatMap((n) => tiers.map((tier, i) => ({ url: at(`babyblue/reg/babyblue_${n}_${v}_rr${i + 1}`), midi: keyOf(n, 1), vel, tier })))),
  // The recordings are faded from four and a half seconds on.
  defaults: { lowStart: true, seconds: 4.6, fadeOut: 0.6, tuneAt: 0.3 },
  info: {
    name: 'Picked bass', short: 'Pick bass', family: 'bass', about: 'A five-string bass built from parts, played with a pick and recorded from its bridge pickup.',
    tags: ['electric', 'rock', 'punk', 'metal', 'pop'], range: [23, 63], home: 33, strings: [23, 28, 33, 38, 43], like: 'bass', gm: 34, limits: 'A note lasts four and a half seconds at most. Soft notes were not recorded: the quietest layer is a firm stroke.',
  },
  source: { title: 'Black And Blue Basses', author: 'Karoryfer Lecolds', url: 'https://github.com/sfzinstruments/karoryfer.black-and-blue-basses', version: SHA.slice(0, 12), licence: 'CC0-1.0', changes: 'The blue bass at every third key, up to four takes, tuned, shortened, evened out and stored as 16-bit FLAC.' },
  sound: { level: -1, release: 0.12, sense: 20, voices: 8, mono: 'all' },
};
