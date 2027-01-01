import { from, keyOf } from '../karoryfer.mjs';
const SHA = 'b3b3249d37dc977a1a297bd2dc053e6d9b6b805c', at = from('black-and-green-guitars', SHA);
// The files are named an octave above what sounds: `e3` is the low E, key 40.
const KEYS = ['e3', 'g3', 'bb3', 'db4', 'e4', 'g4', 'bb4', 'db5', 'e5', 'g5', 'bb5', 'db6', 'e6', 'g6', 'bb6', 'db7'];
/** The layer that was recorded, the loudness it answers to, and the quality each of its takes belongs to. */
const LAYERS = [['p', [1, 36], [2, 3]], ['mf', [37, 84], [2, 3, 3]], ['f', [85, 127], [1, 2, 3, 3]]];
// Fewer takes were recorded of these.
const TAKES = { mf: { g6: 2, bb6: 2, db7: 2 }, f: { g6: 2, bb6: 2, db7: 2 } };

export default {
  rev: 1, channels: 1, keepOdd: 0.4,
  files: [
    ...LAYERS.flatMap(([v, vel, tiers]) => KEYS.flatMap((n) => tiers.slice(0, TAKES[v]?.[n]).map((tier, i) => ({ url: at(`black/ord/twang_${n}_${v}_rr${i + 1}`), midi: keyOf(n, 1), vel, tier })))),
    ...KEYS.flatMap((n) => [1, 2, 3].map((i) => ({ url: at(`black/stac/staccato_${n}_rr${i}`), midi: keyOf(n, 1), art: 'staccato', tier: i }))),
    ...KEYS.flatMap((n) => [1, 2].map((i) => ({ url: at(`black/rel/release_${n}_rr${i}`), midi: keyOf(n, 1), art: 'release', tier: 1 + i }))),
  ],
  defaults: { lowStart: true, seconds: 5.5, fadeOut: 0.5 },
  arts: { staccato: { tune: 'sustain', against: [85, 127], seconds: 0.9, fadeOut: 0.15 }, release: { seconds: 0.5, fadeOut: 0.15 } },
  info: {
    name: 'Hollowbody electric guitar', short: 'Electric', family: 'guitar', about: 'A black hollowbody electric guitar with a clean, twangy sound. Short notes and the sound of letting go are recordings of their own.',
    tags: ['electric', 'clean', 'pop', 'indie', 'rock'], range: [40, 85], home: 52, strings: [40, 45, 50, 55, 59, 64], like: 'guitar-clean', gm: 27, limits: 'The softest notes die away after about two seconds. Palm mutes were not recorded.',
  },
  source: { title: 'Black And Green Guitars', author: 'Karoryfer Lecolds', url: 'https://github.com/sfzinstruments/karoryfer.black-and-green-guitars', version: SHA.slice(0, 12), licence: 'CC0-1.0', changes: 'The black guitar at every third key, up to four takes, tuned, evened out and stored as 16-bit FLAC.' },
  sound: { level: -7, release: 0.14, sense: 20, releaseLevel: 0, voices: 24, mono: 'string' },
};
